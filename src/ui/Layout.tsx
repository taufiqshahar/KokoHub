import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { useSchool } from '../state';
import { ROLE_LABEL } from '../domain/constants';
import { repo } from '../data';
import { navigate } from '../lib/router';

interface NavItem { href: string; label: string; icon: IconName; staff?: boolean; match: (p: string) => boolean }

const NAV: Array<{ group: string; items: NavItem[] }> = [
  { group: 'Utama', items: [{ href: '#/', label: 'Dashboard', icon: 'dashboard', match: (p) => p === '/' }] },
  {
    group: 'Pelaporan',
    items: [
      { href: '#/laporan/baru', label: 'Isi Laporan', icon: 'edit', match: (p) => p === '/laporan/baru' || p.endsWith('/edit') && p.startsWith('/laporan') },
      { href: '#/laporan', label: 'Rekod Laporan', icon: 'list', match: (p) => p === '/laporan' },
      { href: '#/opr/baru', label: 'Isi OPR Program', icon: 'trophy', match: (p) => p === '/opr/baru' || p.endsWith('/edit') && p.startsWith('/opr') },
      { href: '#/opr', label: 'OPR & Pencapaian', icon: 'award', match: (p) => p === '/opr' },
    ],
  },
  {
    group: 'Pengurusan',
    items: [
      { href: '#/unit', label: 'Profil Unit', icon: 'unit', match: (p) => p.startsWith('/unit') },
      { href: '#/murid', label: 'Urus Murid & Guru', icon: 'users', staff: true, match: (p) => p === '/murid' || p === '/import' },
      { href: '#/profil-murid', label: 'Profil Murid', icon: 'user', match: (p) => p.startsWith('/profil-murid') },
    ],
  },
  { group: 'Sistem', items: [{ href: '#/tetapan', label: 'Tetapan', icon: 'settings', match: (p) => p === '/tetapan' }] },
];

export function Layout({ path, email, children }: { path: string; email: string; children: ReactNode }) {
  const { school, role, isStaff, year, setYear } = useSchool();
  const [open, setOpen] = useState(false);
  const years = Array.from({ length: Math.max(1, school.currentYear - 2024) }, (_, i) => school.currentYear - i);

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <header className="mobile-bar">
        <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Menu"><Icon name="menu" /></button>
        <strong>{school.systemName}</strong>
      </header>
      <aside className="sidebar" onClick={(e) => (e.target as HTMLElement).closest('a') && setOpen(false)}>
        <div className="brand">
          <div className="brand-mark">{school.name.replace(/^(SMK|SK|SJKC|SJKT|SMJK|SBP|MRSM)\s+/, '').slice(0, 2)}</div>
          <div>
            <strong>{school.systemName}</strong>
            <small>{school.name}</small>
          </div>
        </div>
        {repo.mode === 'demo' && <div className="demo-flag">MOD DEMO · data contoh</div>}
        <nav aria-label="Navigasi utama">
          {NAV.map((g) => {
            const items = g.items.filter((i) => !i.staff || isStaff);
            if (!items.length) return null;
            return (
              <div key={g.group} className="nav-group">
                <span>{g.group}</span>
                {items.map((i) => (
                  <a key={i.href} href={i.href} className={i.match(path) ? 'active' : ''} aria-current={i.match(path) ? 'page' : undefined}>
                    <Icon name={i.icon} size={17} />{i.label}
                  </a>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="side-foot">
          <label className="year-pick">
            <Icon name="calendar" size={15} />
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Tahun data">
              {years.map((y) => <option key={y} value={y}>Tahun {y}{y !== school.currentYear ? ' (arkib)' : ''}</option>)}
            </select>
          </label>
          <div className="who">
            <div>
              <strong title={email}>{email}</strong>
              <small>{ROLE_LABEL[role]}</small>
            </div>
            <button className="icon-btn" onClick={() => { navigate('/', { replace: true }); void repo.signOut(); }} aria-label="Log keluar" title="Log keluar">
              <Icon name="logout" size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />
      <main className="main">
        {year !== school.currentYear && (
          <div className="archive-banner">Anda sedang melihat data arkib tahun {year}. <button onClick={() => setYear(school.currentYear)}>Kembali ke {school.currentYear}</button></div>
        )}
        {children}
      </main>
    </div>
  );
}
