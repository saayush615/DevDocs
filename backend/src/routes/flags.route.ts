import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { listFlags } from '../controllers/flags.controller.js';

export const flagsRouter = Router();
flagsRouter.use(requireAuth);
flagsRouter.get('/', asyncHandler(listFlags));
