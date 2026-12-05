import { useSchool } from '../state';
import { COMPONENT_META } from '../domain/constants';
import { formatDateLong, formatPct } from '../domain/format';
import { Empty, Spinner } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';
import { useMeeting } from './MeetingPrint';

const ROWS_PER_PAGE = 34;

export function AttendanceSheetPrint({ id }: { id: string }) {
  const { unitById, studentById } = useSchool();
  const { m, error } = useMeeting(id);
  if (error) return <Empty icon="alert" title="Laporan tidak dapat dibuka">{error}</Empty>;
  if (!m) return <Spinner />;
  const unit = unitById.get(m.unitId);
  const rows = m.attendance
    .map((a) => ({ a, s: studentById.get(a.studentId) }))
    .filter((x) => x.s)
    .sort((x, y) => x.s!.className.localeCompare(y.s!.className, 'ms', { numeric: true }) || x.s!.name.localeCompare(y.s!.name));
  const present = rows.filter((r) => r.a.present).length;
  const pages = Array.from({ length: Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE)) }, (_, i) => rows.slice(i * ROWS_PER_PAGE, (i + 1) * ROWS_PER_PAGE));

  return (
    <PrintShell title={`Kehadiran ${unit?.name ?? ''} Kali ${m.meetingNo}`} back="#/laporan">
      {pages.map((page, pi) => (
        <article key={pi} className="sheet" style={{ ['--doc' as string]: unit ? COMPONENT_META[unit.component].color : undefined }}>
          <DocHeader />
          <div className="doc-title">SENARAI KEHADIRAN · {unit?.name} · KALI KE-{m.meetingNo}</div>
          <p style={{ margin: '0 0 6px' }}>Tarikh: <b>{formatDateLong(m.date)}</b> &nbsp; Kehadiran: <b>{present}/{rows.length} ({formatPct(rows.length ? (present / rows.length) * 100 : null)})</b>{pages.length > 1 && <> &nbsp; Halaman {pi + 1}/{pages.length}</>}</p>
          <table className="doc-table">
            <thead><tr><th style={{ width: 34 }}>Bil</th><th>Nama murid</th><th style={{ width: 110 }}>Kelas</th><th style={{ width: 70 }}>Hadir</th><th style={{ width: 120 }}>Catatan</th></tr></thead>
            <tbody>
              {page.map((r, i) => (
                <tr key={r.a.studentId}>
                  <td>{pi * ROWS_PER_PAGE + i + 1}</td><td>{r.s!.name}</td><td>{r.s!.className}</td>
                  <td style={{ textAlign: 'center' }}>{r.a.present ? '✓' : '✗'}</td><td />
                </tr>
              ))}
            </tbody>
          </table>
          {pi === pages.length - 1 && (
            <div className="doc-sign">
              <div>Disediakan oleh:<div className="line"><b>{m.preparedByName}</b>{m.preparedByTitle}</div></div>
              <div>Disahkan oleh:<div className="line"><b>{m.verifiedByName ?? '………………………………'}</b>{m.verifiedByTitle}</div></div>
            </div>
          )}
          <DocFooter refId={m.id} />
        </article>
      ))}
    </PrintShell>
  );
}
