
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import helmet from 'helmet';
import path from 'node:path';
import { config } from './config/env.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { dashboardRouter } from './routes/dashboard.js';
import { documentsRouter } from './routes/documents.js';
import { healthRouter } from './routes/health.js';
import { healthContextRouter } from './routes/healthContext.js';
import { remindersRouter } from './routes/reminders.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://*.googleusercontent.com',
          ],
          frameSrc: [
            "'self'",
            'blob:',
            'https://accounts.google.com',
            'https://*.firebaseapp.com',
          ],
          objectSrc: ["'none'"],
          scriptSrc: [
            "'self'",
            'https://apis.google.com',
            'https://www.gstatic.com',
          ],
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://fonts.googleapis.com',
          ],
          fontSrc: [
            "'self'",
            'data:',
            'https://fonts.gstatic.com',
          ],
          connectSrc: [
            "'self'",
            'https://*.googleapis.com',
            'https://*.firebaseio.com',
            'https://*.firebaseapp.com',
          ],
        },
      },
    })
  );

  app.use(
    cors({
      origin: config.clientOrigin.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));

  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/health-context', healthContextRouter);
  app.use('/api/reminders', remindersRouter);
  app.use('/api', chatRouter);

  // Multer & JSON error handler
  app.use(
    (
      err: Error & { status?: number; code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Uploaded file exceeds the 15 MB limit.' });
        return;
      }
      if (err.code === 'ENOENT') {
        res.status(404).json({ error: 'Requested resource was not found.' });
        return;
      }
      const status =
        err.status && err.status >= 400 && err.status < 600
          ? err.status
          : err instanceof SyntaxError
            ? 400
            : 500;
      if (status >= 500) {
        console.error('[MediTrace API] Unhandled request error:', err);
        res.status(500).json({ error: 'An internal server error occurred.' });
        return;
      }
      res.status(status).json({ error: err.message || 'Request failed.' });
    }
  );

  // Serve built Vite client in production / unified server mode
  const clientDist = path.join(config.rootDir, 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}
