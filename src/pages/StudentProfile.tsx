import { useMemo, useState } from 'react';
import { useSchool } from '../state';
import { COMPONENT_META, COMPONENTS, PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL, gradeLabel } from '../domain/constants';
import { formatDateShort, formatPct, initials } from '../domain/format';
import type { Component } from '../domain/types';
import { useStudentProfile } from '../lib/useStudentProfile';
import { navigate } from '../lib/router';
import { Badge, Card, Empty, Input, LinkButton, PageHeader, Progress, Spinner, Tabs } from '../ui/kit';
import { Icon } from '../ui/Icon';

export function StudentProfile({ id }: { id?: string }) {
  const { data, school, isStaff } = useSchool();
  const d = data!;
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Component>('PBB');
  const p = useStudentProfile(id);

  const matches = useMemo(() => {
    const t = q.trim().toUpperCase();
    return t.length < 2 ? [] : d.students.filter((s) => `${s.name} ${s.className}`.includes(t)).slice(0, 10);
  }, [q, d.students]);

  return (
    <div className="stack">
      <PageHeader title="Profil Murid" subtitle="Rekod kehadiran, jawatan, penglibatan dan pencapaian seorang murid" />
      <Card>
        <div style={{ position: 'relative' }}>
          <Input placeholder="Cari nama murid atau kelas…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari murid" />
          {matches.length > 0 && (
            <ul className="list card" style={{ position: 'absolute', zIndex: 10, left: 0, right: 0, marginTop: 4, padding: '4px 10px' }}>
              {matches.map((s) => (
                <li key={s.id} style={{ cursor: 'pointer' }} onClick={() => { setQ(''); navigate(`/profil-murid?id=${s.id}`); }}>
                  <span><span className="title">{s.name}</span><small>{s.className}{s.status !== 'aktif' ? ` · ${s.status}` : ''}</small></span><Icon name="chevron" />
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {!id ? <Card><Empty icon="user" title="Pilih murid">Cari nama murid untuk melihat profil kokurikulum.</Empty></Card>
        : !p ? <Card><Empty icon="alert" title="Murid tidak dijumpai" /></Card> : (
          <>
            <Card>
              <div className="profile-head">
                <span className="avatar">{initials(p.student.name)}</span>
                <div style={{ flex: 1 }}>
                  <h2>{p.student.name}</h2>
                  <div className="row" style={{ gap: 6, marginTop: 6 }}>
                    <Badge color={p.student.status === 'aktif' ? '#047857' : '#b45309'}>{p.student.status.toUpperCase()}</Badge>
                    <Badge>{p.student.className}</Badge>
                    <Badge>{gradeLabel(school.level, p.student.grade)}</Badge>
                    {p.student.gender && <Badge>{p.student.gender === 'L' ? 'LELAKI' : 'PEREMPUAN'}</Badge>}
                    {p.records.find((r) => r.component === 'RS')?.unit && <Badge color={COMPONENT_META.RS.color}>{p.records.find((r) => r.component === 'RS')!.unit!.name}</Badge>}
                  </div>
                  {isStaff && <small className="muted">No. KP: {p.student.icNo ?? 'tiada'}</small>}
                </div>
                <div className="row">
                  <LinkButton href={`#/kad-keahlian/cetak?murid=${p.student.id}`} icon="printer">Kad keahlian</LinkButton>
                  <LinkButton href={`#/pajsk/cetak?murid=${p.student.id}`} icon="printer">Slip PAJSK</LinkButton>
                  <LinkButton href={`#/profil-murid/${p.student.id}/cetak`} variant="primary" icon="printer">Eksport PDF</LinkButton>
                </div>
              </div>
            </Card>

            <div className="grid g4">
              <div className="card stat hero"><div className="ico"><Icon name="check" /></div><div><small>Kehadiran</small><strong>{formatPct(p.overall.pct)}</strong><span className="sub">{p.overall.present}/{p.overall.total} sesi</span></div></div>
              <div className="card stat"><div className="ico"><Icon name="shield" /></div><div><small>Jawatan</small><strong>{p.positions.length}</strong><span className="sub">dalam unit kokurikulum</span></div></div>
              <div className="card stat"><div className="ico"><Icon name="trophy" /></div><div><small>Program</small><strong>{p.programs.length}</strong><span className="sub">penyertaan</span></div></div>
              <div className="card stat"><div className="ico"><Icon name="award" /></div><div><small>Pencapaian</small><strong>{p.programs.filter((x) => x.achievement && x.achievement.placement !== 'penyertaan').length}</strong><span className="sub">johan hingga kelima</span></div></div>
            </div>

            <div className="grid g4">
              {p.records.map((r) => (
                <div key={r.component} className="card comp-card" style={{ ['--c' as string]: COMPONENT_META[r.component].color }}>
                  <div className="spread"><small>{COMPONENT_META[r.component].label}</small></div>
                  <strong style={{ fontSize: 15 }}>{r.unit?.name ?? 'Belum berdaftar'}</strong>
                  {r.membership && <Badge>{r.membership.position}</Badge>}
                  <div style={{ marginTop: 8 }}><Progress value={r.attendance.pct} color={COMPONENT_META[r.component].color} /></div>
                  <div className="foot"><span>{r.attendance.present}/{r.attendance.total} sesi</span><span>{formatPct(r.attendance.pct, 0)}</span></div>
                </div>
              ))}
            </div>

            <div className="grid g2" style={{ alignItems: 'start' }}>
              <Card title="Kehadiran terperinci" icon="calendar" pad={false}>
                <div style={{ padding: '0 12px' }}>
                  <Tabs value={tab} onChange={setTab} tabs={COMPONENTS.map((c) => ({ value: c, label: COMPONENT_META[c].label, count: p.detail?.filter((x) => x.component === c).length }))} />
                </div>
                {!p.detail ? (p.error ? <Empty icon="alert" title="Gagal memuatkan">{p.error}</Empty> : <Spinner />) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>Kali</th><th>Tarikh</th><th>Aktiviti</th><th>Status</th></tr></thead>
                      <tbody>
                        {p.detail.filter((x) => x.component === tab).map((x) => (
                          <tr key={x.meetingId}>
                            <td>K{x.meetingNo}</td><td className="mono">{formatDateShort(x.date)}</td><td>{x.objective}</td>
                            <td><span className={`badge ${x.present ? 'ok' : 'err'}`}>{x.present ? 'Hadir' : 'Tidak hadir'}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!p.detail.some((x) => x.component === tab) && <Empty title="Tiada laporan direkodkan" />}
                  </div>
                )}
              </Card>
              <Card title="Penglibatan & pencapaian" icon="trophy">
                {p.programs.length ? (
                  <ul className="list">
                    {p.programs.map(({ program, achievement }) => (
                      <li key={program.id}>
                        <div><span className="title">{program.name}</span><small>{PROGRAM_LEVEL_LABEL[program.level]} · {formatDateShort(program.startDate)}</small></div>
                        {achievement ? <Badge color="#b45309">{PLACEMENT_LABEL[achievement.placement]}</Badge> : <Badge>Peserta</Badge>}
                      </li>
                    ))}
                  </ul>
                ) : <Empty icon="trophy" title="Tiada penyertaan program">Rekod muncul selepas murid dimasukkan dalam OPR.</Empty>}
              </Card>
            </div>
          </>
        )}
    </div>
  );
}
