import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META } from '../domain/constants';
import { formatMonthKey, formatPct } from '../domain/format';
import { buildProgressReport, snapshotOf, type PajskSnapshotRow } from '../domain/pajskProgress';
import { gradeUpgrades } from '../domain/pajskUpgrade';
import { paginate } from '../domain/annual';
import { usePajsk } from '../lib/usePajsk';
import { Empty, Spinner, errMsg } from '../ui/kit';
import { DocFooter, DocHeader, PrintShell } from './PrintShell';

const UNITS = 9;        // units on the summary sheet
const ROWS = 30;         // students per appendix sheet
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
const diff = (n: number) => `${n > 0 ? '+' : ''}${n}`;
const monthName = (m: string) => (m === 'sekarang' ? 'Sekarang' : formatMonthKey(m));

/**
 * Laporan Kemajuan PAJSK — the year so far, from the monthly snapshots the digest
 * e-mail stores, against today's live scores. For the PK's November meeting.
 */
export function PajskProgressPrint() {
  const { school, year, data, isStaff, studentById } = useSchool();
  const pajsk = usePajsk();
  const [snaps, setSnaps] = useState<PajskSnapshotRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isStaff) return;
    let live = true;
    setSnaps(null);
    repo.listPajskSnapshots(school.id, year).then((s) => { if (live) setSnaps(s); }, (e) => { if (live) setError(errMsg(e)); });
    return () => { live = false; };
  }, [school.id, year, isStaff]);

  const report = useMemo(() => {
    if (!snaps || !pajsk.results || !pajsk.rubric || !data) return null;
    const rubric = pajsk.rubric.rubric;
    const order = [...rubric.grades].sort((a, b) => b.min - a.min).map((g) => g.grade);
    const near = gradeUpgrades(rubric, pajsk.results.values()).filter((h) => h.levers.some((l) => l.enough)).map((h) => h.studentId);
    return {
      order,
      r: buildProgressReport({
        gradeOrder: order, snapshots: snaps, current: snapshotOf(pajsk.results.values(), near),
        students: data.students, units: data.units, memberships: data.memberships, meetings: data.meetings,
      }),
    };
  }, [snaps, pajsk.results, pajsk.rubric, data]);

  if (!isStaff) return <Empty icon="alert" title="Akses terhad">Hanya PK atau Setiausaha Kokurikulum boleh melihat laporan kemajuan PAJSK.</Empty>;
  const err = error ?? pajsk.error;
  if (err) return <Empty icon="alert" title="Laporan kemajuan tidak dapat dibuka">{err}</Empty>;
  if (!report) return <Spinner />;
  const { r, order } = report;
  if (!r) {
    return (
      <Empty icon="file" title={`Belum ada data bulanan bagi ${year}`}>
        KokoHub menyimpan gambaran markah PAJSK pada awal setiap bulan (Mac–November) bersama e-mel laporan bulanan.
        Laporan ini terbuka selepas gambaran pertama disimpan. Pastikan sekurang-kurangnya satu laporan e-mel di Tetapan aktif.
        <p><a href="#/pajsk">Kembali ke PAJSK</a></p>
      </Empty>
    );
  }

  const good = order.slice(0, 2).join('/');
  const title = `Laporan Kemajuan PAJSK ${year}`;
  const period = `${monthName(r.from)} – ${monthName('sekarang').toLowerCase()}`;
  const pages = paginate(r.students, ROWS);
  const total = 1 + pages.length;
  const grades = order.filter((g) => r.months.some((m) => m.grades[g]));

  return (
    <PrintShell title={title} back="#/pajsk">
      <Sheet title={title} part={`Ringkasan · ${period}`} page={1} total={total} refId={`${school.id}${year}`}>
        <div className="doc-kpis">
          <div><strong>{r.improved}</strong><small>Murid naik gred</small><small>daripada {r.compared} murid dibanding</small></div>
          <div><strong>{r.listed}</strong><small>Melalui senarai tindakan</small><small>berada dalam senarai "satu tindakan lagi" bulanan</small></div>
          <div><strong>{signed(r.avgDelta)}</strong><small>Purata perubahan markah</small><small>{r.start.average.toFixed(1)} → {r.now.average.toFixed(1)}</small></div>
          <div><strong>{formatPct(r.now.goodShare, 0)}</strong><small>Gred {good}</small><small>{formatPct(r.start.goodShare, 0)} pada {monthName(r.from)}</small></div>
        </div>

        <section className="doc-sec">
          <h4>1. Taburan gred mengikut bulan</h4>
          <table className="doc-table compact">
            <thead><tr><th>Bulan</th>{grades.map((g) => <th key={g} className="num">{g}</th>)}<th className="num">Gred {good}</th><th className="num">Purata</th><th className="num">Satu tindakan lagi</th></tr></thead>
            <tbody>
              {r.months.map((m) => (
                <tr key={m.month} className={m.month === 'sekarang' ? 'total' : undefined}>
                  <td>{monthName(m.month)}</td>{grades.map((g) => <td key={g} className="num">{m.grades[g] ?? 0}</td>)}
                  <td className="num">{formatPct(m.goodShare, 0)}</td><td className="num">{m.average.toFixed(1)}</td><td className="num">{m.near}</td>
                </tr>
              ))}
              <tr className="total">
                <td>Perubahan</td>{grades.map((g) => <td key={g} className="num">{diff((r.now.grades[g] ?? 0) - (r.start.grades[g] ?? 0))}</td>)}
                <td className="num">{diff(Math.round(r.now.goodShare - r.start.goodShare))}%</td><td className="num">{signed(r.now.average - r.start.average)}</td><td />
              </tr>
            </tbody>
          </table>
        </section>

        <section className="doc-sec">
          <h4>2. Unit paling aktif</h4>
          {r.units.length ? (
            <table className="doc-table compact">
              <thead><tr><th>Unit</th><th>Komponen</th><th className="num">Perjumpaan</th><th className="num">Ahli</th><th className="num">Ahli naik gred</th><th className="num">Purata perubahan</th></tr></thead>
              <tbody>
                {r.units.slice(0, UNITS).map((u) => (
                  <tr key={u.unitId}><td>{u.name}</td><td>{COMPONENT_META[u.component].label}</td><td className="num"><b>{u.meetings}</b></td><td className="num">{u.compared}</td>
                    <td className="num">{u.improved} ({formatPct((u.improved / u.compared) * 100, 0)})</td><td className="num">{signed(u.avgDelta)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p>Tiada unit dengan ahli yang boleh dibanding.</p>}
          {r.units.length > UNITS && <p className="small-print">Dan {r.units.length - UNITS} unit lagi.</p>}
        </section>

        <p className="small-print">
          Setiap murid dibanding dari gambaran bulanan pertamanya hingga markah semasa. Markah awal tahun rendah kerana rekod belum lengkap,
          jadi kenaikan menggambarkan penglibatan dan kelengkapan rekod. Gred meliputi semua komponen, bukan satu unit sahaja.
          {r.down > 0 && ` ${r.down} murid turun gred.`} "Senarai": murid dalam senarai "satu tindakan lagi" bulanan sebelum naik gred.
        </p>
        <div className="doc-sign">
          <div>Disediakan oleh:<div className="line"><b>&nbsp;</b>Setiausaha Kokurikulum</div></div>
          <div>Disahkan oleh:<div className="line"><b>{school.cocoHeadName ?? ' '}</b>Penolong Kanan Kokurikulum</div></div>
        </div>
      </Sheet>

      {pages.map((page, i) => (
        <Sheet key={i} title={title} part={`Lampiran · Murid naik gred${pages.length > 1 ? ` (${i + 1}/${pages.length})` : ''}`} page={i + 2} total={total} refId={`${school.id}${year}`}>
          <table className="doc-table compact">
            <thead><tr><th style={{ width: 34 }}>Bil</th><th>Nama</th><th style={{ width: 120 }}>Kelas</th><th className="num">{monthName(r.from)}</th><th className="num">Sekarang</th><th style={{ width: 70 }}>Senarai</th></tr></thead>
            <tbody>
              {page.map((s, j) => (
                <tr key={s.id}>
                  <td>{i * ROWS + j + 1}</td><td>{studentById.get(s.id)?.name ?? s.name}</td><td className="nowrap">{s.className}</td>
                  <td className="num">{s.from[1]} ({s.from[0].toFixed(1)})</td><td className="num"><b>{s.to[1]}</b> ({s.to[0].toFixed(1)})</td>
                  <td>{s.listed ? 'Ya' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      ))}
    </PrintShell>
  );
}

function Sheet({ title, part, page, total, refId, children }: { title: string; part: string; page: number; total: number; refId: string; children: ReactNode }) {
  return (
    <article className="sheet annual">
      <DocHeader />
      <div className="doc-title">{title.toUpperCase()}<small>{part}{total > 1 ? ` · Muka ${page}/${total}` : ''}</small></div>
      {children}
      <DocFooter refId={refId} />
    </article>
  );
}
