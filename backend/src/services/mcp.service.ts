// Tool implementations for the MCP server. userId always comes from the API token.
import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { Errors } from '../lib/errorFactory.js';
import { assertDailyQuota, assertLifetimeCap, recordUsage } from '../lib/quota.js';
import { fetchAiQuery, fetchDocumentChunks, searchUserDocs } from './aiClient.service.js';

const FALLBACK = "I don't have enough information in the available documents.";

export async function runMcpSearch(userId: string, query: string, topK: number) {
  await assertDailyQuota(userId, 'query');
  const hits = await searchUserDocs({ user_id: userId, query, top_k: topK });
  await recordUsage(userId, 'query').catch(() => {});
  return { hits };
}

export async function runMcpGetDocument(userId: string, documentId: string) {
  const doc = await prisma.document.findFirst({
    where: { id: documentId, userId },
  });
  if (!doc) throw Errors.notFound('Document not found');

  // Chunks exist only after a successful embed. Pending, chunking, and failed
  // rows have nothing readable, so skip the AI service call.
  const chunks =
    doc.status === 'embedded'
      ? await fetchDocumentChunks({
          user_id: userId,
          document_id: documentId,
        })
      : [];

  return {
    id: doc.id,
    title: doc.title,
    source_type: doc.sourceType,
    status: doc.status,
    chunks,
  };
}

export async function runMcpQuery(userId: string, question: string, conversationId?: string) {
  await assertDailyQuota(userId, 'query');

  let convId = conversationId;
  if (convId) {
    const owned = await prisma.conversation.findFirst({
      where: { id: convId, userId },
    });
    if (!owned) throw Errors.notFound('Conversation not found');
  } else {
    await assertLifetimeCap(userId, 'conversation');
    const created = await prisma.conversation.create({
      data: { userId, title: question.slice(0, 60) },
    });
    convId = created.id;
  }

  await prisma.message.create({
    data: { conversationId: convId, role: 'user', content: question },
  });
  const prev = await prisma.message.findMany({
    where: { conversationId: convId },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  const history = prev
    .reverse()
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  const result = await fetchAiQuery({
    conversation_id: convId,
    user_id: userId,
    question,
    history,
  });
  const answer = result.answer.trim() || FALLBACK;

  await prisma.message.create({
    data: {
      conversationId: convId,
      role: 'assistant',
      content: answer,
      citations: result.citations as Prisma.InputJsonValue,
      routeTaken: result.route_taken,
    },
  });
  await recordUsage(userId, 'query').catch(() => {});

  return {
    conversation_id: convId,
    answer,
    citations: result.citations,
    route_taken: result.route_taken,
  };
}

export async function runMcpCreateFlag(
  userId: string,
  input: { reason: string; documentId?: string; note?: string },
) {
  if (input.documentId) {
    const owned = await prisma.document.findFirst({
      where: { id: input.documentId, userId },
    });
    if (!owned) throw Errors.notFound('Document not found');
  }

  const flag = await prisma.flag.create({
    data: {
      userId,
      reason: input.reason,
      ...(input.documentId ? { documentId: input.documentId } : {}),
      ...(input.note ? { note: input.note } : {}),
    },
  });
  return { id: flag.id };
}
