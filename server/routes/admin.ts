import { adminCreatePost, adminDeletePost, adminListPosts } from '../services/posts.ts';
import { setPassTier } from '../services/pass.ts';
import { z } from 'zod';
import type { App } from '../app.ts';
import * as admin from '../services/admin.ts';
import { toItem } from '../services/catalog.ts';
import { refund } from '../services/payments.ts';
import { getConfig, resetConfigCache, saveConfig } from '../services/settings.ts';

const id = z.coerce.number().int().positive();

export function adminRoutes({ router, db, env, bot }: App) {
  const A = 'admin' as const;
  router.add('GET', '/api/admin/stats', A, () => admin.stats(db));

  router.add('GET', '/api/admin/items', A, async () =>
    (await db.query('SELECT * FROM items ORDER BY id')).map((r) => ({ ...toItem(r), enabled: r.enabled, shopOnly: r.shop_only })));
  router.add('POST', '/api/admin/items', A, ({ body }) => admin.saveItem(db, null, body));
  router.add('PUT', '/api/admin/items/:id', A, ({ body, params }) => admin.saveItem(db, id.parse(params.id), body));
  router.add('DELETE', '/api/admin/items/:id', A, ({ params }) => admin.deleteItem(db, id.parse(params.id)));
  router.add('POST', '/api/admin/items/:id/image', A, ({ body, params }) =>
    admin.uploadImage(db, env.uploadsDir, id.parse(params.id), z.string().nullable().parse(body?.dataBase64)), 2_500_000);

  router.add('GET', '/api/admin/cases', A, () => admin.listCases(db));
  router.add('POST', '/api/admin/cases', A, ({ body }) => admin.saveCase(db, null, body));
  router.add('PUT', '/api/admin/cases/:id', A, ({ body, params }) => admin.saveCase(db, id.parse(params.id), body));

  router.add('GET', '/api/admin/players', A, ({ query }) => admin.listPlayers(db, query.get('q') ?? ''));
  router.add('GET', '/api/admin/players/:id', A, ({ params }) => admin.playerDetail(db, id.parse(params.id)));
  router.add('POST', '/api/admin/players/:id/grant', A, async ({ params, body }) => {
    const b = z.object({ lave: z.number().int().optional(), itemId: z.number().int().positive().optional(), freeCases: z.number().int().min(-10).max(100).optional() }).parse(body);
    await admin.grant(db, id.parse(params.id), b); return { ok: true };
  });
  router.add('POST', '/api/admin/players/:id/pass-tier', A, async ({ params, body }) => {
    const b = z.object({ tier: z.enum(['free', 'silver', 'gold']) }).parse(body);
    return setPassTier(db, id.parse(params.id), b.tier);
  });
  router.add('GET', '/api/admin/posts', A, ({ }) => adminListPosts(db));
  router.add('POST', '/api/admin/posts', A, ({ body }) => {
    const b = z.object({ title: z.string().max(120), body: z.string().max(4000).default(''), imageUrl: z.string().url().nullable().optional(), published: z.boolean().default(true) }).parse(body);
    return adminCreatePost(db, b);
  });
  router.add('DELETE', '/api/admin/posts/:id', A, ({ params }) => adminDeletePost(db, id.parse(params.id)));
  router.add('DELETE', '/api/admin/players/:id/items/:item', A, async ({ params }) => {
    await admin.revokeItem(db, id.parse(params.id), id.parse(params.item)); return { ok: true };
  });
  router.add('POST', '/api/admin/players/:id/ban', A, async ({ params, body }) => {
    const b = z.object({ banned: z.boolean(), reason: z.string().default('') }).parse(body);
    await admin.setBan(db, id.parse(params.id), b.banned, b.reason); return { ok: true };
  });

  router.add('GET', '/api/admin/transactions', A, ({ query }) => admin.transactions(db, query.get('userId') ? id.parse(query.get('userId')) : null));
  router.add('GET', '/api/admin/payments', A, () => admin.paymentsList(db));
  router.add('POST', '/api/admin/payments/:id/refund', A, async ({ params }) => {
    await refund(db, bot, z.string().uuid().parse(params.id));
    await admin.log(db, 'refund', { id: params.id }); return { ok: true };
  });

  router.add('GET', '/api/admin/events', A, () => admin.listEventsAdmin(db));
  router.add('POST', '/api/admin/events', A, ({ body }) => admin.createEvent(db, body));
  router.add('POST', '/api/admin/events/:id/end', A, async ({ params }) => { await admin.endEvent(db, id.parse(params.id)); return { ok: true }; });

  router.add('GET', '/api/admin/config', A, () => { resetConfigCache(); return getConfig(db); });
  router.add('PUT', '/api/admin/config', A, async ({ body }) => {
    const saved = await saveConfig(db, body);
    await admin.log(db, 'config', {}); return saved;
  });
}
