import { useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META, COMPONENTS, POSITION_SUGGESTIONS, positionRank } from '../domain/constants';
import { formatDateShort, formatPct, initials } from '../domain/format';
import { ratio, unitStats } from '../domain/stats';
import type { Component } from '../domain/types';
import { Badge, Button, Card, Empty, Field, Input, LinkButton, Modal, PageHeader, Progress, Tabs, errMsg, useToast } from '../ui/kit';
import { HBarList } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { navigate } from '../lib/router';
import { AnnualReviewPanel } from './AnnualReviewPanel';

type Tab = 'ringkasan' | 'ahli' | 'carta' | 'laporan' | 'guru' | 'tahunan';
const TABS: readonly Tab[] = ['ringkasan', 'ahli', 'carta', 'laporan', 'guru', 'tahunan'];

export function UnitProfile({ unitId, initialTab }: { unitId?: string; initialTab?: string }) {
  const { data, year, studentById, teacherById, canManageUnit, isStaff, school, reload, myUnitIds } = useSchool();
  const d = data!;
  const toast = useToast();
  const firstUnit = unitId ?? [...myUnitIds][0] ?? d.units[0]?.id;
  const unit = d.units.find((u) => u.id === firstUnit);
  const comp: Component = unit?.component ?? 'PBB';
  const [tab, setTab] = useState<Tab>(TABS.includes(initialTab as Tab) ? (initialTab as Tab) : 'ringkasan');
  const [editAdvisors, setEditAdvisors] = useState<string[] | null>(null);
  const [newUnit, setNewUnit] = useState<{ name: string; component: Component } | null>(null);
  const [busy, setBusy] = useState(false);

  const stats = useMemo(() => (unit ? unitStats([unit], d.memberships, d.meetings)[0]! : null), [unit, d]);
  const members = useMemo(() => {
    if (!unit) return [];
    const att = new Map<string, { p: number; t: number }>();
    d.attendance.filter((a) => a.component === unit.component).forEach((a) => att.set(a.studentId, { p: a.present, t: a.total }));
    return d.memberships.filter((m) => m.unitId === unit.id)
      .map((m) => ({ m, s: studentById.get(m.studentId)!, r: ratio(att.get(m.studentId)?.p ?? 0, att.get(m.studentId)?.t ?? 0) }))
      .filter((x) => x.s)
      .sort((a, b) => a.m.positionRank - b.m.positionRank || a.s.name.localeCompare(b.s.name));
  }, [unit, d, studentById]);

  if (!unit || !stats) {
    return (<><PageHeader title="Profil Unit" /><Empty icon="unit" title="Belum ada unit">Import senarai murid atau cipta unit di Urus Murid.</Empty></>);
  }

  const advisors = d.advisors.filter((a) => a.unitId === unit.id).map((a) => teacherById.get(a.teacherId)).filter(Boolean);
  const meetings = d.meetings.filter((m) => m.unitId === unit.id).sort((a, b) => a.meetingNo - b.meetingNo);
  const programs = d.programs.filter((p) => p.unitId === unit.id);
  const canEdit = canManageUnit(unit.id);
  const male = members.filter((x) => x.s.gender === 'L').length;
  const officers = members.filter((x) => x.m.positionRank < 99);
  const meta = COMPONENT_META[unit.component];

  async function setPos(membershipId: string, position: string) {
    try {
      const p = position.trim().toUpperCase() || 'Ahli';
      await repo.setPosition(membershipId, p === 'AHLI' ? 'Ahli' : p, positionRank(p));
      await reload('memberships');
    } catch (e) {
      toast('err', errMsg(e));
    }
  }

  async function saveAdvisors() {
    if (!editAdvisors) return;
    setBusy(true);
    try {
      await repo.setUnitAdvisors(school.id, unit!.id, year, editAdvisors);
      await reload('advisors');
      setEditAdvisors(null);
      toast('ok', 'Guru penasihat dikemas kini.');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function createUnit() {
    if (!newUnit || newUnit.name.trim().length < 2) return;
    setBusy(true);
    try {
      const id = await repo.saveUnit(school.id, { name: newUnit.name.trim().toUpperCase(), component: newUnit.component, maxMembers: 0, registrationOpen: true, active: true });
      await reload('units');
      setNewUnit(null);
      navigate(`/unit?id=${id}`);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader title="Profil Unit" subtitle="Pusat sehenti ahli, carta organisasi, guru penasihat dan laporan unit"
        actions={isStaff ? <Button variant="secondary" icon="plus" onClick={() => setNewUnit({ name: '', component: comp })}>Unit baharu</Button> : undefined} />
      <Card>
        <div className="grid g2">
          <Field label="Komponen">{(fid) => (
            <select id={fid} className="input" value={comp} onChange={(e) => {
              const c = e.target.value as Component;
              const u = d.units.find((x) => x.component === c);
              if (u) navigate(`/unit?id=${u.id}`);
            }}>{COMPONENTS.map((c) => <option key={c} value={c}>{COMPONENT_META[c].label}</option>)}</select>
          )}</Field>
          <Field label="Unit / pasukan">{(fid) => (
            <select id={fid} className="input" value={unit.id} onChange={(e) => navigate(`/unit?id=${e.target.value}`)}>
              {d.units.filter((u) => u.component === comp).map((u) => <option key={u.id} value={u.id}>{u.name}{myUnitIds.has(u.id) ? ' (unit saya)' : ''}</option>)}
            </select>
          )}</Field>
        </div>
      </Card>

      <Card>
        <div className="profile-head">
          <span className="avatar" style={{ background: meta.soft, color: meta.color }}><Icon name="unit" size={30} /></span>
          <div style={{ flex: 1 }}>
            <Badge color={meta.color} soft={meta.soft}>{meta.label}</Badge>
            <h2>{unit.name}</h2>
            <small className="muted">Guru penasihat: {advisors.length ? advisors.map((t) => t!.name).join(', ') : 'belum ditetapkan'}</small>
          </div>
          {canEdit && <LinkButton href={`#/laporan/baru?unit=${unit.id}`} variant="primary" icon="edit">Isi laporan</LinkButton>}
        </div>
        <div className="grid g4" style={{ marginTop: 16 }}>
          <div className="stat card"><div><small>Jumlah ahli</small><strong>{members.length}</strong><span className="sub">L {male} · P {members.length - male}</span></div></div>
          <div className="stat card"><div><small>Purata hadir</small><strong>{formatPct(stats.attendance.pct)}</strong><span className="sub">{stats.attendance.present}/{stats.attendance.total}</span></div></div>
          <div className="stat card"><div><small>Laporan</small><strong>{stats.reports}</strong><span className="sub">{stats.lastDate ? `Terkini ${formatDateShort(stats.lastDate)}` : 'Belum melapor'}</span></div></div>
          <div className="stat card"><div><small>Program / OPR</small><strong>{programs.length}</strong><span className="sub">{programs.reduce((n, p) => n + p.achievements.length, 0)} pencapaian</span></div></div>
        </div>
      </Card>

      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'ringkasan', label: 'Ringkasan' },
            { value: 'ahli', label: 'Ahli', count: members.length },
            { value: 'carta', label: 'Carta Organisasi', count: officers.length },
            { value: 'laporan', label: 'Laporan', count: meetings.length },
            { value: 'guru', label: 'Guru Penasihat', count: advisors.length },
            { value: 'tahunan', label: `Laporan Tahunan ${year}` },
          ]} />
        </div>
        <div className="card-body">
          {tab === 'tahunan' && <AnnualReviewPanel key={unit.id} unit={unit} />}

          {tab === 'ringkasan' && (
            meetings.length ? (
              <HBarList items={meetings.map((m) => ({ label: `Kali ke-${m.meetingNo} · ${formatDateShort(m.date)}`, sub: m.objective, value: m.total ? (m.present / m.total) * 100 : null, color: meta.color }))} />
            ) : <Empty title="Belum ada laporan perjumpaan" />
          )}

          {tab === 'ahli' && (
            members.length ? (
              <div className="table-wrap">
                <div className="row" style={{ justifyContent: 'flex-end', padding: '0 0 10px' }}>
                  <LinkButton href={`#/kad-keahlian/cetak?unit=${unit.id}`} icon="printer">Cetak kad keahlian ({members.length})</LinkButton>
                </div>
                <table className="table">
                  <thead><tr><th>#</th><th>Nama</th><th>Kelas</th><th>Jawatan</th><th>Kehadiran</th></tr></thead>
                  <tbody>
                    {members.map((x, i) => (
                      <tr key={x.m.id}>
                        <td>{i + 1}</td>
                        <td><a href={`#/profil-murid?id=${x.s.id}`} style={{ color: 'inherit' }}>{x.s.name}</a></td>
                        <td>{x.s.className}</td>
                        <td style={{ minWidth: 190 }}>
                          {canEdit ? (
                            <>
                              <input className="input" list="positions" defaultValue={x.m.position} aria-label={`Jawatan ${x.s.name}`}
                                onBlur={(e) => e.target.value !== x.m.position && void setPos(x.m.id, e.target.value)} style={{ padding: '5px 8px' }} />
                            </>
                          ) : x.m.position}
                        </td>
                        <td style={{ minWidth: 150 }}><div className="row" style={{ flexWrap: 'nowrap' }}><Progress value={x.r.pct} color={x.r.pct !== null && x.r.pct < school.lowAttendanceThreshold ? 'var(--warn)' : undefined} /><span className="mono">{formatPct(x.r.pct, 0)}</span></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <datalist id="positions">{POSITION_SUGGESTIONS.map((p) => <option key={p} value={p} />)}</datalist>
              </div>
            ) : <Empty icon="users" title="Tiada ahli">Tetapkan unit murid di Urus Murid atau import senarai.</Empty>
          )}

          {tab === 'carta' && (
            officers.length ? (
              <div className="org">
                {officers.map((x, i) => (
                  <div key={x.m.id} className={`org-card ${i === 0 ? 'top' : ''}`}>
                    <span className="avatar">{initials(x.s.name)}</span>
                    <div className="pos">{x.m.position}</div>
                    <div className="nm">{x.s.name}</div>
                    <small>{x.s.className}</small>
                  </div>
                ))}
              </div>
            ) : <Empty icon="users" title="Belum ada jawatan">{canEdit ? 'Tetapkan jawatan dalam tab Ahli.' : ''}</Empty>
          )}

          {tab === 'laporan' && (
            meetings.length ? (
              <ul className="list">
                {meetings.map((m) => (
                  <li key={m.id}>
                    <div><span className="title">Kali ke-{m.meetingNo} · {m.objective}</span><small>{formatDateShort(m.date)} · {m.present}/{m.total} hadir</small></div>
                    <a className="icon-btn" href={`#/laporan/${m.id}/cetak`} aria-label="PDF"><Icon name="printer" /></a>
                  </li>
                ))}
              </ul>
            ) : <Empty title="Belum ada laporan" />
          )}

          {tab === 'guru' && (
            <div className="stack">
              <ul className="list">
                {advisors.map((t) => (
                  <li key={t!.id}><span className="row"><span className="avatar">{initials(t!.name)}</span><span><span className="title">{t!.name}</span><small>{t!.email ?? 'Tiada e-mel — belum boleh log masuk'}</small></span></span></li>
                ))}
                {!advisors.length && <Empty icon="user" title="Belum ditetapkan" />}
              </ul>
              {isStaff && <Button variant="secondary" icon="edit" onClick={() => setEditAdvisors(d.advisors.filter((a) => a.unitId === unit.id).map((a) => a.teacherId))}>Tetapkan guru penasihat</Button>}
            </div>
          )}
        </div>
      </Card>

      {editAdvisors && (
        <Modal title={`Guru penasihat · ${unit.name}`} onClose={() => setEditAdvisors(null)}
          footer={<><Button variant="ghost" onClick={() => setEditAdvisors(null)}>Batal</Button><Button loading={busy} onClick={() => void saveAdvisors()}>Simpan</Button></>}>
          <p className="hint" style={{ marginTop: 0 }}>Guru penasihat boleh mengisi laporan dan menetapkan jawatan ahli bagi unit ini.</p>
          <div className="chips">
            {d.teachers.filter((t) => t.active).map((t) => (
              <button key={t.id} type="button" className={`chip ${editAdvisors.includes(t.id) ? 'on' : ''}`}
                onClick={() => setEditAdvisors(editAdvisors.includes(t.id) ? editAdvisors.filter((x) => x !== t.id) : [...editAdvisors, t.id])}>{t.name}</button>
            ))}
          </div>
        </Modal>
      )}

      {newUnit && (
        <Modal title="Unit baharu" onClose={() => setNewUnit(null)}
          footer={<><Button variant="ghost" onClick={() => setNewUnit(null)}>Batal</Button><Button loading={busy} onClick={() => void createUnit()}>Cipta</Button></>}>
          <div className="stack">
            <Field label="Komponen">{(fid) => (
              <select id={fid} className="input" value={newUnit.component} onChange={(e) => setNewUnit({ ...newUnit, component: e.target.value as Component })}>
                {COMPONENTS.map((c) => <option key={c} value={c}>{COMPONENT_META[c].label}</option>)}
              </select>
            )}</Field>
            <Field label="Nama unit" required>{(fid) => <Input id={fid} value={newUnit.name} onChange={(e) => setNewUnit({ ...newUnit, name: e.target.value })} placeholder="KELAB ROBOTIK" />}</Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
