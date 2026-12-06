import { useEffect, useMemo, useState } from 'react';
import { repo, type Member } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META, COMPONENTS, ROLE_LABEL, gradeLabel } from '../domain/constants';
import { normalizeName } from '../domain/format';
import { parseGender } from '../domain/importParser';
import type { Component, Gender, Role, Student, StudentStatus, Teacher } from '../domain/types';
import { Badge, Button, Card, Empty, Field, Input, LinkButton, Modal, PageHeader, Tabs, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

type Tab = 'murid' | 'guru';
interface StudentDraft {
  id?: string; name: string; icNo: string; gender: '' | Gender; grade: number; className: string; status: StudentStatus;
  units: Partial<Record<Component, string>>;
}

export function StudentsTeachers() {
  const { isStaff, data } = useSchool();
  const [tab, setTab] = useState<Tab>('murid');
  const [cardClass, setCardClass] = useState<string | null>(null);
  const classes = useMemo(() => [...new Set((data?.students ?? []).filter((s) => s.status === 'aktif').map((s) => s.className))]
    .sort((a, b) => a.localeCompare(b, 'ms', { numeric: true })), [data]);
  if (!isStaff) return <Empty icon="shield" title="Modul ini untuk pentadbir sahaja" />;
  return (
    <div className="stack">
      <PageHeader title="Urus Murid & Guru" subtitle="Pendaftaran, kemas kini, pertukaran unit dan jemputan guru"
        actions={<>
          <Button variant="secondary" icon="printer" onClick={() => setCardClass(classes[0] ?? '')} disabled={!classes.length}>Kad keahlian</Button>
          <LinkButton href="#/import" variant="secondary" icon="upload">Import dari IDME / Excel</LinkButton>
        </>} />
      <Card pad={false}><div style={{ padding: '0 12px' }}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'murid', label: 'Murid' }, { value: 'guru', label: 'Guru' }]} />
      </div></Card>
      {tab === 'murid' ? <StudentsTab /> : <TeachersTab />}
      {cardClass !== null && (
        <Modal title="Cetak kad keahlian" onClose={() => setCardClass(null)}
          footer={<><Button variant="ghost" onClick={() => setCardClass(null)}>Batal</Button>
            <LinkButton href={`#/kad-keahlian/cetak?kelas=${encodeURIComponent(cardClass)}`} variant="primary" icon="printer">Cetak</LinkButton></>}>
          <Field label="Kelas" hint="Satu kad bagi setiap murid aktif: unit beruniform, kelab, sukan dan rumah sukan. 10 kad bagi setiap A4.">{(id) => (
            <select id={id} className="input" value={cardClass} onChange={(e) => setCardClass(e.target.value)}>
              {classes.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}</Field>
        </Modal>
      )}
    </div>
  );
}

function StudentsTab() {
  const { data, school, year, reload } = useSchool();
  const d = data!;
  const toast = useToast();
  const empty = (): StudentDraft => ({ name: '', icNo: '', gender: '', grade: 1, className: '', status: 'aktif', units: {} });
  const [draft, setDraft] = useState<StudentDraft>(empty);
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unitOf = useMemo(() => {
    const m = new Map<string, Partial<Record<Component, string>>>();
    d.memberships.forEach((x) => { m.set(x.studentId, { ...(m.get(x.studentId) ?? {}), [x.component]: x.unitId }); });
    return m;
  }, [d.memberships]);

  const list = useMemo(() => {
    const t = q.trim().toUpperCase();
    return d.students
      .filter((s) => (showInactive || s.status === 'aktif') && (!t || `${s.name} ${s.className} ${s.icNo ?? ''}`.includes(t)))
      .slice(0, 100);
  }, [d.students, q, showInactive]);

  function edit(s: Student) {
    setError(null);
    setDraft({ id: s.id, name: s.name, icNo: s.icNo ?? '', gender: s.gender ?? '', grade: s.grade, className: s.className, status: s.status, units: { ...(unitOf.get(s.id) ?? {}) } });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function save() {
    setError(null);
    const name = normalizeName(draft.name);
    const icNo = draft.icNo.replace(/\D/g, '');
    if (name.length < 2) return setError('Nama penuh wajib diisi.');
    if (!draft.className.trim()) return setError('Kelas wajib diisi.');
    if (icNo && icNo.length !== 12) return setError('No. KP mesti 12 digit.');
    setBusy(true);
    try {
      const gender = draft.gender || parseGender('', icNo || undefined);
      const id = await repo.saveStudent(school.id, {
        id: draft.id, name, icNo: icNo || (draft.id ? '' : undefined), gender, grade: draft.grade,
        className: normalizeName(draft.className), status: draft.status,
      });
      const before = draft.id ? unitOf.get(draft.id) ?? {} : {};
      for (const c of COMPONENTS) {
        if ((before[c] ?? '') !== (draft.units[c] ?? '')) await repo.setMembership(school.id, year, id, c, draft.units[c] || null);
      }
      await reload('students', 'memberships');
      toast('ok', draft.id ? 'Maklumat murid dikemas kini.' : 'Murid didaftarkan.');
      setDraft(empty());
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <Card title={draft.id ? 'Edit maklumat murid' : 'Daftar murid baharu'} icon="user"
        actions={draft.id ? <Button variant="ghost" onClick={() => setDraft(empty())}>Batal</Button> : undefined}>
        <div className="stack">
          <Field label="Nama penuh" required>{(id) => <Input id={id} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field>
          <div className="grid g2">
            <Field label="No. Kad Pengenalan" hint="Dilindungi — hanya pentadbir boleh lihat">{(id) => <Input id={id} inputMode="numeric" value={draft.icNo} maxLength={14} onChange={(e) => setDraft({ ...draft, icNo: e.target.value })} />}</Field>
            <Field label="Jantina">{(id) => (
              <select id={id} className="input" value={draft.gender} onChange={(e) => setDraft({ ...draft, gender: e.target.value as Gender | '' })}>
                <option value="">Auto (ikut No. KP)</option><option value="L">Lelaki</option><option value="P">Perempuan</option>
              </select>
            )}</Field>
            <Field label={school.level === 'rendah' ? 'Darjah' : 'Tingkatan'}>{(id) => (
              <select id={id} className="input" value={draft.grade} onChange={(e) => setDraft({ ...draft, grade: Number(e.target.value) })}>
                {(school.level === 'rendah' ? [1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6]).map((g) => <option key={g} value={g}>{gradeLabel(school.level, g)}</option>)}
              </select>
            )}</Field>
            <Field label="Kelas" required>{(id) => <Input id={id} value={draft.className} placeholder="4 BESTARI" list="classes" onChange={(e) => setDraft({ ...draft, className: e.target.value })} />}</Field>
          </div>
          <datalist id="classes">{[...new Set(d.students.map((s) => s.className))].sort().map((c) => <option key={c} value={c} />)}</datalist>
          <div className="grid g2">
            {COMPONENTS.map((c) => (
              <Field key={c} label={COMPONENT_META[c].label}>{(id) => (
                <select id={id} className="input" value={draft.units[c] ?? ''} onChange={(e) => setDraft({ ...draft, units: { ...draft.units, [c]: e.target.value } })}>
                  <option value="">— Tiada —</option>
                  {d.units.filter((u) => u.component === c && u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              )}</Field>
            ))}
          </div>
          {draft.id && (
            <Field label="Status">{(id) => (
              <select id={id} className="input" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as StudentStatus })}>
                <option value="aktif">Aktif</option><option value="pindah">Pindah</option><option value="tamat">Tamat</option>
              </select>
            )}</Field>
          )}
          {error && <div className="notice err" role="alert">{error}</div>}
          <Button icon={draft.id ? 'check' : 'plus'} loading={busy} onClick={() => void save()}>{draft.id ? 'Simpan perubahan' : 'Daftar murid'}</Button>
        </div>
      </Card>

      <Card title="Cari & urus murid" icon="search">
        <div className="stack" style={{ gap: 10 }}>
          <Input placeholder="Nama, kelas atau No. KP" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari murid" />
          <label className="check"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />Termasuk murid pindah / tamat</label>
          <ul className="list" style={{ maxHeight: 640, overflowY: 'auto' }}>
            {list.map((s) => {
              const u = unitOf.get(s.id) ?? {};
              return (
                <li key={s.id}>
                  <div style={{ minWidth: 0 }}>
                    <span className="title">{s.name}</span> {s.status !== 'aktif' && <Badge color="#b45309">{s.status.toUpperCase()}</Badge>}
                    <small>{s.className} · {s.gender ?? '-'}</small>
                    <div className="chips" style={{ marginTop: 4 }}>
                      {COMPONENTS.map((c) => u[c] && <Badge key={c} color={COMPONENT_META[c].color} soft={COMPONENT_META[c].soft}>{d.units.find((x) => x.id === u[c])?.name}</Badge>)}
                    </div>
                  </div>
                  <span className="row" style={{ flexWrap: 'nowrap' }}>
                    <a className="icon-btn" href={`#/profil-murid?id=${s.id}`} aria-label="Profil" title="Profil"><Icon name="user" size={16} /></a>
                    <button className="icon-btn" aria-label="Edit" title="Edit" onClick={() => edit(s)}><Icon name="edit" size={16} /></button>
                  </span>
                </li>
              );
            })}
            {!list.length && <Empty icon="users" title="Tiada murid">Daftar murid atau import dari IDME / Excel.</Empty>}
          </ul>
          {list.length === 100 && <p className="hint">Memaparkan 100 pertama — perhalusi carian.</p>}
        </div>
      </Card>
    </div>
  );
}

function TeachersTab() {
  const { data, school, isAdmin, reload } = useSchool();
  const d = data!;
  const toast = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [edit, setEdit] = useState<(Omit<Teacher, 'id' | 'userId'> & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { repo.listMembers(school.id).then(setMembers).catch(() => setMembers([])); }, [school.id]);
  const roleOf = (t: Teacher) => members.find((m) => m.userId === t.userId)?.role;

  async function save() {
    if (!edit) return;
    if (edit.name.trim().length < 3) { toast('err', 'Nama guru wajib diisi.'); return; }
    if (edit.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(edit.email)) { toast('err', 'E-mel tidak sah.'); return; }
    setBusy(true);
    try {
      await repo.saveTeacher(school.id, { ...edit, name: normalizeName(edit.name), email: edit.email?.trim().toLowerCase() || undefined, title: edit.title?.toUpperCase() });
      await reload('teachers');
      setEdit(null);
      toast('ok', edit.email ? 'Disimpan. Guru boleh log masuk menggunakan e-mel tersebut.' : 'Guru disimpan.');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(userId: string, role: Role) {
    try {
      await repo.setMemberRole(school.id, userId, role);
      setMembers(await repo.listMembers(school.id));
      toast('ok', 'Peranan dikemas kini.');
    } catch (e) {
      toast('err', errMsg(e));
    }
  }

  return (
    <Card title={`Senarai guru (${d.teachers.length})`} icon="users" pad={false}
      actions={<Button icon="plus" onClick={() => setEdit({ name: '', email: '', phone: '', title: 'GURU PENASIHAT', active: true })}>Tambah guru</Button>}>
      <div className="notice" style={{ margin: 14 }}><Icon name="mail" />Masukkan e-mel DELIMa guru. Apabila guru log masuk dengan e-mel itu, akaunnya dipautkan secara automatik — tiada kata laluan dikongsi.</div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Nama</th><th>E-mel</th><th>Unit</th><th>Akses</th><th /></tr></thead>
          <tbody>
            {d.teachers.map((t) => {
              const role = roleOf(t);
              const units = d.advisors.filter((a) => a.teacherId === t.id).map((a) => d.units.find((u) => u.id === a.unitId)?.name).filter(Boolean);
              return (
                <tr key={t.id} style={t.active ? undefined : { opacity: .55 }}>
                  <td><strong>{t.name}</strong><small className="muted" style={{ display: 'block' }}>{t.title}</small></td>
                  <td>{t.email ?? <span className="muted">—</span>}</td>
                  <td style={{ maxWidth: 260 }}>{units.join(', ') || <span className="muted">—</span>}</td>
                  <td>
                    {t.userId && role ? (
                      isAdmin ? (
                        <select className="input" style={{ padding: '4px 8px', width: 'auto' }} value={role} onChange={(e) => void changeRole(t.userId!, e.target.value as Role)} aria-label={`Peranan ${t.name}`}>
                          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                      ) : <Badge>{ROLE_LABEL[role]}</Badge>
                    ) : t.email ? <Badge color="#b45309">Dijemput</Badge> : <Badge>Tiada akaun</Badge>}
                  </td>
                  <td><button className="icon-btn" aria-label="Edit" onClick={() => setEdit({ id: t.id, name: t.name, email: t.email ?? '', phone: t.phone ?? '', title: t.title ?? '', active: t.active })}><Icon name="edit" size={16} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal title={edit.id ? 'Edit guru' : 'Tambah guru'} onClose={() => setEdit(null)}
          footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Batal</Button><Button loading={busy} onClick={() => void save()}>Simpan</Button></>}>
          <div className="stack">
            <Field label="Nama penuh" required>{(id) => <Input id={id} value={edit.name} placeholder="PN. NORAINI BINTI AHMAD" onChange={(e) => setEdit({ ...edit, name: e.target.value })} />}</Field>
            <Field label="E-mel (untuk log masuk)">{(id) => <Input id={id} type="email" value={edit.email ?? ''} placeholder="nama@moe-dl.edu.my" onChange={(e) => setEdit({ ...edit, email: e.target.value })} />}</Field>
            <div className="grid g2">
              <Field label="Jawatan">{(id) => <Input id={id} value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />}</Field>
              <Field label="Telefon">{(id) => <Input id={id} value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />}</Field>
            </div>
            {edit.id && <label className="check"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Guru aktif</label>}
          </div>
        </Modal>
      )}
    </Card>
  );
}
