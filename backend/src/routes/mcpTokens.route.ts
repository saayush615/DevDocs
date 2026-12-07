import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import {
  createMcpToken,
  listMcpTokens,
  revokeMcpToken,
} from '../controllers/mcpTokens.controller.js';

export const mcpTokensRouter = Router();
mcpTokensRouter.use(requireAuth);

mcpTokensRouter.post('/', asyncHandler(createMcpToken));
mcpTokensRouter.get('/', asyncHandler(listMcpTokens));
mcpTokensRouter.delete('/:id', asyncHandler(revokeMcpToken));
