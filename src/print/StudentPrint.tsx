import { useSchool } from '../state';
import { COMPONENT_META, PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL, gradeLabel } from '../domain/constants';
import { formatDateShort, formatPct } from '../domain/format';
import { useStudentProfile } from '../lib/useStudentProfile';
import { Empty } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';

export function StudentPrint({ id }: { id: string }) {
  const { school, year } = useSchool();
  const p = useStudentProfile(id);
  if (!p) return <Empty icon="alert" title="Murid tidak dijumpai" />;
  const s = p.student;

  return (
    <PrintShell title={`Profil Kokurikulum ${s.name} ${year}`} back={`#/profil-murid?id=${s.id}`}>
      <article className="sheet">
        <DocHeader />
        <div className="doc-title">PROFIL KOKURIKULUM MURID {year}</div>
        <div className="doc-meta">
          <table><tbody>
            <tr><td>NAMA</td><td>: <b>{s.name}</b></td></tr>
            <tr><td>KELAS</td><td>: {s.className} ({gradeLabel(school.level, s.grade).toUpperCase()})</td></tr>
            <tr><td>JANTINA</td><td>: {s.gender === 'L' ? 'LELAKI' : s.gender === 'P' ? 'PEREMPUAN' : '—'}</td></tr>
            <tr><td>STATUS</td><td>: {s.status.toUpperCase()}</td></tr>
          </tbody></table>
          <div className="doc-kpi"><small>KEHADIRAN</small><strong>{formatPct(p.overall.pct)}</strong><small>{p.overall.present}/{p.overall.total} sesi</small></div>
        </div>

        <section className="doc-sec">
          <h4>Penglibatan unit kokurikulum</h4>
          <table className="doc-table">
            <thead><tr><th>Komponen</th><th>Unit</th><th>Jawatan</th><th>Hadir / sesi</th><th>Peratus</th></tr></thead>
            <tbody>
              {p.records.map((r) => (
                <tr key={r.component}>
                  <td>{COMPONENT_META[r.component].label.toUpperCase()}</td>
                  <td>{r.unit?.name ?? '—'}</td>
                  <td>{r.membership?.position.toUpperCase() ?? '—'}</td>
                  <td>{r.attendance.present} / {r.attendance.total}</td>
                  <td>{formatPct(r.attendance.pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-sec">
          <h4>Program, kejohanan & pencapaian</h4>
          {p.programs.length ? (
            <table className="doc-table">
              <thead><tr><th>Bil</th><th>Program</th><th>Peringkat</th><th>Tarikh</th><th>Pencapaian</th></tr></thead>
              <tbody>
                {p.programs.map(({ program, achievement }, i) => (
                  <tr key={program.id}>
                    <td>{i + 1}</td><td>{program.name}</td><td>{PROGRAM_LEVEL_LABEL[program.level].toUpperCase()}</td>
                    <td>{formatDateShort(program.startDate)}</td>
                    <td>{achievement ? `${PLACEMENT_LABEL[achievement.placement].toUpperCase()}${achievement.event ? ` (${achievement.event})` : ''}` : 'PESERTA'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p>Tiada rekod penyertaan program bagi tahun {year}.</p>}
        </section>

        <div className="doc-sign">
          <div>Disediakan oleh:<div className="line"><b>&nbsp;</b>Setiausaha Kokurikulum</div></div>
          <div>Disahkan oleh:<div className="line"><b>&nbsp;</b>Penolong Kanan Kokurikulum</div></div>
        </div>
        <DocFooter refId={s.id} />
      </article>
    </PrintShell>
  );
}
