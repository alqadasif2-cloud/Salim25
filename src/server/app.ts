import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { type Express } from 'express';
import { apiRouter } from './routes.ts';

export function resolveWritableDir(subDir = ''): string {
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const base = isVercel ? path.join(os.tmpdir(), 'salim-data') : path.resolve('data');
  const target = subDir ? path.join(base, subDir) : base;
  try {
    if (!fs.existsSync(target)) {
      fs.mkdirSync(target, { recursive: true });
    }
    return target;
  } catch {
    const tmpFallback = subDir ? path.join(os.tmpdir(), 'salim-data', subDir) : path.join(os.tmpdir(), 'salim-data');
    try {
      if (!fs.existsSync(tmpFallback)) {
        fs.mkdirSync(tmpFallback, { recursive: true });
      }
    } catch {}
    return tmpFallback;
  }
}

export function createExpressApp(options?: { enableStaticDist?: boolean }): Express {
  const app = express();
  app.set('trust proxy', 1);

  const allowedExactOrigins = new Set<string>();
  const addAllowedOriginUrl = (raw?: string) => {
    const clean = (raw || '').trim();
    if (!clean || clean === 'MY_APP_URL') return;
    try {
      const normalized = clean.startsWith('http://') || clean.startsWith('https://') ? clean : `https://${clean}`;
      allowedExactOrigins.add(new URL(normalized).origin.toLowerCase());
    } catch {}
  };

  addAllowedOriginUrl(process.env.APP_URL);
  addAllowedOriginUrl(process.env.VERCEL_URL);
  addAllowedOriginUrl(process.env.VERCEL_BRANCH_URL);
  addAllowedOriginUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL);

  const isAllowedOrigin = (originHeader: string): boolean => {
    try {
      const parsed = new URL(originHeader);
      const originLower = parsed.origin.toLowerCase();
      if (allowedExactOrigins.has(originLower)) return true;
      const host = parsed.hostname.toLowerCase();
      if (
        originLower === 'https://appassets.androidplatform.net' ||
        originLower === 'capacitor://localhost' ||
        originLower === 'ionic://localhost'
      ) {
        return true;
      }
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (host === 'localhost' || host === '127.0.0.1')
      ) {
        return true;
      }
      if (
        parsed.protocol === 'https:' &&
        (host.endsWith('.run.app') ||
          host === 'aistudio.google.com' ||
          host.endsWith('.aistudio.google.com') ||
          host.endsWith('.googleusercontent.com') ||
          host.endsWith('.usercontent.goog') ||
          host.endsWith('.web.app') ||
          host.endsWith('.firebaseapp.com'))
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Accept, Origin, Content-Type, Authorization, X-Requested-With, x-salim-session, x-sami-session, x-upload-id, x-offset, x-total-size, Cache-Control, Pragma'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));
  app.use(
    express.raw({
      type: ['application/octet-stream', 'application/vnd.android.package-archive'],
      limit: '100mb',
    })
  );

  const uploadsDir = resolveWritableDir('uploads');
  app.use('/uploads', express.static(uploadsDir));
  app.use('/api', apiRouter);

  const isProd = process.env.NODE_ENV === 'production';
  const resolvePublicOrDistFile = (relName: string): string | null => {
    const candidates = isProd
      ? [path.resolve('dist', relName), path.resolve('public', relName)]
      : [path.resolve('public', relName), path.resolve('dist', relName)];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  };

  app.get('/firebase-messaging-sw.js', (_req, res) => {
    const swPath = resolvePublicOrDistFile('firebase-messaging-sw.js');
    if (!swPath) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(swPath);
  });

  app.get('/manifest.json', (_req, res) => {
    const manifestPath = resolvePublicOrDistFile('manifest.json');
    if (!manifestPath) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(manifestPath);
  });

  if (options?.enableStaticDist) {
    const distDir = path.resolve('dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (/\.(?:js|css|json)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}
