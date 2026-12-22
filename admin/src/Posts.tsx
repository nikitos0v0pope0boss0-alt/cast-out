import { useEffect, useState } from 'react';
import { api, when } from './api.ts';
import { Field, Table, useRun } from './ui.tsx';

interface AdminPost { id: number; title: string; body: string; imageUrl: string | null; createdAt: string; published: boolean }

/** Посты для ленты на главной: заголовок, текст и необязательная картинка по ссылке. */
export function Posts() {
  const run = useRun();
  const [rows, setRows] = useState<AdminPost[]>([]);
  const [f, setF] = useState({ title: '', body: '', imageUrl: '', published: true });
  const load = () => api<AdminPost[]>('GET', '/posts').then(setRows);
  useEffect(() => { void load(); }, []);
  const create = async () => {
    const body = { title: f.title, body: f.body, imageUrl: f.imageUrl.trim() || null, published: f.published };
    if (await run(() => api('POST', '/posts', body), 'Пост опубликован')) { setF({ ...f, title: '', body: '', imageUrl: '' }); void load(); }
  };
  const remove = async (id: number) => { if (await run(() => api('DELETE', `/posts/${id}`), 'Пост удалён')) void load(); };
  return <>
    <h3>Новый пост</h3>
    <div className="form">
      <Field label="Заголовок"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label="Картинка (ссылка, необязательно)"><input value={f.imageUrl} onChange={(e) => setF({ ...f, imageUrl: e.target.value })} /></Field>
      <Field label="Текст" wide><textarea rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
      <Field label="Сразу в ленту"><input type="checkbox" checked={f.published} onChange={(e) => setF({ ...f, published: e.target.checked })} /></Field>
    </div>
    <button type="button" className="primary" onClick={create}>Опубликовать</button>
    <h3>Посты</h3>
    <Table head={['Когда', 'Заголовок', 'Статус', '']} empty="Постов пока нет">
      {rows.map((p) => <tr key={p.id}><td>{when(p.createdAt)}</td><td>{p.title}</td><td>{p.published ? 'в ленте' : 'скрыт'}</td><td><button type="button" onClick={() => remove(p.id)}>Удалить</button></td></tr>)}
    </Table>
  </>;
}
