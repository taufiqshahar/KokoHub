import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { useSchool } from '../state';
import { ROLE_LABEL } from '../domain/constants';
import { repo } from '../data';
import { navigate } from '../lib/router';
import { needsRenewalNotice, subscriptionStatus } from '../domain/billing';
import { formatDateShort } from '../domain/format';
import { usePlatformAdmin } from '../lib/usePlatformAdmin';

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
      { href: '#/laporan-tahunan', label: 'Laporan Tahunan', icon: 'file', match: (p) => p === '/laporan-tahunan' },
      { href: '#/pajsk', label: 'Markah PAJSK', icon: 'check', match: (p) => p === '/pajsk' },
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
  {
    group: 'Sistem',
    items: [
      { href: '#/langganan', label: 'Langganan', icon: 'award', staff: true, match: (p) => p.startsWith('/langganan') },
      { href: '#/tetapan', label: 'Tetapan', icon: 'settings', match: (p) => p === '/tetapan' },
    ],
  },
];

export function Layout({ path, email, children }: { path: string; email: string; children: ReactNode }) {
  const { school, role, isStaff, isAdmin, year, setYear } = useSchool();
  const [open, setOpen] = useState(false);
  const isOperator = usePlatformAdmin();
  const sub = subscriptionStatus(school);
  // Teachers only hear about it once it affects them (grace / expired).
  const showSub = needsRenewalNotice(sub) && (isStaff || sub.state !== 'trial') && !path.startsWith('/langganan');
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
          {isOperator && (
            <div className="nav-group">
              <span>Operator</span>
              <a href="#/platform"><Icon name="shield" size={17} />Konsol Platform</a>
            </div>
          )}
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
        {showSub && (
          <div className={`sub-banner ${sub.state}`} role="status">
            <Icon name="alert" size={18} />
            <span>
              {sub.state === 'trial' && <>Tempoh percubaan tamat dalam <b>{sub.daysLeft} hari</b> ({formatDateShort(sub.expiresAt!.slice(0, 10))}).</>}
              {sub.state === 'grace' && <>Langganan telah tamat. Laporan &amp; OPR baharu akan dikunci dalam <b>{sub.daysLeft} hari</b>.</>}
              {sub.state === 'expired' && <>Langganan telah tamat — laporan &amp; OPR baharu dikunci. Rekod sedia ada masih boleh dilihat dan dieksport.</>}
              {!isStaff && ' Sila maklumkan Setiausaha Kokurikulum.'}
            </span>
            {isStaff && <a className="btn btn-primary" href="#/langganan">{isAdmin ? (sub.state === 'trial' ? 'Langgan sekarang' : 'Perbaharui') : 'Lihat langganan'}</a>}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
