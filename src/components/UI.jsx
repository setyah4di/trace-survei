import { useEffect, useState, useCallback } from 'react';
import Icon from './Icons.jsx';
import { initials } from '../utils.js';
import { api } from '../api.js';

export function notify(message, type = 'default') {
  window.dispatchEvent(new CustomEvent('ts-toast', { detail: { message, type } }));
}

export function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const on = (e) => {
      const id = Math.random().toString(36).slice(2);
      setItems((prev) => [...prev, { id, ...e.detail }]);
      setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== id)), 4000);
    };
    window.addEventListener('ts-toast', on);
    return () => window.removeEventListener('ts-toast', on);
  }, []);
  return (
    <div className="toast-stack">
      {items.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>)}
    </div>
  );
}

export function Modal({ open, onClose, title, sub, children, footer, wide }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {sub && <div className="modal-sub">{sub}</div>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Badge({ tone = 'gray', dot, children }) {
  return <span className={`badge ${tone} ${dot ? 'dot' : ''}`}>{children}</span>;
}

export function Avatar({ name, tone, sm }) {
  return <div className={`avatar ${tone || ''} ${sm ? 'sm' : ''}`}>{initials(name)}</div>;
}

export function Empty({ text = 'Belum ada data.', icon = 'file' }) {
  return <div className="empty"><Icon name={icon} /><div>{text}</div></div>;
}

export function Loading({ text = 'Memuat data…' }) {
  return <div className="empty"><div className="pulse-dot" style={{ background: '#4f46e5', margin: '0 auto 8px' }} />{text}</div>;
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="form-error" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span>{error}</span>
      {onRetry && <button className="btn btn-sm" onClick={onRetry} style={{ marginLeft: 'auto' }}>Coba lagi</button>}
    </div>
  );
}

export function StatCard({ label, value, icon, tone = '', foot }) {
  return (
    <div className="stat">
      <div className="stat-top">
        <div className="stat-label">{label}</div>
        <div className={`stat-icon ${tone}`}><Icon name={icon} /></div>
      </div>
      <div className="stat-value">{value}</div>
      {foot && <div className="stat-foot">{foot}</div>}
    </div>
  );
}

export function Progress({ value, tone }) {
  return <div className={`progress ${tone || ''}`}><span style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></div>;
}

export function useFetch(path, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!!path);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!path) { setLoading(false); return; }
    let alive = true;
    setLoading(true);
    setError(null);
    api(path)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, loading, error, reload, setData };
}
