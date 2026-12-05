import { useState, type FormEvent } from 'react';
import { repo, type AuthUser } from '../data';
import type { SchoolLevel } from '../domain/types';
import { Button, Card, Field, Input, Segmented, errMsg } from '../ui/kit';

const STATES = ['Johor', 'Kedah', 'Kelantan', 'Melaka', 'Negeri Sembilan', 'Pahang', 'Perak', 'Perlis', 'Pulau Pinang', 'Sabah', 'Sarawak', 'Selangor', 'Terengganu', 'W.P. Kuala Lumpur', 'W.P. Labuan', 'W.P. Putrajaya'];

/** First-run wizard for the coordinator. Teachers never see this: they are invited. */
export function Onboarding({ user, onCreated }: { user: AuthUser; onCreated: () => Promise<void> }) {
  const [f, setF] = useState({ name: '', code: '', level: 'menengah' as SchoolLevel, state: '', address: '', adminName: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const year = new Date().getFullYear();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (f.name.trim().length < 3) return setError('Nama sekolah wajib diisi.');
    if (f.adminName.trim().length < 3) return setError('Nama anda wajib diisi.');
    if (f.code && !/^[A-Z]{3}\d{4}$/.test(f.code.toUpperCase())) return setError('Kod sekolah format: 3 huruf + 4 digit (cth. TEA1234).');
    setBusy(true);
    try {
      await repo.createSchool({ ...f, code: f.code.toUpperCase() || undefined, year });
      await onCreated();
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <div className="auth-panel" style={{ minHeight: '100vh' }}>
      <div style={{ width: 'min(620px, 100%)' }} className="stack">
        <div>
          <h1 style={{ fontSize: 26 }}>Daftar sekolah anda</h1>
          <p className="muted">Log masuk sebagai {user.email}. Anda akan menjadi <b>pentadbir</b> sistem sekolah ini — guru lain dijemput melalui e-mel kemudian.</p>
          <p className="muted" style={{ fontSize: 13 }}>Guru penasihat? Anda tidak perlu mendaftar sekolah — minta setiausaha kokurikulum menambah e-mel anda, kemudian log masuk semula.</p>
        </div>
        <Card>
          <form className="stack" onSubmit={submit} noValidate>
            <Field label="Nama sekolah" required>{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="SMK Taman Ilmu" />}</Field>
            <div className="grid g2">
              <Field label="Jenis sekolah" required>{() => (
                <Segmented value={f.level} onChange={(level) => setF({ ...f, level })}
                  options={[{ value: 'rendah', label: 'Rendah (Darjah)' }, { value: 'menengah', label: 'Menengah (Tingkatan)' }]} />
              )}</Field>
              <Field label="Kod sekolah" hint="Pilihan — cth. TEA1234">{(id) => <Input id={id} value={f.code} maxLength={7} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />}</Field>
            </div>
            <div className="grid g2">
              <Field label="Negeri">{(id) => (
                <select id={id} className="input" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}>
                  <option value="">— Pilih —</option>{STATES.map((s) => <option key={s}>{s}</option>)}
                </select>
              )}</Field>
              <Field label="Tahun semasa">{(id) => <Input id={id} value={year} disabled />}</Field>
            </div>
            <Field label="Alamat" hint="Dipaparkan pada kepala surat laporan PDF">{(id) => <Input id={id} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="Jalan Pendidikan, 23000 Dungun" />}</Field>
            <Field label="Nama penuh anda" required>{(id) => <Input id={id} value={f.adminName} onChange={(e) => setF({ ...f, adminName: e.target.value })} placeholder="PN. NORAINI BINTI AHMAD" />}</Field>
            {error && <div className="notice err" role="alert">{error}</div>}
            <div className="spread">
              <Button variant="ghost" icon="logout" onClick={() => void repo.signOut()}>Log keluar</Button>
              <Button type="submit" loading={busy}>Cipta sistem sekolah</Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
