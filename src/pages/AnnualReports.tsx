import { useMemo, useState } from 'react';
import { useSchool } from '../state';
import { COMPONENT_META, COMPONENTS, STATUS_LABEL } from '../domain/constants';
import { annualReadiness, buildAnnualReport, type CheckLevel } from '../domain/annual';
import { formatPct } from '../domain/format';
import { useUnitReviews } from '../lib/useUnitReviews';
import { Badge, Card, Empty, LinkButton, PageHeader, Progress, Segmented, Spinner } from '../ui/kit';
import { Icon } from '../ui/Icon';

type View = 'semua' | 'saya' | 'tindakan';

export const LEVEL_META: Record<CheckLevel, { color: string; icon: 'check' | 'alert' | 'x' }> = {
  ok: { color: '#059669', icon: 'check' },
  warn: { color: '#d97706', icon: 'alert' },
  todo: { color: '#94a3b8', icon: 'x' },
};

/** Year-end control room: which units are ready to print and file, and what is missing. */
export function AnnualReports() {
  const { data, year, school, myUnitIds, isStaff } = useSchool();
  const d = data!;
  const { reviews, error } = useUnitReviews();
  const [view, setView] = useState<View>(isStaff ? 'semua' : 'saya');

  const rows = useMemo(() => d.units.filter((u) => u.active).map((unit) => {
    const report = buildAnnualReport(unit, year, d, school.lowAttendanceThreshold);
    const advisors = d.advisors.filter((a) => a.unitId === unit.id).length;
    const review = reviews?.get(unit.id);
    return { unit, report, review, readiness: annualReadiness(report, advisors, review) };
  }).sort((a, b) => COMPONENTS.indexOf(a.unit.component) - COMPONENTS.indexOf(b.unit.component) || a.unit.name.localeCompare(b.unit.name)),
  [d, year, school.lowAttendanceThreshold, reviews]);

  if (error) return <Empty icon="alert" title="Gagal memuatkan laporan tahunan">{error}</Empty>;
  if (!reviews) return <Spinner />;

  const shown = rows.filter((r) => view === 'semua' || (view === 'saya' ? myUnitIds.has(r.unit.id) : !r.readiness.complete));
  const complete = rows.filter((r) => r.readiness.complete).length;
  const waiting = rows.filter((r) => r.review?.status === 'dihantar').length;
  const noReview = rows.filter((r) => !r.review || r.review.status === 'draf').length;

  return (
    <div className="stack">
      <PageHeader title={`Laporan Tahunan ${year}`} subtitle="Semak kelengkapan setiap unit, kemudian cetak dan failkan"
        actions={<LinkButton href="#/laporan-tahunan/cetak?unit=semua" variant="primary" icon="printer">Cetak semua unit</LinkButton>} />

      <div className="grid g3">
        <div className="stat card"><div><small>Lengkap & disahkan</small><strong>{complete}/{rows.length}</strong><span className="sub">unit sedia difailkan</span></div></div>
        <div className="stat card"><div><small>Menunggu pengesahan PK</small><strong>{waiting}</strong><span className="sub">ulasan telah dihantar</span></div></div>
        <div className="stat card"><div><small>Ulasan belum dihantar</small><strong>{noReview}</strong><span className="sub">guru penasihat perlu isi</span></div></div>
      </div>

      <Card title="Kelengkapan mengikut unit" icon="list" pad={false}
        actions={<Segmented<View> label="Tapis unit" value={view} onChange={setView} options={[
          { value: 'semua', label: 'Semua' }, { value: 'saya', label: 'Unit saya' }, { value: 'tindakan', label: 'Perlu tindakan' },
        ]} />}>
        {shown.length ? (
          <div className="table-wrap">
            <table className="table annual-table">
              <thead><tr><th>Unit</th><th>Kelengkapan</th><th>Ahli</th><th>Perjumpaan</th><th>Kehadiran</th><th>Ulasan</th><th /></tr></thead>
              <tbody>
                {shown.map(({ unit, report, review, readiness }) => {
                  const meta = COMPONENT_META[unit.component];
                  return (
                    <tr key={unit.id}>
                      <td><Badge color={meta.color} soft={meta.soft}>{meta.short}</Badge> <a href={`#/unit?id=${unit.id}&tab=tahunan`} style={{ color: 'inherit', fontWeight: 600 }}>{unit.name}</a></td>
                      <td style={{ minWidth: 170 }}>
                        <div className="checks" aria-label={`${readiness.done} daripada ${readiness.total} lengkap`}>
                          {readiness.items.map((i) => (
                            <span key={i.key} title={`${i.label}: ${i.note}`} style={{ color: LEVEL_META[i.level].color }}><Icon name={LEVEL_META[i.level].icon} size={15} /></span>
                          ))}
                          <small className="muted">{readiness.done}/{readiness.total}</small>
                        </div>
                      </td>
                      <td>{report.members.length}</td>
                      <td>{report.meetings.length}{report.draftMeetings > 0 && <small className="warn-text"> ({report.draftMeetings} draf)</small>}</td>
                      <td style={{ minWidth: 120 }}><div className="row" style={{ flexWrap: 'nowrap' }}><Progress value={report.attendance.pct} /><span className="mono">{formatPct(report.attendance.pct, 0)}</span></div></td>
                      <td>{review ? <Badge color={review.status === 'disahkan' ? '#059669' : review.status === 'dihantar' ? '#2563eb' : '#64748b'}>{STATUS_LABEL[review.status]}</Badge> : <span className="muted">Belum diisi</span>}</td>
                      <td className="nowrap">
                        <a className="icon-btn" href={`#/unit?id=${unit.id}&tab=tahunan`} aria-label={`Ulasan ${unit.name}`}><Icon name="edit" /></a>
                        <a className="icon-btn" href={`#/laporan-tahunan/cetak?unit=${unit.id}`} aria-label={`Cetak laporan tahunan ${unit.name}`}><Icon name="printer" /></a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="check" title={view === 'tindakan' ? 'Semua unit lengkap' : 'Tiada unit'}>{view === 'saya' ? 'Anda belum dilantik sebagai guru penasihat mana-mana unit tahun ini.' : ''}</Empty>}
      </Card>
      <p className="hint">Kelengkapan: laporan perjumpaan dihantar · guru penasihat · ahli jawatankuasa · ulasan guru penasihat · pengesahan PK. Data lain (keahlian, kehadiran, program, pencapaian) dijana automatik daripada rekod sedia ada.</p>
    </div>
  );
}
