import type { CSSProperties, ReactNode } from 'react';
import { useSchool } from '../state';
import { COMPONENTS, COMPONENT_META, PROGRAM_LEVEL_LABEL, gradeLabel } from '../domain/constants';
import { buildAnnualReport, paginate, type AnnualReport, type UnitReview } from '../domain/annual';
import { formatDateRange, formatDateShort, formatPct } from '../domain/format';
import type { Teacher } from '../domain/types';
import { useUnitReviews } from '../lib/useUnitReviews';
import { Empty, Spinner } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';

const ROWS = 30;           // table rows that fit an A4 sheet below the header
const OFFICERS_ON_SUMMARY = 12;
const LOW_NAMES = 12;

/** Laporan Tahunan Unit — one unit, or every unit with activity ("semua") in one PDF. */
export function AnnualReportPrint({ unit }: { unit: string }) {
  const { data, year, school, teacherById } = useSchool();
  const { reviews, error } = useUnitReviews();
  const d = data!;
  if (error) return <Empty icon="alert" title="Laporan tahunan tidak dapat dibuka">{error}</Empty>;
  if (!reviews) return <Spinner />;

  const all = unit === 'semua';
  const reports = d.units
    .filter((u) => (all ? u.active : u.id === unit))
    .sort((a, b) => COMPONENTS.indexOf(a.component) - COMPONENTS.indexOf(b.component) || a.name.localeCompare(b.name))
    .map((u) => buildAnnualReport(u, year, d, school.lowAttendanceThreshold))
    .filter((r) => !all || r.members.length > 0 || r.meetings.length > 0);

  if (!reports.length) return <Empty icon="file" title="Tiada unit untuk dicetak">Tiada unit dengan ahli atau laporan bagi tahun {year}.</Empty>;
  const title = all ? `Laporan Tahunan Kokurikulum ${year}` : `Laporan Tahunan ${reports[0]!.unit.name} ${year}`;
  const back = all ? '#/laporan-tahunan' : `#/unit?id=${reports[0]!.unit.id}&tab=tahunan`;

  return (
    <PrintShell title={title} back={back}>
      {reports.map((r) => (
        <UnitReport key={r.unit.id} r={r} review={reviews.get(r.unit.id)}
          advisors={d.advisors.filter((a) => a.unitId === r.unit.id).map((a) => teacherById.get(a.teacherId)).filter((t): t is Teacher => !!t)} />
      ))}
    </PrintShell>
  );
}

function UnitReport({ r, review, advisors }: { r: AnnualReport; review?: UnitReview; advisors: Teacher[] }) {
  const { school } = useSchool();
  const meta = COMPONENT_META[r.unit.component];
  const style = { ['--doc' as string]: meta.color } as CSSProperties;
  const heading = `LAPORAN TAHUNAN ${r.unit.name} ${r.year}`;
  const verified = review?.status === 'disahkan';
  const male = r.gender.L;
  const female = r.gender.P;
  const pctOf = (n: number) => formatPct(r.members.length ? (n / r.members.length) * 100 : null, 0);

  // Meetings and programmes share sheets when they fit; otherwise each paginates.
  const meetingPages = paginate(r.meetings, ROWS);
  const progFitsLast = r.programs.length + 4 + (meetingPages.at(-1)?.length ?? 0) <= ROWS;
  const programPages = progFitsLast ? [] : paginate(r.programs, ROWS);
  const memberPages = paginate(r.members, ROWS + 4);

  const sheet = { heading, verified, refId: review?.id ?? r.unit.id, style };

  const meetingTable = (rows: AnnualReport['meetings']) => (
    <table className="doc-table">
      <thead><tr><th style={{ width: 34 }}>Kali</th><th style={{ width: 84 }}>Tarikh</th><th>Objektif / aktiviti</th><th style={{ width: 70 }}>Hadir</th><th style={{ width: 52 }}>%</th></tr></thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.id}>
            <td>{m.meetingNo}</td><td className="nowrap">{formatDateShort(m.date)}</td>
            <td>{m.objective}{m.status === 'draf' && <b className="warn-text"> (DRAF)</b>}</td>
            <td className="num">{m.present}/{m.total}</td><td className="num">{formatPct(m.total ? (m.present / m.total) * 100 : null, 0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const programTable = (rows: AnnualReport['programs'], offset = 0) => (
    <table className="doc-table">
      <thead><tr><th style={{ width: 30 }}>Bil</th><th>Program / kejohanan</th><th style={{ width: 84 }}>Peringkat</th><th style={{ width: 120 }}>Tarikh</th><th>Pencapaian</th></tr></thead>
      <tbody>
        {rows.map((p, i) => (
          <tr key={p.program.id}>
            <td>{offset + i + 1}</td><td>{p.program.name}</td><td>{PROGRAM_LEVEL_LABEL[p.program.level].toUpperCase()}</td>
            <td>{formatDateRange(p.program.startDate, p.program.endDate)}</td>
            <td>{p.results.length ? p.results.join('; ') : 'PENYERTAAN'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <>
      {/* 1 — summary */}
      <AnnualSheet {...sheet} part="Bahagian A · Maklumat & keahlian">
        <div className="doc-meta">
          <table><tbody>
            <tr><td>KOMPONEN</td><td>: {meta.label.toUpperCase()}</td></tr>
            <tr><td>UNIT</td><td>: <b>{r.unit.name}</b></td></tr>
            <tr><td>GURU PENASIHAT</td><td>: {advisors.length ? advisors.map((t) => t.name).join(', ') : '—'}</td></tr>
            <tr><td>TEMPOH AKTIVITI</td><td>: {r.firstDate ? formatDateRange(r.firstDate, r.lastDate !== r.firstDate ? r.lastDate : undefined) : 'Tiada perjumpaan direkod'}</td></tr>
          </tbody></table>
          <div className="doc-kpi"><small>PURATA KEHADIRAN</small><strong>{formatPct(r.attendance.pct)}</strong><small>{r.attendance.present}/{r.attendance.total} kehadiran</small></div>
        </div>
        <div className="doc-kpis">
          <div><strong>{r.members.length}</strong><small>Ahli</small><small>Lelaki {male} · Perempuan {female}</small></div>
          <div><strong>{r.meetings.length}</strong><small>Perjumpaan</small></div>
          <div><strong>{r.programs.length}</strong><small>Program / kejohanan</small></div>
          <div><strong>{r.achievementCount}</strong><small>Pencapaian</small>{r.bestLevel && <small>Tertinggi: peringkat {PROGRAM_LEVEL_LABEL[r.bestLevel].toLowerCase()}</small>}</div>
        </div>

        <section className="doc-sec">
          <h4>1. Keahlian mengikut {school.level === 'rendah' ? 'darjah' : 'tingkatan'}</h4>
          {r.byGrade.length ? (
            <table className="doc-table compact">
              <thead><tr><th>{school.level === 'rendah' ? 'Darjah' : 'Tingkatan'}</th><th className="num">Lelaki</th><th className="num">Perempuan</th><th className="num">Jumlah</th></tr></thead>
              <tbody>
                {r.byGrade.map((g) => <tr key={g.grade}><td>{gradeLabel(school.level, g.grade).toUpperCase()}</td><td className="num">{g.L}</td><td className="num">{g.P}</td><td className="num">{g.total}</td></tr>)}
                <tr className="total"><td>JUMLAH</td><td className="num">{male}</td><td className="num">{female}</td><td className="num">{r.members.length}</td></tr>
              </tbody>
            </table>
          ) : <p>Tiada ahli berdaftar.</p>}
        </section>

        <section className="doc-sec">
          <h4>2. Ahli jawatankuasa</h4>
          {r.officers.length ? (
            <table className="doc-table compact">
              <thead><tr><th style={{ width: 170 }}>Jawatan</th><th>Nama</th><th style={{ width: 110 }}>Kelas</th></tr></thead>
              <tbody>
                {r.officers.slice(0, OFFICERS_ON_SUMMARY).map((o) => <tr key={o.membership.id}><td>{o.membership.position.toUpperCase()}</td><td>{o.student.name}</td><td>{o.student.className}</td></tr>)}
                {r.officers.length > OFFICERS_ON_SUMMARY && <tr><td colSpan={3}><i>+ {r.officers.length - OFFICERS_ON_SUMMARY} lagi — lihat Lampiran</i></td></tr>}
              </tbody>
            </table>
          ) : <p>Jawatan belum ditetapkan.</p>}
        </section>

        <section className="doc-sec">
          <h4>3. Analisis kehadiran ahli</h4>
          <table className="doc-table compact">
            <thead><tr><th>Kategori kehadiran</th><th className="num">Bil. ahli</th><th className="num">Peratus</th></tr></thead>
            <tbody>
              <tr><td>Cemerlang (80% dan ke atas)</td><td className="num">{r.bands.high}</td><td className="num">{pctOf(r.bands.high)}</td></tr>
              <tr><td>Sederhana ({school.lowAttendanceThreshold}% – 79%)</td><td className="num">{r.bands.mid}</td><td className="num">{pctOf(r.bands.mid)}</td></tr>
              <tr><td>Rendah (bawah {school.lowAttendanceThreshold}%)</td><td className="num">{r.bands.low}</td><td className="num">{pctOf(r.bands.low)}</td></tr>
              {r.bands.none > 0 && <tr><td>Tiada rekod kehadiran</td><td className="num">{r.bands.none}</td><td className="num">{pctOf(r.bands.none)}</td></tr>}
            </tbody>
          </table>
          {r.lowMembers.length > 0 && (
            <p className="small-print">Ahli kehadiran rendah (untuk tindakan susulan): {r.lowMembers.slice(0, LOW_NAMES).map((m) => `${m.student.name} (${m.student.className}, ${formatPct(m.attendance.pct, 0)})`).join('; ')}{r.lowMembers.length > LOW_NAMES ? `; dan ${r.lowMembers.length - LOW_NAMES} lagi.` : '.'}</p>
          )}
        </section>
      </AnnualSheet>

      {/* 2 — activities */}
      {(meetingPages.length ? meetingPages : [[]]).map((page, i, arr) => (
        <AnnualSheet key={`m${i}`} {...sheet} part={`Bahagian B · Aktiviti${arr.length > 1 ? ` (${i + 1}/${arr.length})` : ''}`}>
          <section className="doc-sec">
            <h4>4. Rekod perjumpaan</h4>
            {page.length ? meetingTable(page) : <p>Tiada laporan perjumpaan bagi tahun {r.year}.</p>}
          </section>
          {i === arr.length - 1 && progFitsLast && (
            <section className="doc-sec">
              <h4>5. Program, kejohanan & pencapaian</h4>
              {r.programs.length ? programTable(r.programs) : <p>Tiada program direkodkan untuk unit ini.</p>}
            </section>
          )}
        </AnnualSheet>
      ))}
      {programPages.map((page, i) => (
        <AnnualSheet key={`p${i}`} {...sheet} part={`Bahagian B · Program${programPages.length > 1 ? ` (${i + 1}/${programPages.length})` : ''}`}>
          <section className="doc-sec">
            <h4>5. Program, kejohanan & pencapaian</h4>
            {programTable(page, i * ROWS)}
          </section>
        </AnnualSheet>
      ))}

      {/* 3 — advisor's review + sign-off */}
      <AnnualSheet {...sheet} part="Bahagian C · Ulasan & pengesahan">
        {([['6. Kekuatan & kejayaan unit', review?.strengths], ['7. Kekangan & masalah', review?.challenges], ['8. Cadangan penambahbaikan tahun hadapan', review?.plans]] as const).map(([h, text]) => (
          <section key={h} className="doc-sec">
            <h4>{h}</h4>
            {text ? <p className="prewrap">{text}</p> : <div className="write-lines" aria-hidden><span /><span /><span /></div>}
          </section>
        ))}
        <div className="doc-sign three">
          <div>Disediakan oleh:<div className="line"><b>{advisors[0]?.name ?? ' '}</b>Guru Penasihat</div></div>
          <div>Disemak oleh:<div className="line"><b>&nbsp;</b>Setiausaha Kokurikulum</div></div>
          <div>Disahkan oleh:<div className="line"><b>{school.cocoHeadName ?? '\u00a0'}</b>Penolong Kanan Kokurikulum{review?.verifiedAt && <small>Disahkan dalam sistem {formatDateShort(review.verifiedAt.slice(0, 10))}</small>}</div></div>
        </div>
      </AnnualSheet>

      {/* Appendix — full member list */}
      {memberPages.map((page, i) => (
        <AnnualSheet key={`a${i}`} {...sheet} part={`Lampiran · Senarai ahli${memberPages.length > 1 ? ` (${i + 1}/${memberPages.length})` : ''}`}>
          <table className="doc-table">
            <thead><tr><th style={{ width: 34 }}>Bil</th><th>Nama</th><th style={{ width: 100 }}>Kelas</th><th style={{ width: 150 }}>Jawatan</th><th style={{ width: 80 }}>Kehadiran</th></tr></thead>
            <tbody>
              {page.map((m, j) => (
                <tr key={m.membership.id}>
                  <td>{i * (ROWS + 4) + j + 1}</td><td>{m.student.name}</td><td>{m.student.className}</td>
                  <td>{m.membership.positionRank < 99 ? m.membership.position.toUpperCase() : 'AHLI'}</td>
                  <td className="num">{m.attendance.total ? `${m.attendance.present}/${m.attendance.total}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </AnnualSheet>
      ))}
    </>
  );
}

function AnnualSheet({ heading, part, verified, refId, style, children }:
  { heading: string; part: string; verified: boolean; refId: string; style: CSSProperties; children: ReactNode }) {
  return (
    <article className="sheet annual" style={style}>
      <DocHeader />
      <div className="doc-title">{heading}<small>{part}</small></div>
      {!verified && <div className="draft-band">DRAF — belum disahkan oleh PK Kokurikulum</div>}
      {children}
      <DocFooter refId={refId} />
    </article>
  );
}
