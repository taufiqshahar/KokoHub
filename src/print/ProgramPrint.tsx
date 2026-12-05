import { useSchool } from '../state';
import { COMPONENT_META, PLACEMENT_LABEL, PLACEMENTS, PROGRAM_LEVEL_LABEL, PROGRAM_TYPE_LABEL } from '../domain/constants';
import { formatDateRange, formatTimeRange } from '../domain/format';
import { Empty, Photo } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';

export function ProgramPrint({ id }: { id: string }) {
  const { data, studentById, teacherById, unitById, school } = useSchool();
  const p = data!.programs.find((x) => x.id === id);
  if (!p) return <Empty icon="alert" title="OPR tidak dijumpai" />;

  const unit = p.unitId ? unitById.get(p.unitId) : undefined;
  const color = p.component ? COMPONENT_META[p.component].color : '#0f766e';
  const classes = new Set(p.participantIds.map((s) => studentById.get(s)?.className).filter(Boolean));
  const best = [...p.achievements].sort((a, b) => PLACEMENTS.indexOf(a.placement) - PLACEMENTS.indexOf(b.placement))[0];
  const teachers = p.teacherIds.map((t) => teacherById.get(t)?.name).filter(Boolean);
  const names = (ids: string[]) => ids.map((s) => studentById.get(s)?.name ?? '—').join(', ');
  const appendix = p.photos.slice(2);
  const participants = p.participantIds.map((s) => studentById.get(s)).filter(Boolean)
    .sort((a, b) => a!.className.localeCompare(b!.className, 'ms', { numeric: true }) || a!.name.localeCompare(b!.name));

  return (
    <PrintShell title={`OPR ${p.name}`} back="#/opr">
      <article className="sheet" style={{ ['--doc' as string]: color }}>
        <DocHeader />
        <div className="doc-title">{p.name}</div>
        <div className="doc-meta" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <table><tbody>
            <tr><td>JENIS</td><td>: {PROGRAM_TYPE_LABEL[p.type].toUpperCase()} · PERINGKAT {PROGRAM_LEVEL_LABEL[p.level].toUpperCase()}</td></tr>
            <tr><td>TARIKH</td><td>: {formatDateRange(p.startDate, p.endDate)}</td></tr>
            {p.startTime && <tr><td>MASA</td><td>: {formatTimeRange(p.startTime, p.endTime)}</td></tr>}
          </tbody></table>
          <table><tbody>
            <tr><td>TEMPAT</td><td>: {p.venue}</td></tr>
            {p.organizer && <tr><td>PENGANJUR</td><td>: {p.organizer}</td></tr>}
            {unit && <tr><td>UNIT</td><td>: {unit.name} ({COMPONENT_META[unit.component].label.toUpperCase()})</td></tr>}
            {p.pajskTier && <tr><td>PAJSK</td><td>: PELIBATAN {p.pajskTier}</td></tr>}
          </tbody></table>
        </div>
        <div className="doc-kpis">
          <div><strong>{p.participantIds.length}</strong><small>Murid terlibat</small></div>
          <div><strong>{classes.size}</strong><small>Kelas terlibat</small></div>
          <div><strong>{p.achievements.length}</strong><small>Pencapaian</small></div>
          <div><strong style={{ fontSize: '12pt', lineHeight: '20pt' }}>{best ? PLACEMENT_LABEL[best.placement].toUpperCase() : '—'}</strong><small>Pencapaian terbaik</small></div>
        </div>
        {p.photos.length > 0 && (
          <div className="doc-photos">
            {p.photos.slice(0, 2).map((ph, i) => <figure key={ph}><Photo path={ph} alt={`Gambar ${i + 1}`} /></figure>)}
          </div>
        )}
        {p.achievements.length > 0 && (
          <section className="doc-sec">
            <h4>Ringkasan pencapaian</h4>
            <table className="doc-table">
              <thead><tr><th>Pencapaian</th><th>Jenis</th><th>Kategori / acara</th><th>Murid</th></tr></thead>
              <tbody>
                {p.achievements.map((a, i) => (
                  <tr key={i}>
                    <td><b>{PLACEMENT_LABEL[a.placement].toUpperCase()}</b></td>
                    <td>{a.kind === 'individu' ? 'INDIVIDU' : 'BERKUMPULAN'}</td>
                    <td>{[a.category, a.event].filter(Boolean).join(' · ')}</td>
                    <td>{names(a.studentIds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {p.summary && (<section className="doc-sec"><h4>Ulasan / rumusan</h4><p>{p.summary}</p></section>)}
        <div className="doc-sign">
          <div>Disediakan oleh:<div className="line"><b>{p.preparedByName}</b>{p.preparedByTitle}</div></div>
          <div>Guru terlibat:<div className="line" style={{ borderTop: 0 }}>{teachers.join(', ') || '—'}</div></div>
        </div>
        <DocFooter refId={p.id} />
      </article>

      {appendix.length > 0 && (
        <article className="sheet" style={{ ['--doc' as string]: color }}>
          <DocHeader />
          <div className="doc-title">LAMPIRAN GAMBAR · {p.name}</div>
          <div className="doc-photos">{appendix.map((ph, i) => <figure key={ph}><Photo path={ph} alt={`Lampiran ${i + 3}`} /><figcaption>Gambar {i + 3}</figcaption></figure>)}</div>
          <DocFooter refId={p.id} />
        </article>
      )}

      {participants.length > 0 && (
        <article className="sheet" style={{ ['--doc' as string]: color }}>
          <DocHeader />
          <div className="doc-title">SENARAI MURID TERLIBAT · {p.name}</div>
          <table className="doc-table">
            <thead><tr><th style={{ width: 34 }}>Bil</th><th>Nama</th><th style={{ width: 120 }}>Kelas</th><th style={{ width: 130 }}>Pencapaian</th></tr></thead>
            <tbody>
              {participants.map((s, i) => {
                const a = p.achievements.find((x) => x.studentIds.includes(s!.id));
                return <tr key={s!.id}><td>{i + 1}</td><td>{s!.name}</td><td>{s!.className}</td><td>{a ? PLACEMENT_LABEL[a.placement] : 'Peserta'}</td></tr>;
              })}
            </tbody>
          </table>
          <p className="doc-foot" style={{ textAlign: 'left' }}>{school.name} · Laporan satu muka surat (OPR) kokurikulum {p.year}</p>
        </article>
      )}
    </PrintShell>
  );
}
