import { useMemo, useState } from 'react';
import type { Student } from '../domain/types';
import { Input } from './kit';
import { Icon } from './Icon';

/** Search-and-add picker for students; selected students shown as removable chips. */
export function StudentPicker({ students, value, onChange, max, placeholder = 'Cari nama atau kelas murid…' }: {
  students: readonly Student[];
  value: string[];
  onChange: (ids: string[]) => void;
  max?: number;
  placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const matches = useMemo(() => {
    const t = q.trim().toUpperCase();
    if (t.length < 2) return [];
    return students
      .filter((s) => s.status === 'aktif' && !value.includes(s.id) && `${s.name} ${s.className}`.includes(t))
      .slice(0, 12);
  }, [q, students, value]);
  const full = max !== undefined && value.length >= max;

  return (
    <div className="stack" style={{ gap: 8 }}>
      {!full && (
        <div style={{ position: 'relative' }}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Cari murid" />
          {matches.length > 0 && (
            <ul className="list card" style={{ position: 'absolute', zIndex: 10, left: 0, right: 0, top: '100%', marginTop: 4, padding: '4px 10px', maxHeight: 260, overflowY: 'auto' }}>
              {matches.map((s) => (
                <li key={s.id} style={{ cursor: 'pointer' }} onClick={() => { onChange([...value, s.id]); setQ(''); }}>
                  <span><span className="title">{s.name}</span><small>{s.className}</small></span>
                  <Icon name="plus" size={16} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {value.length > 0 && (
        <div className="chips">
          {value.map((id) => (
            <span key={id} className="chip on" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              {byId.get(id)?.name ?? 'Murid'} <small style={{ opacity: .8 }}>{byId.get(id)?.className}</small>
              <button type="button" aria-label="Buang" onClick={() => onChange(value.filter((x) => x !== id))}
                style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0, display: 'grid' }}><Icon name="x" size={13} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
