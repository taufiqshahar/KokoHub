import { useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { FIELD_LABEL, IMPORT_TEMPLATE_HEADER, parseStudentTable, type ImportField } from '../domain/importParser';
import type { ImportResult } from '../domain/types';
import { downloadCsv } from '../lib/csv';
import { Badge, Button, Card, Empty, PageHeader, Textarea, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

const BATCH = 500;

export function ImportStudents() {
  const { school, year, isStaff, reload } = useSchool();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const parsed = useMemo(() => (text.trim() ? parseStudentTable(text, 6) : null), [text]);

  if (!isStaff) return <Empty icon="shield" title="Hanya pentadbir boleh mengimport murid" />;

  async function onFile(file?: File) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('err', 'Fail terlalu besar (maksimum 5MB).'); return; }
    if (/\.xlsx?$/i.test(file.name)) {
      toast('err', 'Untuk fail Excel: buka fail, sekat jadual (Ctrl+A), salin (Ctrl+C) dan tampal di kotak ini. Atau simpan sebagai CSV.');
      return;
    }
    setText(await file.text());
  }

  async function runImport() {
    if (!parsed?.valid.length) return;
    setBusy(true);
    setResult(null);
    const total: ImportResult = { inserted: 0, updated: 0, memberships: 0, unitsCreated: 0 };
    try {
      for (let i = 0; i < parsed.valid.length; i += BATCH) {
        const r = await repo.importStudents(school.id, year, parsed.valid.slice(i, i + BATCH));
        total.inserted += r.inserted; total.updated += r.updated; total.memberships += r.memberships; total.unitsCreated += r.unitsCreated;
        setProgress(Math.min(100, ((i + BATCH) / parsed.valid.length) * 100));
      }
      await reload();
      setResult(total);
      toast('ok', `${total.inserted + total.updated} murid diimport.`);
    } catch (e) {
      toast('err', `Import terhenti: ${errMsg(e)}. Baris yang berjaya sudah disimpan; ulang import untuk sambung (tiada pendua).`);
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  const fields = Object.keys(FIELD_LABEL) as ImportField[];

  return (
    <div className="stack">
      <PageHeader title="Import Data Murid" subtitle={`Tampal dari IDME / Excel / Google Sheets — tahun ${year}`}
        actions={<a href="#/murid" className="btn btn-ghost"><Icon name="back" size={16} />Kembali</a>} />

      <div className="grid g3">
        {[
          ['1', 'Sediakan jadual', 'Baris pertama mesti tajuk lajur: NAMA MURID, NO. KP, JANTINA, TINGKATAN, KELAS, BADAN BERUNIFORM, KELAB & PERSATUAN, SUKAN & PERMAINAN, RUMAH SUKAN. Susunan lajur bebas.'],
          ['2', 'Salin & tampal', 'Sekat jadual termasuk tajuk dalam Excel/Sheets → Ctrl+C → klik kotak di bawah → Ctrl+V.'],
          ['3', 'Semak & import', 'Ralat ditanda merah. Import selamat diulang — murid sedia ada dikemas kini (padanan No. KP, kemudian nama + kelas), tiada pendua.'],
        ].map(([n, t, p]) => (
          <div key={n} className="card card-body"><span className="step">{n}</span> <strong>{t}</strong><p className="hint" style={{ marginBottom: 0 }}>{p}</p></div>
        ))}
      </div>

      <Card title="Data murid" icon="upload"
        actions={<>
          <label className="btn btn-secondary"><Icon name="file" size={16} />Pilih fail CSV<input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" hidden onChange={(e) => void onFile(e.target.files?.[0])} /></label>
          <Button variant="ghost" icon="file" onClick={() => downloadCsv('templat-import-murid.csv', IMPORT_TEMPLATE_HEADER, [['AHMAD DANIAL BIN ROSLAN', '110203031235', 'LELAKI', 1, '1 AMANAH', 'PENGAKAP', 'KELAB ROBOTIK', 'BOLA SEPAK', 'RUMAH BIRU']])}>Muat turun templat</Button>
        </>}>
        <Textarea className="input paste" value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} rows={8}
          placeholder={'NAMA MURID\tNO. KP\tJANTINA\tTINGKATAN\tKELAS\tBADAN BERUNIFORM\t…\nAHMAD DANIAL BIN ROSLAN\t110203031235\tLELAKI\t1\t1 AMANAH\tPENGAKAP\t…'} aria-label="Tampal data murid" />
      </Card>

      {parsed && (
        <Card title="Pratonton" icon="search" pad={false}
          actions={<Badge>{parsed.rows.length} baris</Badge>}>
          <div className="card-body stack" style={{ gap: 10 }}>
            <div className="colmap">
              {fields.map((f) => (
                <span key={f} className={`badge ${parsed.columns[f] !== undefined ? 'ok' : f === 'name' || f === 'className' ? 'err' : ''}`}>
                  {parsed.columns[f] !== undefined ? '✓' : '–'} {FIELD_LABEL[f]}
                </span>
              ))}
            </div>
            {parsed.missingRequired.length > 0 && (
              <div className="notice err"><Icon name="alert" />Lajur wajib tidak dijumpai: {parsed.missingRequired.map((f) => FIELD_LABEL[f]).join(', ')}. Pastikan baris pertama ialah tajuk lajur.</div>
            )}
            {parsed.errorCount > 0 && <div className="notice warn"><Icon name="alert" />{parsed.errorCount} baris mempunyai ralat dan akan dilangkau. {parsed.warningCount > 0 && `${parsed.warningCount} baris dengan amaran akan diimport.`}</div>}
            {result && (
              <div className="notice"><Icon name="check" />Selesai: {result.inserted} murid baharu, {result.updated} dikemas kini, {result.memberships} keahlian unit, {result.unitsCreated} unit baharu dicipta.</div>
            )}
          </div>
          {parsed.rows.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 420 }}>
              <table className="table">
                <thead><tr><th>Baris</th><th>Nama</th><th>J</th><th>Ting.</th><th>Kelas</th><th>Unit</th><th>Catatan</th></tr></thead>
                <tbody>
                  {parsed.rows.slice(0, 300).map((r) => (
                    <tr key={r.line} className={r.errors.length ? 'row-err' : r.warnings.length ? 'row-warn' : ''}>
                      <td>{r.line}</td><td>{r.row.name}</td><td>{r.row.gender ?? '–'}</td><td>{r.row.grade}</td><td>{r.row.className}</td>
                      <td style={{ fontSize: 12 }}>{Object.values(r.row.units).join(' · ')}</td>
                      <td style={{ fontSize: 12, color: r.errors.length ? 'var(--err)' : '#b45309' }}>{[...r.errors, ...r.warnings].join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="modal-foot" style={{ justifyContent: 'space-between' }}>
            <span className="hint">{busy ? `Mengimport… ${Math.round(progress)}%` : `${parsed.valid.length} baris sedia diimport ke tahun ${year}`}</span>
            <Button icon="upload" loading={busy} disabled={!parsed.valid.length} onClick={() => void runImport()}>Import {parsed.valid.length} murid</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
