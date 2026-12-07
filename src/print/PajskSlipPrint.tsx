import { useSchool } from '../state';
import { COMPONENT_META, PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL, gradeLabel } from '../domain/constants';
import { formatDateShort } from '../domain/format';
import {
  PAJSK_COMPONENTS, PAJSK_ELEMENTS, PAJSK_ELEMENT_LABEL, PAJSK_EXTRA_LABEL, componentMax, type PajskResult, type PajskRubric,
} from '../domain/pajsk';
import type { Student } from '../domain/types';
import { usePajsk } from '../lib/usePajsk';
import { Empty, Spinner } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const PER_SHEET = 2; // half-A4 slips: a class of 40 prints on 20 sheets

/** Slip Markah PAJSK — one student, or a whole class (kelas=…) / school (kelas empty). */
export function PajskSlipPrint({ query }: { query: URLSearchParams }) {
  const { year, studentById, unitById } = useSchool();
  const pajsk = usePajsk();
  if (pajsk.error) return <Empty icon="alert" title="Slip PAJSK tidak dapat dibuka">{pajsk.error}</Empty>;
  if (!pajsk.results || !pajsk.rubric) return <Spinner />;

  const murid = query.get('murid');
  const kelas = query.get('kelas') ?? '';
  const rows = [...pajsk.results.values()]
    .map((r) => ({ r, s: studentById.get(r.studentId)! }))
    .filter(({ s }) => s && (murid ? s.id === murid : !kelas || s.className === kelas))
    .sort((a, b) => a.s.className.localeCompare(b.s.className, 'ms', { numeric: true }) || a.s.name.localeCompare(b.s.name));
  if (!rows.length) return <Empty icon="file" title="Tiada slip untuk dicetak">Tiada murid aktif yang sepadan.</Empty>;

  const sheets: typeof rows[] = [];
  for (let i = 0; i < rows.length; i += PER_SHEET) sheets.push(rows.slice(i, i + PER_SHEET));
  // Clean slips need a confirmed rubric and Pro features (the database enforces the confirmation itself).
  const draft = !pajsk.official;
  const title = murid ? `Slip PAJSK ${rows[0]!.s.name} ${year}` : `Slip PAJSK ${kelas || 'Semua kelas'} ${year}`;

  return (
    <PrintShell title={title} back={murid ? `#/profil-murid?id=${murid}` : '#/pajsk'}>
      {sheets.map((group, i) => (
        <div key={i} className="sheet pajsk-sheet">
          {group.map(({ r, s }) => (
            <Slip key={r.studentId} r={r} s={s} draft={draft} rubric={pajsk.rubric!.rubric} unitName={(id) => (id ? unitById.get(id)?.name ?? '' : '')} />
          ))}
        </div>
      ))}
    </PrintShell>
  );
}

function Slip({ r, s, draft, rubric, unitName }: {
  r: PajskResult; s: Student; draft: boolean; rubric: PajskRubric; unitName: (id?: string) => string;
}) {
  const { school, year } = useSchool();
  const pajsk = { max: rubric.max, total: componentMax(rubric) };
  return (
    <section className="pajsk-slip">
      {draft && <div className="watermark" aria-hidden>DRAF</div>}
      <DocHeader />
      <div className="doc-title">SLIP MARKAH PAJSK (KOKURIKULUM) {year}</div>
      <table className="doc-table compact slip-id">
        <tbody>
          <tr><td>Nama</td><td><b>{s.name}</b></td><td>Kelas</td><td>{s.className} ({gradeLabel(school.level, s.grade)})</td></tr>
        </tbody>
      </table>
      <table className="doc-table compact slip-marks">
        <thead>
          <tr>
            <th>Komponen / Unit</th>
            {PAJSK_ELEMENTS.map((e) => <th key={e} className="num">{PAJSK_ELEMENT_LABEL[e].replace('Khidmat sumbangan', 'Sumbangan')}<br /><small>/{pajsk.max[e]}</small></th>)}
            <th className="num">Jumlah<br /><small>/{pajsk.total}</small></th>
          </tr>
        </thead>
        <tbody>
          {PAJSK_COMPONENTS.map((c) => {
            const x = r.components[c];
            return (
              <tr key={c} className={r.counted.includes(c) ? 'counted' : ''}>
                <td><b>{COMPONENT_META[c].label}</b><br /><small>{x ? `${unitName(x.evidence.unitId) || 'Tiada unit'}${x.evidence.position ? ` · ${x.evidence.position.toUpperCase()}` : ''}` : 'Tiada penglibatan'}</small></td>
                {PAJSK_ELEMENTS.map((e) => <td key={e} className="num">{x ? fmt(x.marks[e]) : '–'}</td>)}
                <td className="num"><b>{x ? fmt(x.total) : 0}</b>{r.counted.includes(c) && <sup>*</sup>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="slip-result">
        <div>
          <small>Purata {r.counted.length ? r.counted.join(' + ') : '–'}<sup>*</sup> {r.average.toFixed(2)}/{pajsk.total} =</small>
          <b>{r.converted.toFixed(2)}</b><small>/100</small>
        </div>
        <div title={r.extraElement ? PAJSK_EXTRA_LABEL[r.extraElement] : undefined}><small>Ekstra</small><b>+{fmt(r.extra)}</b></div>
        <div><small>Markah PAJSK</small><b>{r.final.toFixed(2)}</b><small>/100</small></div>
        <div className="grade"><small>Gred</small><b>{r.grade}</b></div>
      </div>
      <Evidence r={r} />
      <div className="slip-remarks"><small>Ulasan guru kelas</small><span /><span /></div>
      <div className="slip-sign">
        <div><span className="line" />Guru Kelas</div>
        <div><span className="line" />{school.cocoHeadName ? <>{school.cocoHeadName}<br /><small>PK Kokurikulum</small></> : 'PK Kokurikulum'}</div>
      </div>
      <DocFooter refId={`${r.studentId}${year}`} />
    </section>
  );
}

/** One line of evidence per component so parents can see where marks came from. */
function Evidence({ r }: { r: PajskResult }) {
  const lines = PAJSK_COMPONENTS.flatMap((c) => {
    const x = r.components[c];
    if (!x) return [];
    const parts = [`hadir ${x.evidence.present}/${x.evidence.meetings}`];
    const inv = x.evidence.involvement;
    if (inv && x.marks.peringkat > 0) parts.push(`penglibatan ${'I'.repeat(inv.type)} ${PROGRAM_LEVEL_LABEL[inv.level].toLowerCase()}`);
    if (x.evidence.achievement) {
      parts.push(`${PLACEMENT_LABEL[x.evidence.achievement.placement].toLowerCase()} ${PROGRAM_LEVEL_LABEL[x.evidence.achievement.level].toLowerCase()} (${x.evidence.achievement.programName})`);
    }
    return [`${c}: ${parts.join(', ')}`];
  });
  if (r.extraElement) lines.push(`Ekstra: ${PAJSK_EXTRA_LABEL[r.extraElement].replace(/ \(.*\)$/, '').toLowerCase()}`);
  return lines.length ? (
    <p className="slip-evidence">
      {lines.join(' · ')} · Dijana {formatDateShort(new Date().toISOString().slice(0, 10))} · Rumusan sekolah; rekod rasmi dalam sistem PAJSK KPM.
    </p>
  ) : null;
}
