// UI kit: small, accessible primitives. Styling lives in styles.css.
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon, type IconName } from './Icon';
import { repo } from '../data';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({ variant = 'primary', icon, loading, children, className = '', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: IconName; loading?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading}
      className={`btn btn-${variant} ${className}`} aria-busy={loading || undefined}>
      {loading ? <span className="spinner" /> : icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = 'secondary', icon, children }:
  { href: string; variant?: Variant; icon?: IconName; children: ReactNode }) {
  return (
    <a href={href} className={`btn btn-${variant}`}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </a>
  );
}

export function Card({ title, icon, actions, children, className = '', pad = true }:
  { title?: ReactNode; icon?: IconName; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h3>{icon && <span className="card-icon"><Icon name={icon} size={16} /></span>}{title}</h3>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'card-body' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  useEffect(() => { document.title = `${title} · KokoHub`; }, [title]);
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Field({ label, error, hint, required, children, count }:
  { label: string; error?: string; hint?: string; required?: boolean; children: (id: string) => ReactNode; count?: [number, number] }) {
  const id = useId();
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}{required && <span className="req" aria-hidden> *</span>}</label>
      {children(id)}
      <div className="field-foot">
        {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : <span />}
        {count && <span className={`count ${count[0] > count[1] ? 'over' : ''}`}>{count[0]}/{count[1]}</span>}
      </div>
    </div>
  );
}

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input className="input" {...p} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className="input" rows={3} {...p} />;
export const Select = ({ children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className="input" {...p}>{children}</select>
);

export function Badge({ children, color, soft }: { children: ReactNode; color?: string; soft?: string }) {
  return <span className="badge" style={color ? { color, background: soft ?? `${color}1a` } : undefined}>{children}</span>;
}

export function Segmented<T extends string>({ value, options, onChange, label }:
  { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }:
  { value: T; tabs: Array<{ value: T; label: string; count?: number }>; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" type="button" aria-selected={value === t.value}
          className={value === t.value ? 'on' : ''} onClick={() => onChange(t.value)}>
          {t.label}{t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Progress({ value, color }: { value: number | null; color?: string }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${v}%`, background: color }} />
    </div>
  );
}

export function Empty({ icon = 'file', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={28} />
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Spinner({ label = 'Memuatkan…' }: { label?: string }) {
  return <div className="loading"><span className="spinner" /> {label}</div>;
}

export function Modal({ title, onClose, children, footer, wide }:
  { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className="modal-head">
        <h3>{title}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup"><Icon name="x" /></button>
      </header>
      <div className="modal-body">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </dialog>
  );
}

/** Resolves a storage path to a displayable URL (signed URL in production). */
export function Photo({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(path.startsWith('data:') ? path : null);
  useEffect(() => {
    let alive = true;
    repo.imageUrl(path).then((u) => alive && setSrc(u)).catch(() => alive && setSrc(null));
    return () => { alive = false; };
  }, [path]);
  return src ? <img src={src} alt={alt} className={className} loading="lazy" /> : <div className={`photo-ph ${className ?? ''}`} />;
}

// ---- Toasts ------------------------------------------------------------------
type Toast = { id: number; kind: 'ok' | 'err'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, kind, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}><Icon name={t.kind === 'ok' ? 'check' : 'alert'} size={16} />{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
