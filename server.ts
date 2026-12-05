import 'dotenv/config';
import { createServer as createViteServer } from 'vite';
import { createExpressApp } from './src/server/app.ts';
import { startFirestorePushWatcher, stopFirestorePushWatcher } from './src/server/fcm.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createExpressApp({ enableStaticDist: isProd });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Salim Server] Listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
    startFirestorePushWatcher();
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[Salim Server] Received ${signal}, shutting down cleanly...`);
    stopFirestorePushWatcher();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[Salim Server] Failed to start:', err);
  process.exit(1);
});
