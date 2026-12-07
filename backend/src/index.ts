import 'dotenv/config';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './lib/auth.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import { documentsRouter } from './routes/documents.route.js';
import { conversationsRouter } from './routes/conversations.route.js';
import { chatRouter } from './routes/chat.route.js';
import { quotaRouter } from './routes/quota.route.js';
import { voiceRouter } from './routes/voice.route.js';
import { mcpTokensRouter } from './routes/mcpTokens.route.js';
import { flagsRouter } from './routes/flags.route.js';
import { authBurstLimiter, chatBurstLimiter, mcpIpLimiter } from './middleware/rateLimit.js';
import { attachMcpUser, handleMcp, mcpBearerAuth } from './mcp/handler.js';

const app: Express = express();
const port = 3001;

app.use(
  cors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  }),
);

app.use('/api/auth', authBurstLimiter);
app.all('/api/auth/*splat', toNodeHandler(auth)); // better auth route

app.use(express.json());

app.get('/api', (_req: Request, res: Response) => {
  res.send('Welcome to DevDocs');
});

app.use('/api/document', documentsRouter);
app.use('/api/conversation', conversationsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/quota', quotaRouter);
app.use('/api/voice', voiceRouter);
app.use('/api/mcp/tokens', mcpTokensRouter);
app.use('/api/flags', flagsRouter);

app.all('/mcp', mcpIpLimiter, mcpBearerAuth, attachMcpUser, chatBurstLimiter, handleMcp);

app.use(notFound);
app.use(errorHandler);

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
