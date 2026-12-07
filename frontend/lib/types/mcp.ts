import { z } from "zod";

export const mcpTokenCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60, "Name must be 60 characters or less"),
});

export type McpTokenCreateValues = z.infer<typeof mcpTokenCreateSchema>;

export interface McpToken {
  id: string;
  name: string;
  tokenPrefix: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedMcpToken extends McpToken {
  token: string;
}

export interface Flag {
  id: string;
  reason: string;
  note: string | null;
  documentId: string | null;
  documentTitle: string | null;
  createdAt: string;
}
