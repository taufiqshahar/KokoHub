import { useEffect, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META, STATUS_LABEL } from '../domain/constants';
import { formatDateLong, formatPct, formatTimeRange } from '../domain/format';
import type { Meeting } from '../domain/types';
import { Empty, Photo, Spinner, errMsg } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';

export function useMeeting(id: string) {
  const [m, setM] = useState<Meeting | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { repo.getMeeting(id).then(setM).catch((e) => setError(errMsg(e))); }, [id]);
  return { m, error };
}

export function MeetingPrint({ id }: { id: string }) {
  const { unitById, teacherById } = useSchool();
  const { m, error } = useMeeting(id);
  if (error) return <Empty icon="alert" title="Laporan tidak dapat dibuka">{error}</Empty>;
  if (!m) return <Spinner />;
  const unit = unitById.get(m.unitId);
  const color = unit ? COMPONENT_META[unit.component].color : '#0f766e';
  const present = m.attendance.filter((a) => a.present).length;
  const pct = m.attendance.length ? (present / m.attendance.length) * 100 : null;
  const teachers = m.teacherIds.map((t) => teacherById.get(t)?.name).filter(Boolean).join(', ');

  return (
    <PrintShell title={`Laporan ${unit?.name ?? ''} Kali ${m.meetingNo} ${m.date}`} back="#/laporan">
      <article className="sheet" style={{ ['--doc' as string]: color }}>
        <DocHeader />
        <div className="doc-title">LAPORAN PERJUMPAAN KOKURIKULUM MINGGUAN<br />{unit?.name} · KALI KE-{m.meetingNo}</div>
        <div className="doc-meta">
          <table>
            <tbody>
              <tr><td>TARIKH</td><td>: {formatDateLong(m.date)}</td></tr>
              {m.startTime && <tr><td>MASA</td><td>: {formatTimeRange(m.startTime, m.endTime)}</td></tr>}
              {m.venue && <tr><td>TEMPAT</td><td>: {m.venue}</td></tr>}
              <tr><td>KOMPONEN</td><td>: {unit ? COMPONENT_META[unit.component].label.toUpperCase() : ''}</td></tr>
              {m.pikebm && <tr><td>SISIPAN PIKeBM</td><td>: {m.pikebm}</td></tr>}
              {m.civicElement && <tr><td>PENDIDIKAN SIVIK</td><td>: {m.civicElement}</td></tr>}
              {m.kbatElement && <tr><td>ELEMEN KBAT</td><td>: {m.kbatElement}</td></tr>}
              {teachers && <tr><td>GURU BERTUGAS</td><td>: {teachers}</td></tr>}
            </tbody>
          </table>
          <div className="doc-kpi">
            <small>KEHADIRAN</small>
            <strong>{formatPct(pct)}</strong>
            <small>{present} / {m.attendance.length}</small>
          </div>
        </div>

        <section className="doc-sec">
          <h4>Aktiviti utama / objektif / agenda</h4>
          <p>{m.objective}</p>
        </section>
        {m.activities.length > 0 && (
          <section className="doc-sec">
            <h4>Pengisian aktiviti</h4>
            <ol>{m.activities.map((a, i) => <li key={i}>{a}</li>)}</ol>
          </section>
        )}
        {m.photos.length > 0 && (
          <div className="doc-photos">
            {m.photos.map((p, i) => (
              <figure key={p}><Photo path={p} alt={`Gambar ${i + 1}`} /><figcaption>Gambar {i + 1}: {i === 0 ? m.objective : m.activities[i] ?? unit?.name}</figcaption></figure>
            ))}
          </div>
        )}
        <section className="doc-sec">
          <h4>Refleksi / penambahbaikan / impak</h4>
          <p>{m.reflection}</p>
        </section>

        <div className="doc-sign">
          <div>Disediakan oleh:<div className="line"><b>{m.preparedByName}</b>{m.preparedByTitle}</div></div>
          <div>Disemak oleh:<div className="line"><b>{m.verifiedByName ?? '………………………………'}</b>{m.verifiedByTitle}</div></div>
        </div>
        <DocFooter refId={`${m.id}`} />
        {m.status !== 'disahkan' && <div className="doc-foot">Status: {STATUS_LABEL[m.status]}</div>}
      </article>
    </PrintShell>
  );
}
