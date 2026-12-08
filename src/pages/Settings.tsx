import { useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { ROLE_LABEL } from '../domain/constants';
import { formatDateShort } from '../domain/format';
import { prepareImage } from '../lib/image';
import { Badge, Button, Card, Field, Input, LinkButton, PageHeader, Photo, errMsg, useToast } from '../ui/kit';
import { SUBSCRIPTION_LABEL, hasProFeatures, subscriptionStatus } from '../domain/billing';
import { Icon } from '../ui/Icon';


export function Settings() {
  const { school, role, isAdmin, isStaff, refreshSchool, reload } = useSchool();
  const sub = subscriptionStatus(school);
  const toast = useToast();
  const [f, setF] = useState({
    name: school.name, code: school.code ?? '', address: school.address ?? '', systemName: school.systemName,
    lowAttendanceThreshold: school.lowAttendanceThreshold, logoPath: school.logoPath,
    principalName: school.principalName ?? '', cocoHeadName: school.cocoHeadName ?? '',
  });
  const [busy, setBusy] = useState<string | null>(null);

  async function saveProfile() {
    if (f.name.trim().length < 3) { toast('err', 'Nama sekolah wajib diisi.'); return; }
    if (f.code && !/^[A-Z]{3}\d{4}$/.test(f.code)) { toast('err', 'Kod sekolah format: 3 huruf + 4 digit.'); return; }
    setBusy('profile');
    try {
      await repo.updateSchool(school.id, { ...f, name: f.name.trim().toUpperCase(), code: f.code || undefined });
      await refreshSchool();
      toast('ok', 'Profil sekolah disimpan.');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  // Optimistic: a box flips at once and flips back if the save fails.
  const pro = hasProFeatures(school);
  const [mail, setMail] = useState({
    pajskDigest: school.pajskDigest !== false,
    pajskDigestAdvisors: school.pajskDigestAdvisors !== false,
  });
  const MAIL_NAME = { pajskDigest: 'Laporan PAJSK bulanan', pajskDigestAdvisors: 'Senarai bulanan kepada guru penasihat' } as const;
  async function toggleMail(key: keyof typeof mail, on: boolean) {
    setMail((m) => ({ ...m, [key]: on }));
    setBusy(key);
    try {
      await repo.updateSchool(school.id, { [key]: on });
      await refreshSchool();
      toast('ok', `${MAIL_NAME[key]} ${on ? 'dihidupkan' : 'dimatikan'}.`);
    } catch (e) {
      setMail((m) => ({ ...m, [key]: !on }));
      toast('err', errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function uploadLogo(file?: File) {
    if (!file) return;
    setBusy('logo');
    try {
      const blob = await prepareImage(file, { aspect: 1, maxWidth: 400, quality: 0.9 });
      setF((x) => ({ ...x, logoPath: undefined }));
      const path = await repo.uploadImage(school.id, 'logo', blob);
      setF((x) => ({ ...x, logoPath: path }));
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function promote() {
    const next = school.currentYear + 1;
    const typed = prompt(`Naik tahun ke ${next}?\n\n• Murid naik satu darjah/tingkatan; tahun akhir ditanda TAMAT.\n• Rumah sukan & guru penasihat dibawa ke ${next}.\n• Data ${school.currentYear} kekal sebagai arkib.\n\nTaip ${next} untuk sahkan:`);
    if (typed !== String(next)) return;
    setBusy('promote');
    try {
      const r = await repo.promoteYear(school.id, next);
      toast('ok', `Tahun ${next} bermula: ${r.promoted} murid naik, ${r.graduated} tamat.`);
      await refreshSchool();
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack">
      <PageHeader title="Tetapan" subtitle="Profil sekolah, ambang pemantauan, tahun persekolahan dan langganan" />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Profil sekolah" icon="settings">
          {!isAdmin && <div className="notice warn" style={{ marginBottom: 12 }}><Icon name="shield" />Hanya pentadbir boleh mengubah tetapan. Peranan anda: {ROLE_LABEL[role]}.</div>}
          <fieldset disabled={!isAdmin} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="row" style={{ gap: 14 }}>
              <div style={{ width: 72, height: 72, borderRadius: '50%', overflow: 'hidden', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', background: '#f8fafc' }}>
                {f.logoPath ? <Photo path={f.logoPath} alt="Logo sekolah" className="cover" /> : <Icon name="camera" />}
              </div>
              <label className="btn btn-secondary">{busy === 'logo' ? <span className="spinner" /> : <Icon name="upload" size={16} />}Muat naik logo
                <input type="file" accept="image/*" hidden onChange={(e) => void uploadLogo(e.target.files?.[0])} /></label>
            </div>
            <Field label="Nama sekolah" required>{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
            <div className="grid g2">
              <Field label="Kod sekolah">{(id) => <Input id={id} value={f.code} maxLength={7} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />}</Field>
              <Field label="Nama sistem" hint="Dipaparkan di menu">{(id) => <Input id={id} value={f.systemName} maxLength={40} onChange={(e) => setF({ ...f, systemName: e.target.value })} />}</Field>
            </div>
            <Field label="Alamat (kepala surat PDF)">{(id) => <Input id={id} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />}</Field>
            <div className="grid g2">
              <Field label={school.level === 'rendah' ? 'Nama Guru Besar' : 'Nama Pengetua'} hint="Dicetak pada sijil">{(id) => <Input id={id} value={f.principalName} maxLength={120} placeholder="TN. HJ. ROSLAN BIN AHMAD" onChange={(e) => setF({ ...f, principalName: e.target.value.toUpperCase() })} />}</Field>
              <Field label="Nama PK Kokurikulum" hint="Dicetak pada sijil">{(id) => <Input id={id} value={f.cocoHeadName} maxLength={120} onChange={(e) => setF({ ...f, cocoHeadName: e.target.value.toUpperCase() })} />}</Field>
            </div>
            <Field label="Ambang kehadiran 'perlu perhatian' (%)" hint="Murid bawah peratus ini disenaraikan di dashboard">{(id) => (
              <Input id={id} type="number" min={0} max={100} value={f.lowAttendanceThreshold} onChange={(e) => setF({ ...f, lowAttendanceThreshold: Math.max(0, Math.min(100, Number(e.target.value))) })} />
            )}</Field>
            <Button icon="check" loading={busy === 'profile'} onClick={() => void saveProfile()}>Simpan profil</Button>
          </fieldset>
        </Card>

        <div className="stack">
          <Card title="Tahun persekolahan" icon="calendar">
            <p style={{ marginTop: 0 }}>Tahun semasa: <strong>{school.currentYear}</strong>. Data tahun lepas kekal boleh dilihat melalui pemilih tahun di menu sisi.</p>
            <Button variant="secondary" icon="refresh" disabled={!isAdmin} loading={busy === 'promote'} onClick={() => void promote()}>Naik tahun ke {school.currentYear + 1}</Button>
          </Card>

          <Card title="Langganan" icon="award" actions={isStaff ? <LinkButton href="#/langganan" icon="chevron">Urus</LinkButton> : undefined}>
            <div className="spread">
              <span>Status: <Badge color={sub.state === 'expired' ? '#dc2626' : sub.state === 'grace' ? '#d97706' : '#0f766e'}>{SUBSCRIPTION_LABEL[sub.state]}</Badge></span>
              {sub.expiresAt && <small className="muted">Tamat {formatDateShort(sub.expiresAt.slice(0, 10))}</small>}
            </div>
            <p className="hint">Langganan tahunan per sekolah dengan pengguna tanpa had. Bayar dalam talian (FPX / DuitNow) atau melalui Pesanan Tempatan (LO).</p>
          </Card>

          <Card title="Laporan e-mel" icon="mail">
            <label className="check">
              <input type="checkbox" checked={mail.pajskDigest} disabled={!isAdmin || busy === 'pajskDigest'} onChange={(e) => void toggleMail('pajskDigest', e.target.checked)} />
              {MAIL_NAME.pajskDigest}
              {busy === 'pajskDigest' && <span className="spinner" />}
            </label>
            <p className="hint">
              Awal setiap bulan (Mac hingga November), pentadbir dan PK menerima e-mel ringkas: berapa murid boleh naik gred PAJSK dengan satu tindakan, dan tindakan apa.
              {pro ? ' Pelan anda termasuk senarai nama murid dan tindakan bagi setiap murid.' : ' Senarai nama murid tersedia dalam Pelan Pro.'}
            </p>
            <label className="check">
              <input type="checkbox" checked={pro && mail.pajskDigestAdvisors} disabled={!isAdmin || !pro || busy === 'pajskDigestAdvisors'} onChange={(e) => void toggleMail('pajskDigestAdvisors', e.target.checked)} />
              {MAIL_NAME.pajskDigestAdvisors}
              {!pro && <Badge color="#7c3aed">Pro</Badge>}
              {busy === 'pajskDigestAdvisors' && <span className="spinner" />}
            </label>
            <p className="hint">
              Setiap guru penasihat menerima nama murid unit mereka sendiri yang boleh naik gred, berserta tindakan yang perlu diambil oleh guru itu: tanda ahli aktif, penilaian, kehadiran atau program zon.
              {!pro && isStaff && <> <a href="#/langganan">Lihat Pelan Pro</a></>}
            </p>
            <p className="hint">Mematikan e-mel tidak menjejaskan {isStaff ? <a href="#/pajsk/kemajuan">Laporan Kemajuan PAJSK</a> : 'Laporan Kemajuan PAJSK'}: gambaran markah tetap disimpan setiap bulan.</p>
            {repo.mode === 'demo' && <p className="hint" style={{ marginBottom: 0 }}>Mod demo: tiada e-mel dihantar.</p>}
          </Card>

          <Card title="Keselamatan & privasi" icon="shield">
            <ul className="list">
              <li><span>Data setiap sekolah diasingkan di pangkalan data (Row Level Security)</span><Icon name="check" /></li>
              <li><span>No. KP murid hanya dilihat pentadbir</span><Icon name="check" /></li>
              <li><span>Gambar disimpan peribadi — dipaparkan melalui pautan bertempoh</span><Icon name="check" /></li>
              <li><span>Setiap perubahan laporan & murid direkod dalam log audit</span><Icon name="check" /></li>
            </ul>
          </Card>

          {repo.mode === 'demo' && (
            <Card title="Mod demo" icon="refresh">
              <p className="hint" style={{ marginTop: 0 }}>Data demo disimpan dalam pelayar ini sahaja.</p>
              <Button variant="danger" icon="refresh" onClick={async () => { await repo.resetDemo?.(); await Promise.all([refreshSchool(), reload()]); toast('ok', 'Data demo ditetapkan semula.'); }}>Tetapkan semula data demo</Button>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
