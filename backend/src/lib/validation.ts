import { z } from 'zod';

export const chatBodySchema = z.object({
  question: z.string().min(1).max(2000),
  conversationId: z.string().optional(),
});

export const conversationTitleSchema = z.object({
  title: z.string().trim().min(1).max(100),
});

export const conversationBodySchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
});

export const mcpTokenCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

export const searchDocsArgsSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  top_k: z.number().int().min(1).max(10).optional(),
});

export const getDocumentArgsSchema = z.object({
  document_id: z.string().trim().min(1).max(64),
});

export const mcpQueryArgsSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  conversation_id: z.string().trim().min(1).max(64).optional(),
});

export const createFlagArgsSchema = z.object({
  reason: z.string().trim().min(1).max(200),
  document_id: z.string().trim().min(1).max(64).optional(),
  note: z.string().trim().max(2000).optional(),
});
