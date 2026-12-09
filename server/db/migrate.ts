import { readFileSync } from 'node:fs';
import type { Db } from './types.ts';

/** Схема идемпотентна. Advisory lock не даёт нескольким инстансам мигрировать одновременно. */
export async function migrate(db: Db) {
  const sql = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await db.exec(`BEGIN; SELECT pg_advisory_xact_lock(727001); ${sql}; COMMIT;`);
}
