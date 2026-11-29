import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { DowngradeError } from './db/index.js';
import { startJobs } from './jobs.js';

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { app, ctx } = await buildApp({ logger: true }).catch((e) => {
    if (e instanceof DowngradeError) { console.error(`\n${e.message}\n`); process.exit(3); }
    throw e;
  });
  const stop = ctx.cfg.jobs ? startJobs(ctx, app.log) : () => undefined;
  await app.listen({ port: Number(process.env.PORT ?? 3100), host: process.env.HOST ?? '0.0.0.0' });
  const shutdown = async () => { stop(); await app.close(); process.exit(0); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
