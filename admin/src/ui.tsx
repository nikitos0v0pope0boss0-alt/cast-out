import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

const Notify = createContext<(message: string, error?: boolean) => void>(() => {});
export const useNotify = () => useContext(Notify);

export function NotifyProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; error: boolean; id: number } | null>(null);
  const notify = useCallback((text: string, error = false) => {
    const id = Math.random();
    setMsg({ text, error, id });
    setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), 4000);
  }, []);
  return <Notify.Provider value={notify}>{children}{msg && <div className={msg.error ? 'toast error' : 'toast'} role="status">{msg.text}</div>}</Notify.Provider>;
}

/** Выполняет действие и показывает результат; возвращает true при успехе. */
export function useRun() {
  const notify = useNotify();
  return useCallback(async (fn: () => Promise<unknown>, ok = 'Сохранено') => {
    try { await fn(); notify(ok); return true; } catch (e) { notify((e as Error).message, true); return false; }
  }, [notify]);
}

export const Field = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) =>
  <label className={wide ? 'field wide' : 'field'}><span>{label}</span>{children}</label>;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-wrap" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Закрыть">✕</button></header>
        {children}
      </div>
    </div>
  );
}

export const Table = ({ head, children, empty }: { head: string[]; children: ReactNode[]; empty?: string }) => (
  <div className="table-wrap"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{children.length ? children : <tr><td colSpan={head.length} className="muted">{empty ?? 'Пусто'}</td></tr>}</tbody></table></div>
);

export const RarityDot = ({ color }: { color: string }) => <i className="dot" style={{ background: color }} />;
