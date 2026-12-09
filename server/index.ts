import { createApp } from './app.ts';
import { createDb } from './db/index.ts';
import { loadEnv } from './env.ts';
import { migrate } from './db/migrate.ts';
import { seed } from './seed/seed.ts';

const env = loadEnv();
const db = await createDb(env.databaseUrl);
await migrate(db);
await seed(db);

const server = createApp(db, env);
server.listen(env.port, () => {
  console.log(`CAST OUTFIT: http://localhost:${env.port}  (админка /admin)  db=${db.driver} payments=${env.paymentsMode}${env.devAuth ? ' DEV_AUTH' : ''}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(async () => { await db.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
