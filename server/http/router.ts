import type { IncomingMessage } from 'node:http';

export interface Ctx {
  req: IncomingMessage;
  params: Record<string, string>;
  query: URLSearchParams;
  body: any;
  ip: string;
  userId: number;
}
export type Access = 'public' | 'user' | 'admin';
export type Handler = (ctx: Ctx) => Promise<unknown>;
interface Route { method: string; parts: string[]; access: Access; handler: Handler; bodyLimit: number }

export class Router {
  private routes: Route[] = [];
  add(method: string, path: string, access: Access, handler: Handler, bodyLimit = 64 * 1024) {
    this.routes.push({ method, parts: path.split('/'), access, handler, bodyLimit });
  }
  match(method: string, path: string) {
    const parts = path.split('/');
    for (const r of this.routes) {
      if (r.method !== method || r.parts.length !== parts.length) continue;
      const params: Record<string, string> = {};
      if (r.parts.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = parts[i]!), true) : p === parts[i])))
        return { route: r, params };
    }
    return null;
  }
}
