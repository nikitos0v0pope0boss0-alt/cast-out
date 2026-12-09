export type Row = Record<string, any>;

export class PgError extends Error {
  code: string; constraint?: string;
  constructor(message: string, code: string, constraint?: string) {
    super(message); this.code = code; this.constraint = constraint;
  }
}

export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Queryable {
  driver: 'pg' | 'builtin';
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}
