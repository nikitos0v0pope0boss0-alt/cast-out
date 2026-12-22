import type { Db } from '../db/index.ts';
import { bad, notFound } from '../lib/util.ts';

export interface Post { id: number; title: string; body: string; imageUrl: string | null; createdAt: string }
const view = (r: any): Post => ({ id: Number(r.id), title: r.title, body: r.body, imageUrl: r.image_url ?? null, createdAt: new Date(r.created_at).toISOString() });

/** Лента для игроков: только опубликованные посты, новые сверху. */
export async function listPosts(db: Db): Promise<Post[]> {
  const rows = await db.query('SELECT * FROM posts WHERE published ORDER BY created_at DESC LIMIT 20');
  return rows.map(view);
}

export async function adminListPosts(db: Db) {
  const rows = await db.query('SELECT * FROM posts ORDER BY created_at DESC LIMIT 100');
  return rows.map((r) => ({ ...view(r), published: !!r.published }));
}

export async function adminCreatePost(db: Db, input: { title: string; body: string; imageUrl?: string | null; published: boolean }) {
  const title = input.title.trim();
  if (!title) throw bad('Нужен заголовок');
  const [r] = await db.query('INSERT INTO posts(title, body, image_url, published) VALUES ($1,$2,$3,$4) RETURNING *',
    [title, input.body ?? '', input.imageUrl || null, input.published]);
  return view(r);
}

export async function adminDeletePost(db: Db, id: number) {
  const [r] = await db.query('DELETE FROM posts WHERE id=$1 RETURNING id', [id]);
  if (!r) throw notFound('Пост не найден');
  return { ok: true };
}
