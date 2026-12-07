import type { CreatedMcpToken, Flag, McpToken } from "@/lib/types";
import { apiFetch } from "./client";

export function listMcpTokens(): Promise<McpToken[]> {
  return apiFetch<McpToken[]>("/api/mcp/tokens");
}

export function createMcpToken(name: string): Promise<CreatedMcpToken> {
  return apiFetch<CreatedMcpToken>("/api/mcp/tokens", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function revokeMcpToken(id: string): Promise<McpToken> {
  return apiFetch<McpToken>(`/api/mcp/tokens/${id}`, { method: "DELETE" });
}

export function listFlags(): Promise<Flag[]> {
  return apiFetch<Flag[]>("/api/flags");
}
