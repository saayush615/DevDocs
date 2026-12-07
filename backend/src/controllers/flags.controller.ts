import type { Response } from 'express';
import { prisma } from '../lib/prisma.js';
import type { AuthRequest } from '../middleware/requireAuth.js';

export async function listFlags(req: AuthRequest, res: Response) {
  const rows = await prisma.flag.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { document: { select: { id: true, title: true } } },
  });

  res.status(200).json({
    success: true,
    message: 'Flags fetched',
    data: rows.map((row) => ({
      id: row.id,
      reason: row.reason,
      note: row.note,
      documentId: row.documentId,
      documentTitle: row.document?.title ?? null,
      createdAt: row.createdAt,
    })),
  });
}
