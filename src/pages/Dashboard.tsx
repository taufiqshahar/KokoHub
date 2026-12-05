import { useMemo, useState } from 'react';
import { useSchool } from '../state';
import { COMPONENT_META, COMPONENTS } from '../domain/constants';
import { formatDateShort, formatMonthKey, formatPct } from '../domain/format';
import {
  componentStats, groupRates, lowAttendance, monthlyTrend, nextMeetingNo, overallAttendance, rankGroups,
  studentRates, unitStats,
} from '../domain/stats';
import type { Component } from '../domain/types';
import { Badge, Button, Card, Empty, Input, LinkButton, PageHeader, Progress, Segmented, Tabs } from '../ui/kit';
import { ColumnChart, ComboChart, HBarList } from '../ui/charts';
import { Icon } from '../ui/Icon';

type CFilter = 'ALL' | Component;
const C_OPTS: Array<{ value: CFilter; label: string }> = [
  { value: 'ALL', label: 'Semua' }, ...COMPONENTS.map((c) => ({ value: c as CFilter, label: c })),
];

export function Dashboard() {
  const { data, school, year, reload, unitById, myUnitIds, isStaff, loading } = useSchool();
  const d = data!;
  const [unitFilter, setUnitFilter] = useState<CFilter>('ALL');
  const [matrixFilter, setMatrixFilter] = useState<CFilter>('ALL');
  const [classMode, setClassMode] = useState<'kelas' | 'tingkatan'>('kelas');
  const [board, setBoard] = useState<'kelas' | 'unit'>('kelas');
  const [q, setQ] = useState('');

  const m = useMemo(() => {
    const us = unitStats(d.units.filter((u) => u.active), d.memberships, d.meetings);
    const rates = studentRates(d.students, d.attendance);
    return {
      overall: overallAttendance(d.meetings),
      us,
      comps: componentStats(us),
      trend: monthlyTrend(d.meetings),
      rates,
      low: lowAttendance(rates, school.lowAttendanceThreshold),
      byClass: groupRates(rates, (s) => s.className),
      byGrade: groupRates(rates, (s) => `${school.level === 'rendah' ? 'Darjah' : 'Ting.'} ${s.grade}`),
      pending: d.meetings.filter((x) => x.status === 'dihantar').length,
      activeStudents: d.students.filter((s) => s.status === 'aktif').length,
    };
  }, [d, school]);

  const reported = m.us.filter((s) => s.reports > 0 && s.unit.component !== 'RS');
  const reportable = m.us.filter((s) => s.unit.component !== 'RS');
  const notReported = m.us.filter((s) => s.reports === 0).sort((a, b) => b.members - a.members);
  const unitBars = m.us
    .filter((s) => s.reports > 0 && (unitFilter === 'ALL' || s.unit.component === unitFilter))
    .sort((a, b) => (b.attendance.pct ?? 0) - (a.attendance.pct ?? 0))
    .map((s) => ({ label: s.unit.name, value: s.attendance.pct, color: COMPONENT_META[s.unit.component].color, sub: `${s.reports} laporan · ${s.members} ahli` }));
  const matrixUnits = m.us.filter((s) => matrixFilter === 'ALL' || s.unit.component === matrixFilter);
  const maxNo = Math.max(1, ...m.us.map((s) => Math.max(0, ...s.meetingNos)));
  const lowFiltered = m.low.filter((r) => !q || `${r.student.name} ${r.student.className}`.toUpperCase().includes(q.toUpperCase()));
  const myUnits = m.us.filter((s) => myUnitIds.has(s.unit.id));
  const leaderboard = board === 'kelas'
    ? rankGroups(m.byClass).map((g) => ({ key: g.key, pct: g.attendance.pct }))
    : m.us.filter((s) => s.attendance.pct !== null).sort((a, b) => (b.attendance.pct ?? 0) - (a.attendance.pct ?? 0))
      .map((s) => ({ key: s.unit.name, pct: s.attendance.pct }));

  return (
    <div className="stack">
      <PageHeader
        title="Dashboard"
        subtitle={`Prestasi & pematuhan pelaporan kokurikulum ${year}`}
        actions={<Button variant="secondary" icon="refresh" loading={loading} onClick={() => void reload()}>Muat semula</Button>}
      />

      {myUnits.length > 0 && (
        <Card title="Unit saya" icon="unit">
          <div className="grid g3">
            {myUnits.map((s) => {
              const next = nextMeetingNo(d.meetings, s.unit.id, year);
              return (
                <div key={s.unit.id} className="spread" style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 12 }}>
                  <div>
                    <strong>{s.unit.name}</strong>
                    <small className="muted" style={{ display: 'block' }}>{s.reports} laporan · {formatPct(s.attendance.pct)} hadir</small>
                  </div>
                  <LinkButton href={`#/laporan/baru?unit=${s.unit.id}`} variant="primary" icon="edit">Kali ke-{next}</LinkButton>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid g4">
        <div className="card stat hero">
          <div className="ico"><Icon name="check" /></div>
          <div><small>Purata kehadiran</small><strong>{formatPct(m.overall.pct)}</strong><span className="sub">{m.overall.present} / {m.overall.total} kehadiran</span></div>
        </div>
        <div className="card stat">
          <div className="ico"><Icon name="file" /></div>
          <div><small>Laporan dihantar</small><strong>{d.meetings.length}</strong>
            <span className="sub">{isStaff && m.pending > 0 ? `${m.pending} menunggu pengesahan` : `Tahun ${year}`}</span></div>
        </div>
        <div className="card stat">
          <div className="ico"><Icon name="users" /></div>
          <div><small>Murid aktif</small><strong>{m.activeStudents}</strong><span className="sub">{d.teachers.filter((t) => t.active).length} guru</span></div>
        </div>
        <div className="card stat">
          <div className="ico"><Icon name="unit" /></div>
          <div><small>Unit melapor</small><strong>{reported.length}<span className="muted" style={{ fontSize: 15 }}> / {reportable.length}</span></strong>
            <span className="sub">{formatPct(reportable.length ? (reported.length / reportable.length) * 100 : null, 0)} liputan pelaporan</span></div>
        </div>
      </div>

      <div className="grid g4">
        {m.comps.map((c) => (
          <div key={c.component} className="card comp-card" style={{ ['--c' as string]: COMPONENT_META[c.component].color }}>
            <div className="spread"><small>{COMPONENT_META[c.component].label}</small><span className="dot-c" /></div>
            <strong>{formatPct(c.attendance.pct)}</strong>
            <Progress value={c.attendance.pct} color={COMPONENT_META[c.component].color} />
            <div className="foot"><span>{c.reports} laporan</span><span>{c.unitsReported}/{c.unitsTotal} unit</span></div>
          </div>
        ))}
      </div>

      <div className="grid g3">
        <Card title="Trend bulanan" icon="calendar" className="span2">
          {m.trend.length ? (
            <ComboChart barLabel="Bilangan laporan" lineLabel="Kehadiran (%)"
              points={m.trend.map((t) => ({ label: formatMonthKey(t.month), bar: t.reports, line: t.attendance.pct }))} />
          ) : <Empty title="Belum ada laporan">Trend akan muncul selepas laporan pertama dihantar.</Empty>}
        </Card>
        <Card title="Laporan terkini" icon="list" actions={<a href="#/laporan">Semua</a>}>
          {d.meetings.length ? (
            <ul className="list scroll">
              {d.meetings.slice(0, 8).map((x) => {
                const u = unitById.get(x.unitId);
                const pct = x.total ? (x.present / x.total) * 100 : null;
                return (
                  <li key={x.id}>
                    <div>
                      <span className="title">{u?.name ?? '—'}</span>
                      <small>Kali ke-{x.meetingNo} · {formatDateShort(x.date)}</small>
                    </div>
                    <div className="row">
                      <Badge color={pct !== null && pct < school.lowAttendanceThreshold ? '#b45309' : '#047857'}>{formatPct(pct)}</Badge>
                      <a className="icon-btn" href={`#/laporan/${x.id}/cetak`} title="Buka PDF" aria-label="Buka PDF"><Icon name="printer" size={16} /></a>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="Tiada laporan" />}
        </Card>
      </div>

      <div className="grid g2">
        <Card title="Prestasi kehadiran unit" icon="trophy"
          actions={<Segmented value={unitFilter} onChange={setUnitFilter} options={C_OPTS} label="Komponen" />}>
          <div className="scroll"><HBarList items={unitBars} empty="Tiada unit melapor bagi komponen ini." /></div>
        </Card>
        <Card title="Kehadiran mengikut kelas" icon="users"
          actions={<Segmented value={classMode} onChange={setClassMode} options={[{ value: 'kelas', label: 'Kelas' }, { value: 'tingkatan', label: school.level === 'rendah' ? 'Darjah' : 'Tingkatan' }]} />}>
          <ColumnChart threshold={school.lowAttendanceThreshold}
            items={(classMode === 'kelas' ? m.byClass : m.byGrade).map((g) => ({ label: g.key, value: g.attendance.pct }))} />
          <p className="hint" style={{ margin: '6px 0 0' }}>Garis merah = ambang perhatian {school.lowAttendanceThreshold}% (boleh diubah di Tetapan).</p>
        </Card>
      </div>

      <div className="grid g3">
        <Card title="Papan pencapaian" icon="award" actions={<Tabs value={board} onChange={setBoard} tabs={[{ value: 'kelas', label: 'Kelas' }, { value: 'unit', label: 'Unit' }]} />}>
          <ol className="list scroll" style={{ paddingLeft: 0 }}>
            {leaderboard.slice(0, 15).map((g, i) => (
              <li key={g.key}>
                <span className="row"><span className="badge" style={i < 3 ? { background: '#fef3c7', color: '#92400e' } : undefined}>{i + 1}</span>{g.key}</span>
                <strong className="mono">{formatPct(g.pct)}</strong>
              </li>
            ))}
            {!leaderboard.length && <Empty title="Belum ada data" />}
          </ol>
        </Card>
        <Card title={`Murid perlu perhatian (${m.low.length})`} icon="alert">
          <p className="hint" style={{ marginTop: 0 }}>Kehadiran keseluruhan bawah {school.lowAttendanceThreshold}%.</p>
          <Input placeholder="Cari nama / kelas" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari murid" />
          <ul className="list scroll" style={{ marginTop: 6 }}>
            {lowFiltered.slice(0, 50).map((r) => (
              <li key={r.student.id}>
                <a href={`#/profil-murid?id=${r.student.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                  <span className="title">{r.student.name}</span>
                  <small>{r.student.className} · {r.attendance.present}/{r.attendance.total} sesi</small>
                </a>
                <Badge color="#b91c1c">{formatPct(r.attendance.pct, 0)}</Badge>
              </li>
            ))}
            {!lowFiltered.length && <Empty icon="check" title="Tiada murid dalam senarai" />}
          </ul>
        </Card>
        <Card title={`Unit belum melapor (${notReported.length})`} icon="unit">
          <ul className="list scroll">
            {notReported.map((s) => (
              <li key={s.unit.id}>
                <span className="row"><span className="dot-c" style={{ ['--c' as string]: COMPONENT_META[s.unit.component].color }} />{s.unit.name}</span>
                <small>{s.members} ahli</small>
              </li>
            ))}
            {!notReported.length && <Empty icon="check" title="Semua unit telah melapor" />}
          </ul>
        </Card>
      </div>

      <Card title="Semakan penghantaran laporan" icon="check" pad={false}
        actions={<Segmented value={matrixFilter} onChange={setMatrixFilter} options={C_OPTS} label="Komponen" />}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Unit</th>
                {Array.from({ length: maxNo }, (_, i) => <th key={i} style={{ textAlign: 'center' }}>K{i + 1}</th>)}
                <th style={{ textAlign: 'right' }}>Jumlah</th>
              </tr>
            </thead>
            <tbody>
              {COMPONENTS.filter((c) => matrixFilter === 'ALL' || c === matrixFilter).map((c) => {
                const rows = matrixUnits.filter((s) => s.unit.component === c).sort((a, b) => a.unit.name.localeCompare(b.unit.name));
                if (!rows.length) return null;
                return [
                  <tr key={c} className="group" style={{ ['--c' as string]: COMPONENT_META[c].color }}><td colSpan={maxNo + 2}>{COMPONENT_META[c].label}</td></tr>,
                  ...rows.map((s) => (
                    <tr key={s.unit.id}>
                      <td><a href={`#/unit?id=${s.unit.id}`} style={{ color: 'inherit' }}>{s.unit.name}</a></td>
                      {Array.from({ length: maxNo }, (_, i) => (
                        <td key={i} style={{ textAlign: 'center' }}>
                          {s.meetingNos.has(i + 1) ? <span className="tick" title={`Kali ke-${i + 1} dihantar`}><Icon name="check" size={14} /></span> : <span className="tick no" title="Belum" />}
                        </td>
                      ))}
                      <td style={{ textAlign: 'right' }} className="mono"><strong>{s.reports}</strong></td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
