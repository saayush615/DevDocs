// Personal MCP API tokens. Only the SHA-256 hash is stored.
import { createHash, randomBytes } from 'node:crypto';
import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import { prisma } from './prisma.js';

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const MCP_TOKEN_TTL_DAYS = readInt('MCP_TOKEN_TTL_DAYS', 90);

export function hashApiToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createApiTokenSecret(): { token: string; tokenPrefix: string; tokenHash: string } {
  const token = `ddc_${randomBytes(32).toString('base64url')}`;
  return {
    token,
    tokenPrefix: token.slice(0, 8),
    tokenHash: hashApiToken(token),
  };
}

export function tokenExpiresAt(now = new Date()): Date {
  const expires = new Date(now);
  expires.setUTCDate(expires.getUTCDate() + MCP_TOKEN_TTL_DAYS);
  return expires;
}

// SDK bearer auth rejects a token whose expiresAt is missing, and maps
// OAuthError(InvalidToken) to HTTP 401.
export async function verifyAccessToken(token: string): Promise<AuthInfo> {
  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(token) },
  });
  const expired = !row || row.expiresAt.getTime() <= Date.now();
  if (!row || row.revokedAt || expired) {
    throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid token');
  }
  return {
    token,
    clientId: row.userId,
    scopes: ['mcp'],
    expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
  };
}
