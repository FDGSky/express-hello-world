import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { store } from './db/store.js';
import { apiRouter } from './routes/api.js';
import { twilioRouter } from './routes/twilio.js';

const PORT = Number(process.env.PORT || 3001);

async function startServer() {
  await store.init();

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
      frameguard: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );

  // Restrict CORS to explicit allowed origin(s) or same-origin requests (never blind "*")
  const allowedOrigins = new Set(
    [
      process.env.ALLOWED_ORIGIN,
      process.env.OPENROUTER_SITE_URL,
      'https://mini-office-ai.onrender.com',
      'http://localhost:5173',
      'http://localhost:3001',
    ]
      .filter(Boolean)
      .map((u) => String(u).replace(/\/$/, ''))
  );

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || allowedOrigins.has(origin.replace(/\/$/, ''))) {
          cb(null, true);
          return;
        }
        cb(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Dedicated stricter brute-force protection for the Demo Access Gate
  app.use(
    '/api/auth/unlock',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 15,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many access code attempts. Please wait 15 minutes.' },
    })
  );

  // Dedicated AI-quota protection for LLM-invoking SMS ingestion
  app.use(
    '/api/messages/send',
    rateLimit({
      windowMs: 60 * 1000,
      max: 25,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Rate limit reached for SMS dispatch. Please wait a minute.' },
    })
  );

  // Protect Boss decision/rewrite LLM actions and destructive demo resets
  app.use(
    '/api/tickets',
    rateLimit({
      windowMs: 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many ticket actions. Please slow down.' },
    })
  );

  app.use(
    '/api/demo/reset',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Demo reset rate limit reached. Please wait before resetting again.' },
    })
  );

  app.use(
    '/api/webhooks/twilio',
    rateLimit({
      windowMs: 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  // General API rate limit to protect AI quotas (skip /auth/unlock which has its own strict limiter)
  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      max: 120,
      skip: (req) => req.path === '/auth/unlock',
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.use('/api/webhooks/twilio', twilioRouter);
  app.use('/api', apiRouter);

  // Centralized JSON error handler (prevents raw stack traces on multer upload limits or bad JSON)
  app.use(
    (
      err: Error & { code?: string; status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Attachment exceeds the 10 MB safety limit.' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        res.status(400).json({ error: 'Maximum 3 attachments allowed per SMS.' });
        return;
      }
      if (err.type === 'entity.parse.failed' || err.status === 400) {
        res.status(400).json({ error: 'Malformed request payload.' });
        return;
      }
      console.error('[Mini Office AI] Unhandled server error:', err.message);
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  // Serve built React frontend in production (never cache index.html so deploys appear immediately)
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
      })
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`[Mini Office AI] Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Mini Office AI] Fatal startup error:', err);
  process.exit(1);
});
