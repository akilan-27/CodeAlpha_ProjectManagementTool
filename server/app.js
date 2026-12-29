import { createServer } from 'node:http';
import { attachSockets } from './socket.js';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { root, openDatabase } from './db/database.js';
import { authentication } from './middleware/auth.js';
import { errorHandler, requireValue } from './middleware/errorHandler.js';
import { authRoutes } from './routes/auth.js';
import { projectsRoutes } from './routes/projects.js';
import { tasksRoutes } from './routes/tasks.js';
import { notificationsRoutes } from './routes/notifications.js';

export function createApp(db = openDatabase()) {
  const app = express();
  const production = process.env.NODE_ENV === 'production';
  const configured = process.env.JWT_SECRET?.trim();
  if ((production || configured) && (!configured || Buffer.byteLength(configured) < 32))
    throw new Error('Provide a random JWT_SECRET with at least 32 bytes.');
  const auth = authentication(db, configured || randomBytes(48).toString('hex'), production);
  const server = createServer(app);
  const io = attachSockets(server, db, auth, production);
  app.locals.io = io;
  server.once('close', () => db.close());
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'upgrade-insecure-requests': production ? [] : null,
          'style-src': ["'self'"],
          'font-src': ["'self'"],
          'img-src': ["'self'"],
        },
      },
      strictTransportSecurity: production,
    }),
  );
  app.use((req, res, next) => {
    const host = req.get('host') || '';
    if (/^[a-z0-9.\-:\[\]]+$/i.test(host)) {
      const scheme = production ? 'wss' : 'ws';
      res.set(
        'Content-Security-Policy',
        res.get('Content-Security-Policy') + `;connect-src 'self' ${scheme}://${host}`,
      );
    }
    next();
  });
  app.use(cookieParser());
  app.use(express.static(join(root, 'public')));
  const assets = {
    '/icons.svg': 'lucide-static/sprite.svg',

    '/sans.woff2': '@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
  };
  for (const [route, file] of Object.entries(assets))
    app.get(route, (req, res) => res.sendFile(join(root, 'node_modules', file)));
  // All pages and the API share one origin. Cross-origin requests are unnecessary.
  app.use('/api', express.json({ limit: '16kb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('origin');
      const expected = (production ? 'https' : 'http') + '://' + req.get('host');
      requireValue(
        (!origin || origin === expected) && req.get('sec-fetch-site') !== 'cross-site',
        'Invalid origin.',
        403,
      );
      if (req.headers['content-length'] !== '0' && req.headers['content-length'] !== undefined)
        requireValue(req.is('application/json'), 'Send application/json.', 415);
      req.body ??= {};
      requireValue(typeof req.body === 'object' && !Array.isArray(req.body), 'Send a JSON object.');
    }
    next();
  });
  app.use('/api/auth', authRoutes(db, auth));
  app.use('/api/projects', auth.required, projectsRoutes(db, io));
  app.use('/api/tasks', auth.required, tasksRoutes(db, io));
  app.use('/api/notifications', auth.required, notificationsRoutes(db, io));
  app.use((req, res) => res.status(404).json({ error: 'Page not found.' }));
  app.use(errorHandler);
  return { server, io, db };
}
