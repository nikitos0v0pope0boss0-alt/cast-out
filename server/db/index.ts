import { PgConnection } from './pgwire.ts';
import type { Db, Queryable, Row } from './types.ts';

export type { Db, Queryable, Row } from './types.ts';

interface Conn {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
  exec(sql: string): Promise<unknown>;
  release(broken: boolean): void;
}

interface Provider { driver: Db['driver']; acquire(): Promise<Conn>; close(): Promise<void> }

function builtinProvider(url: string, max: number): Provider {
  const idle: PgConnection[] = [];
  const waiting: (() => void)[] = [];
  let busy = 0;
  return {
    driver: 'builtin',
    async acquire() {
      while (busy >= max) await new Promise<void>((r) => waiting.push(r));
      busy++;
      try {
        let c = idle.pop();
        while (c?.dead) c = idle.pop();
        if (!c) { c = new PgConnection(url); await c.connect(); }
        const conn = c;
        return {
          query: (s, p) => conn.query(s, p),
          exec: (s) => conn.exec(s),
          release(broken) {
            if (broken) conn.close(); else if (!conn.dead) idle.push(conn);
            busy--; waiting.shift()?.();
          },
        };
      } catch (e) { busy--; waiting.shift()?.(); throw e; }
    },
    async close() { for (const c of idle.splice(0)) c.close(); },
  };
}

async function pgProvider(url: string, max: number): Promise<Provider | null> {
  if (process.env.DB_DRIVER === 'builtin') return null;
  let mod: any;
  try { const name = 'pg'; mod = await import(name); } catch { return null; }
  const pg = mod.default ?? mod;
  pg.types.setTypeParser(20, Number);   // int8
  pg.types.setTypeParser(1700, Number); // numeric
  const pool = new pg.Pool({ connectionString: url, max });
  pool.on('error', (e: Error) => console.error('[db] idle client error', e.message));
  return {
    driver: 'pg',
    async acquire() {
      const client = await pool.connect();
      return {
        query: async (s, p) => (await client.query(s, p)).rows,
        exec: (s) => client.query(s),
        release: (broken) => client.release(broken),
      };
    },
    close: () => pool.end(),
  };
}

export async function createDb(url: string, max = Number(process.env.DB_POOL ?? 15)): Promise<Db> {
  const provider = (await pgProvider(url, max)) ?? builtinProvider(url, max);

  async function withConn<T>(fn: (c: Conn) => Promise<T>): Promise<T> {
    const c = await provider.acquire();
    let broken = false;
    try { return await fn(c); }
    catch (e) { if (!(e as { code?: string }).code) broken = true; throw e; }
    finally { c.release(broken); }
  }

  return {
    driver: provider.driver,
    query: <T = Row>(s: string, p?: unknown[]) => withConn((c) => c.query(s, p) as Promise<T[]>),
    exec: async (s) => { await withConn((c) => c.exec(s)); },
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      const c = await provider.acquire();
      let broken = false;
      try {
        await c.query('BEGIN');
        const result = await fn({ query: <R = Row>(s: string, p?: unknown[]) => c.query(s, p) as Promise<R[]> });
        await c.query('COMMIT');
        return result;
      } catch (e) {
        try { await c.query('ROLLBACK'); } catch { broken = true; }
        throw e;
      } finally { c.release(broken); }
    },
    close: () => provider.close(),
  };
}
