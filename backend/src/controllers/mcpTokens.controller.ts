import type { Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { Errors } from '../lib/errorFactory.js';
import { createApiTokenSecret, tokenExpiresAt } from '../lib/apiToken.js';
import { mcpTokenCreateSchema } from '../lib/validation.js';
import type { AuthRequest } from '../middleware/requireAuth.js';

function publicToken(row: {
  id: string;
  name: string;
  tokenPrefix: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

export async function createMcpToken(req: AuthRequest, res: Response) {
  const parsed = mcpTokenCreateSchema.safeParse(req.body);
  if (!parsed.success) throw Errors.badRequest('Invalid body');

  const secret = createApiTokenSecret();
  const row = await prisma.apiToken.create({
    data: {
      userId: req.userId,
      name: parsed.data.name,
      tokenHash: secret.tokenHash,
      tokenPrefix: secret.tokenPrefix,
      expiresAt: tokenExpiresAt(),
    },
  });

  res.status(201).json({
    success: true,
    message: 'API token created',
    data: { ...publicToken(row), token: secret.token },
  });
}

export async function listMcpTokens(req: AuthRequest, res: Response) {
  const rows = await prisma.apiToken.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'desc' },
  });
  res.status(200).json({
    success: true,
    message: 'API tokens fetched',
    data: rows.map(publicToken),
  });
}

export async function revokeMcpToken(req: AuthRequest, res: Response) {
  const id = req.params.id;
  if (typeof id !== 'string' || !id) throw Errors.badRequest('Invalid token id');

  const row = await prisma.apiToken.findFirst({
    where: { id, userId: req.userId },
  });
  if (!row) throw Errors.notFound('Token not found');

  const updated = row.revokedAt
    ? row
    : await prisma.apiToken.update({
        where: { id: row.id },
        data: { revokedAt: new Date() },
      });

  res.status(200).json({
    success: true,
    message: 'API token revoked',
    data: publicToken(updated),
  });
}
