import type { Request, Response } from 'express';
import { createExpressApp } from '../src/server/app.ts';
import { runWithVercelOidcToken } from '../src/server/gcpFirestoreAdmin.ts';

const app = createExpressApp({ enableStaticDist: false });

export default function handler(req: Request, res: Response) {
  const rawOidc = req.headers['x-vercel-oidc-token'];
  const oidcToken = Array.isArray(rawOidc) ? rawOidc[0] : rawOidc;
  return runWithVercelOidcToken(oidcToken, () => app(req, res));
}
