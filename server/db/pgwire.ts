/**
 * Минимальный клиент протокола PostgreSQL v3 (trust / password / SCRAM-SHA-256, опционально TLS).
 * Используется, если пакет `pg` не установлен. Для боевого окружения с `npm install`
 * автоматически берётся `pg` (см. db/index.ts).
 */
import net from 'node:net';
import tls from 'node:tls';
import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import { PgError, type Row } from './types.ts';

interface Pending {
  resolve: (rows: Row[]) => void; reject: (e: Error) => void;
  rows: Row[]; fields: { name: string; oid: number }[]; error?: Error;
}

export function decode(oid: number, text: string): unknown {
  switch (oid) {
    case 16: return text === 't';
    case 20: case 21: case 23: case 700: case 701: case 1700: return Number(text);
    case 114: case 3802: return JSON.parse(text);
    case 1114: case 1184: return new Date(text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
    default: return text;
  }
}

const cstr = (s: string) => Buffer.from(s + '\0');
const i16 = (n: number) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const i32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const msg = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(type), i32(body.length + 4), body]);
};

export class PgConnection {
  private socket!: net.Socket;
  private buffer = Buffer.alloc(0);
  private pending: Pending | null = null;
  private ready: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private scram: { nonce: string; firstBare: string; serverSig?: Buffer } | null = null;
  private url: URL;
  dead = false;

  constructor(url: string) { this.url = new URL(url); }

  async connect(): Promise<void> {
    const host = this.url.hostname || '127.0.0.1';
    const port = Number(this.url.port || 5432);
    const sslmode = this.url.searchParams.get('sslmode');
    let socket = await new Promise<net.Socket>((res, rej) => {
      const s = net.connect({ host, port }, () => res(s));
      s.once('error', rej);
    });
    if (sslmode && sslmode !== 'disable') {
      socket.write(Buffer.concat([i32(8), i32(80877103)]));
      const answer = await new Promise<Buffer>((res) => socket.once('data', res));
      if (answer.toString() !== 'S') throw new Error('PostgreSQL не поддерживает TLS');
      const plain = socket;
      socket = await new Promise<tls.TLSSocket>((res, rej) => {
        const t = tls.connect({ socket: plain, servername: net.isIP(host) ? undefined : host,
          rejectUnauthorized: sslmode.startsWith('verify') }, () => res(t));
        t.once('error', rej);
      });
    }
    this.socket = socket;
    socket.on('data', (d) => this.onData(d));
    socket.on('error', (e) => this.fail(e));
    socket.on('close', () => this.fail(new Error('Соединение с PostgreSQL закрыто')));
    const params = Buffer.concat([
      cstr('user'), cstr(decodeURIComponent(this.url.username || 'postgres')),
      cstr('database'), cstr(this.url.pathname.slice(1) || 'postgres'),
      cstr('client_encoding'), cstr('UTF8'), cstr('DateStyle'), cstr('ISO'), Buffer.from([0]),
    ]);
    await new Promise<void>((resolve, reject) => {
      this.ready = { resolve, reject };
      socket.write(Buffer.concat([i32(params.length + 8), i32(196608), params]));
    });
  }

  /** Параметризованный запрос (extended protocol) — значения никогда не склеиваются с SQL. */
  query(sql: string, params: unknown[] = []): Promise<Row[]> {
    const values = params.map((v) => {
      if (v === null || v === undefined) return i32(-1);
      const text = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
      const b = Buffer.from(text);
      return Buffer.concat([i32(b.length), b]);
    });
    return this.send(Buffer.concat([
      msg('P', cstr(''), cstr(sql), i16(0)),
      msg('B', cstr(''), cstr(''), i16(0), i16(values.length), ...values, i16(0)),
      msg('D', Buffer.from('P'), cstr('')),
      msg('E', cstr(''), i32(0)),
      msg('S'),
    ]));
  }

  /** Несколько операторов за раз (миграции). */
  exec(sql: string): Promise<Row[]> { return this.send(msg('Q', cstr(sql))); }

  close() { if (!this.dead) { this.dead = true; this.socket.end(msg('X')); } }

  private send(data: Buffer): Promise<Row[]> {
    if (this.dead) return Promise.reject(new Error('Соединение с PostgreSQL закрыто'));
    if (this.pending) return Promise.reject(new Error('Соединение занято'));
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject, rows: [], fields: [] };
      this.socket.write(data);
    });
  }

  private fail(e: Error) {
    this.dead = true;
    this.ready?.reject(e); this.ready = null;
    this.pending?.reject(e); this.pending = null;
  }

  private onData(data: Buffer) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.buffer.length >= 5) {
      const len = this.buffer.readInt32BE(1);
      if (this.buffer.length < len + 1) break;
      const type = String.fromCharCode(this.buffer[0]!);
      const body = this.buffer.subarray(5, len + 1);
      this.buffer = this.buffer.subarray(len + 1);
      try { this.onMessage(type, body); } catch (e) { this.fail(e as Error); this.socket.destroy(); }
    }
  }

  private onMessage(type: string, body: Buffer) {
    const p = this.pending;
    if (type === 'R') return this.onAuth(body);
    if (type === 'E') {
      const f: Record<string, string> = {};
      for (const part of body.toString().split('\0')) if (part) f[part[0]!] = part.slice(1);
      const err = new PgError(f.M ?? 'Ошибка PostgreSQL', f.C ?? '', f.n);
      if (p) p.error = err; else this.fail(err);
    } else if (type === 'T' && p) {
      p.fields = []; p.rows = [];
      let o = 2;
      for (let i = 0; i < body.readInt16BE(0); i++) {
        const end = body.indexOf(0, o);
        p.fields.push({ name: body.toString('utf8', o, end), oid: body.readInt32BE(end + 7) });
        o = end + 19;
      }
    } else if (type === 'D' && p) {
      const row: Row = {};
      let o = 2;
      for (const f of p.fields) {
        const n = body.readInt32BE(o); o += 4;
        if (n < 0) row[f.name] = null;
        else { row[f.name] = decode(f.oid, body.toString('utf8', o, o + n)); o += n; }
      }
      p.rows.push(row);
    } else if (type === 'Z') {
      if (this.ready) { this.ready.resolve(); this.ready = null; return; }
      this.pending = null;
      if (p) p.error ? p.reject(p.error) : p.resolve(p.rows);
    }
  }

  private onAuth(body: Buffer) {
    const kind = body.readInt32BE(0);
    const password = decodeURIComponent(this.url.password);
    if (kind === 0) return;
    if (kind === 3) { this.socket.write(msg('p', cstr(password))); return; }
    if (kind === 5) {
      const md5 = (v: string | Buffer) => createHash('md5').update(v).digest('hex');
      const inner = md5(password + decodeURIComponent(this.url.username));
      this.socket.write(msg('p', cstr('md5' + md5(Buffer.concat([Buffer.from(inner), body.subarray(4, 8)])))));
      return;
    }
    if (kind === 10) {
      const nonce = randomBytes(18).toString('base64');
      const firstBare = `n=*,r=${nonce}`;
      this.scram = { nonce, firstBare };
      const first = Buffer.from('n,,' + firstBare);
      this.socket.write(msg('p', cstr('SCRAM-SHA-256'), i32(first.length), first));
      return;
    }
    if (kind === 11 && this.scram) {
      const serverFirst = body.subarray(4).toString();
      const attrs = Object.fromEntries(serverFirst.split(',').map((a) => [a[0], a.slice(2)]));
      if (!attrs.r?.startsWith(this.scram.nonce)) throw new Error('SCRAM: неверный nonce');
      const salted = pbkdf2Sync(password.normalize(), Buffer.from(attrs.s!, 'base64'), Number(attrs.i), 32, 'sha256');
      const hmac = (k: Buffer, v: string) => createHmac('sha256', k).update(v).digest();
      const clientKey = hmac(salted, 'Client Key');
      const stored = createHash('sha256').update(clientKey).digest();
      const finalBare = `c=biws,r=${attrs.r}`;
      const auth = `${this.scram.firstBare},${serverFirst},${finalBare}`;
      const sig = hmac(stored, auth);
      const proof = Buffer.from(clientKey.map((x, i) => x ^ sig[i]!)).toString('base64');
      this.scram.serverSig = hmac(hmac(salted, 'Server Key'), auth);
      this.socket.write(msg('p', Buffer.from(`${finalBare},p=${proof}`)));
      return;
    }
    if (kind === 12 && this.scram?.serverSig) {
      const got = Buffer.from(body.subarray(4).toString().slice(2), 'base64');
      if (got.length !== 32 || !timingSafeEqual(got, this.scram.serverSig)) throw new Error('SCRAM: сервер не подтверждён');
      return;
    }
    throw new Error(`Неподдерживаемый метод авторизации PostgreSQL (${kind})`);
  }
}
