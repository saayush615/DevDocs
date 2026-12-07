import type { NextFunction, Request, Response } from 'express';
import { McpServer, createMcpHandler, type AuthInfo } from '@modelcontextprotocol/server';
import { requireBearerAuth } from '@modelcontextprotocol/express';
import { toNodeHandler as toMcpNodeHandler } from '@modelcontextprotocol/node';
import { AppError } from '../lib/AppError.js';
import { verifyAccessToken } from '../lib/apiToken.js';
import {
  createFlagArgsSchema,
  getDocumentArgsSchema,
  mcpQueryArgsSchema,
  searchDocsArgsSchema,
} from '../lib/validation.js';
import {
  runMcpCreateFlag,
  runMcpGetDocument,
  runMcpQuery,
  runMcpSearch,
} from '../services/mcp.service.js';
import type { AuthRequest } from '../middleware/requireAuth.js';

function userIdFrom(ctx: { http?: { authInfo?: { clientId?: string } } }): string {
  const userId = ctx.http?.authInfo?.clientId;
  if (!userId) throw new AppError('Unauthorized', 401);
  return userId;
}

function toolText(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] };
}

function toolError(message: string) {
  return { content: [{ type: 'text' as const, text: message }], isError: true as const };
}

async function runTool(work: () => Promise<unknown>) {
  try {
    return toolText(await work());
  } catch (err) {
    if (err instanceof AppError) return toolError(err.message);
    console.error(err);
    return toolError('Something went wrong');
  }
}

function createServer(): McpServer {
  const server = new McpServer({ name: 'devdocs', version: '1.0.0' });

  server.registerTool(
    'search_docs',
    {
      description:
        "Search the signed-in user's documents. Returns matching chunks with document id, chunk index, preview, page, and score. Does not write an answer.",
      inputSchema: searchDocsArgsSchema,
    },
    async ({ query, top_k }, ctx) => {
      const userId = userIdFrom(ctx);
      return runTool(() => runMcpSearch(userId, query, top_k ?? 5));
    },
  );

  server.registerTool(
    'get_document',
    {
      description:
        'Load one document the signed-in user owns, including its chunk text. Fails if the document belongs to someone else.',
      inputSchema: getDocumentArgsSchema,
    },
    async ({ document_id }, ctx) => {
      const userId = userIdFrom(ctx);
      return runTool(() => runMcpGetDocument(userId, document_id));
    },
  );

  server.registerTool(
    'query',
    {
      description:
        "Ask DevDocs a question. Returns a grounded answer, citations, and the route taken. The exchange is saved to the user's conversations.",
      inputSchema: mcpQueryArgsSchema,
    },
    async ({ question, conversation_id }, ctx) => {
      const userId = userIdFrom(ctx);
      return runTool(() =>
        conversation_id
          ? runMcpQuery(userId, question, conversation_id)
          : runMcpQuery(userId, question),
      );
    },
  );

  server.registerTool(
    'create_flag',
    {
      description:
        'Record a flag for the signed-in user, such as a wrong answer or a stale document. Optional document_id must belong to that user.',
      inputSchema: createFlagArgsSchema,
    },
    async ({ reason, document_id, note }, ctx) => {
      const userId = userIdFrom(ctx);
      return runTool(() =>
        runMcpCreateFlag(userId, {
          reason,
          ...(document_id ? { documentId: document_id } : {}),
          ...(note ? { note } : {}),
        }),
      );
    },
  );

  return server;
}

const mcpHttp = createMcpHandler(createServer);
const nodeMcp = toMcpNodeHandler(mcpHttp);

export const mcpBearerAuth = requireBearerAuth({
  verifier: { verifyAccessToken },
  requiredScopes: ['mcp'],
});

export function attachMcpUser(req: Request, res: Response, next: NextFunction) {
  const auth = (req as Request & { auth?: AuthInfo }).auth;
  if (!auth?.clientId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  (req as AuthRequest).userId = auth.clientId;
  next();
}

export function handleMcp(req: Request, res: Response) {
  void nodeMcp(req, res, req.body);
}
