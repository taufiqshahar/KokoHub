import { useRef, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import {
  COMPONENT_META, COMPONENTS, FIELD_LIMITS, PLACEMENT_LABEL, PLACEMENTS, PROGRAM_LEVEL_LABEL, PROGRAM_LEVELS,
  PROGRAM_TYPE_LABEL,
} from '../domain/constants';
import { todayISO } from '../domain/format';
import type { AchievementInput, Component, ProgramInput, ProgramType } from '../domain/types';
import { hasErrors, validateProgram, type Errors } from '../domain/validation';
import { INVOLVEMENT_LABEL, INVOLVEMENTS, type Involvement } from '../domain/pajsk';
import { prepareImage } from '../lib/image';
import { navigate } from '../lib/router';
import { Button, Card, Empty, Field, Input, Modal, PageHeader, Photo, Segmented, Textarea, errMsg, useToast } from '../ui/kit';
import { StudentPicker } from '../ui/StudentPicker';
import { Icon } from '../ui/Icon';

const MEDAL: Record<string, string> = { johan: '#d97706', naib_johan: '#64748b', ketiga: '#b45309' };

export function ProgramForm({ id }: { id?: string }) {
  const { data, school, year, teacherId, teacherById, studentById, reload, isStaff } = useSchool();
  const d = data!;
  const toast = useToast();
  const existing = id ? d.programs.find((p) => p.id === id) : undefined;
  const me = teacherId ? teacherById.get(teacherId) : undefined;
  const [f, setF] = useState<ProgramInput>(() => existing ? { ...existing } : {
    year, type: 'kejohanan', name: '', level: 'sekolah', startDate: todayISO(), venue: '', organizer: '',
    preparedByName: me?.name ?? '', preparedByTitle: me?.title ?? '', photos: [], participantIds: [],
    teacherIds: teacherId ? [teacherId] : [], achievements: [], summary: '',
  });
  const [errors, setErrors] = useState<Errors<ProgramInput>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [ach, setAch] = useState<{ index: number; value: AchievementInput } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (id && !existing) return <Empty icon="alert" title="OPR tidak dijumpai" />;
  const canEdit = !existing || isStaff || (!!teacherId && existing.teacherIds.includes(teacherId));

  const set = <K extends keyof ProgramInput>(k: K, v: ProgramInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: string) => errors[k];
  const unitMembers = f.unitId ? d.memberships.filter((m) => m.unitId === f.unitId).map((m) => m.studentId) : [];

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      const room = FIELD_LIMITS.programPhotos - f.photos.length;
      const paths: string[] = [];
      for (const file of [...files].slice(0, room)) paths.push(await repo.uploadImage(school.id, 'programs', await prepareImage(file)));
      setF((x) => ({ ...x, photos: [...x.photos, ...paths] }));
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function save() {
    const errs = validateProgram(f);
    setErrors(errs);
    if (hasErrors(errs)) {
      toast('err', 'Sila lengkapkan medan yang ditanda.');
      document.querySelector('.has-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSaving(true);
    try {
      const pid = await repo.saveProgram(school.id, { ...f, name: f.name.trim().toUpperCase() });
      await reload('programs');
      toast('ok', 'OPR disimpan.');
      navigate(`/opr/${pid}/cetak`);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  function saveAchievement() {
    if (!ach) return;
    if (!ach.value.studentIds.length) { toast('err', 'Pilih sekurang-kurangnya seorang murid.'); return; }
    if (ach.value.kind === 'individu' && ach.value.studentIds.length > 1) { toast('err', 'Pencapaian individu hanya seorang murid.'); return; }
    const list = [...f.achievements];
    if (ach.index === -1) list.push(ach.value); else list[ach.index] = ach.value;
    set('achievements', list);
    setAch(null);
  }

  return (
    <div className="stack">
      <PageHeader title={existing ? 'Edit OPR Program' : 'Isi OPR Program'} subtitle="Laporan satu muka surat bagi program, kejohanan dan pertandingan" />
      {!canEdit && <div className="notice warn"><Icon name="shield" />Hanya penyedia asal atau pentadbir boleh mengedit OPR ini.</div>}

      <Card title={<><span className="step">1</span> Maklumat program</>}>
        <div className="stack">
          <Field label="Jenis">{() => (
            <Segmented value={f.type} onChange={(v: ProgramType) => set('type', v)}
              options={(Object.keys(PROGRAM_TYPE_LABEL) as ProgramType[]).map((t) => ({ value: t, label: PROGRAM_TYPE_LABEL[t] }))} />
          )}</Field>
          <Field label="Nama program / kejohanan / pertandingan" required error={err('name')}>{(fid) => (
            <Input id={fid} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Kejohanan Catur Peringkat Daerah 2026" />
          )}</Field>
          <Field label="Peringkat" required>{() => (
            <div className="chips">
              {PROGRAM_LEVELS.map((l) => (
                <button type="button" key={l} className={`chip ${f.level === l ? 'on' : ''}`} onClick={() => set('level', l)}>{PROGRAM_LEVEL_LABEL[l]}</button>
              ))}
            </div>
          )}</Field>
          <div className="grid g3">
            <Field label="Tarikh mula" required error={err('startDate')}>{(fid) => <Input id={fid} type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />}</Field>
            <Field label="Tarikh tamat" error={err('endDate')} hint="Kosongkan jika sehari">{(fid) => <Input id={fid} type="date" value={f.endDate ?? ''} min={f.startDate} onChange={(e) => set('endDate', e.target.value || undefined)} />}</Field>
            <Field label="Tahap pelibatan (PAJSK)" hint="Ikut garis panduan sekolah">{(fid) => (
              <select id={fid} className="input" value={f.pajskTier ?? ''} onChange={(e) => set('pajskTier', e.target.value ? Number(e.target.value) : undefined)}>
                <option value="">—</option>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>Pelibatan {n}</option>)}
              </select>
            )}</Field>
            <Field label="Masa mula">{(fid) => <Input id={fid} type="time" value={f.startTime ?? ''} onChange={(e) => set('startTime', e.target.value || undefined)} />}</Field>
            <Field label="Masa tamat" error={err('endTime')}>{(fid) => <Input id={fid} type="time" value={f.endTime ?? ''} onChange={(e) => set('endTime', e.target.value || undefined)} />}</Field>
            <Field label="Tempat" required error={err('venue')}>{(fid) => <Input id={fid} value={f.venue} onChange={(e) => set('venue', e.target.value.toUpperCase())} />}</Field>
          </div>
          <div className="grid g3">
            <Field label="Penganjur">{(fid) => <Input id={fid} value={f.organizer ?? ''} onChange={(e) => set('organizer', e.target.value.toUpperCase())} />}</Field>
            <Field label="Komponen berkaitan">{(fid) => (
              <select id={fid} className="input" value={f.component ?? ''} onChange={(e) => { set('component', (e.target.value || undefined) as Component | undefined); set('unitId', undefined); }}>
                <option value="">—</option>{COMPONENTS.map((c) => <option key={c} value={c}>{COMPONENT_META[c].label}</option>)}
              </select>
            )}</Field>
            <Field label="Unit berkaitan">{(fid) => (
              <select id={fid} className="input" value={f.unitId ?? ''} onChange={(e) => set('unitId', e.target.value || undefined)}>
                <option value="">—</option>{d.units.filter((u) => !f.component || u.component === f.component).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            )}</Field>
          </div>
        </div>
      </Card>

      <Card title={<><span className="step">2</span> Murid terlibat</>} actions={<span className="badge">{f.participantIds.length} dipilih</span>}>
        <StudentPicker students={d.students} value={f.participantIds} onChange={(v) => set('participantIds', v)} />
        {unitMembers.length > 0 && (
          <Button variant="ghost" icon="users" onClick={() => set('participantIds', [...new Set([...f.participantIds, ...unitMembers])])}>
            Tambah semua ahli unit ({unitMembers.length})
          </Button>
        )}
        {f.participantIds.length > 0 && <InvolvementPicker f={f} setF={setF} name={(sid) => studentById.get(sid)?.name ?? sid} />}
      </Card>

      <Card title={<><span className="step">3</span> Pencapaian</>} actions={<span className="hint">Pilihan</span>}>
        <ul className="list">
          {f.achievements.map((a, i) => (
            <li key={i}>
              <span className="row">
                <span className="avatar" style={{ background: MEDAL[a.placement] ?? 'var(--brand-soft)', color: MEDAL[a.placement] ? '#fff' : 'var(--brand)' }}>{i + 1}</span>
                <span>
                  <span className="title">{PLACEMENT_LABEL[a.placement].toUpperCase()}</span> <span className="badge">{a.kind === 'individu' ? 'Individu' : 'Berkumpulan'}</span>
                  <small>{[a.category, a.event].filter(Boolean).join(' · ')}</small>
                  <small>{a.studentIds.map((sid) => studentById.get(sid)?.name).join(', ')}</small>
                  {err(`achievements.${i}`) && <small className="field-error">{err(`achievements.${i}`)}</small>}
                </span>
              </span>
              <span className="row">
                <button className="icon-btn" aria-label="Edit" onClick={() => setAch({ index: i, value: { ...a } })}><Icon name="edit" size={16} /></button>
                <button className="icon-btn" aria-label="Padam" onClick={() => set('achievements', f.achievements.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button>
              </span>
            </li>
          ))}
        </ul>
        <Button variant="secondary" icon="plus" className="block" onClick={() => setAch({ index: -1, value: { placement: 'johan', kind: 'individu', category: '', event: '', studentIds: [] } })}>
          Tambah pencapaian
        </Button>
        <p className="hint">Murid yang mencapai keputusan akan dimasukkan sebagai peserta secara automatik dan dipaparkan dalam profil murid.</p>
      </Card>

      <Card title={<><span className="step">4</span> Gambar</>} actions={<span className="badge">{f.photos.length}/{FIELD_LIMITS.programPhotos}</span>}>
        <div className="notice" style={{ marginBottom: 12 }}><Icon name="camera" />Gambar 1–2 dipaparkan dalam OPR; gambar 3–8 dimasukkan ke lampiran. Dipotong automatik ke nisbah 4:3.</div>
        <div className="photo-grid">
          {f.photos.map((p, i) => (
            <div key={p} className="photo-slot filled">
              <Photo path={p} alt={`Gambar ${i + 1}`} />
              <span className="num">{i + 1}{i < 2 ? ' · OPR' : ' · Lampiran'}</span>
              <button type="button" className="icon-btn rm" aria-label="Buang gambar" onClick={() => set('photos', f.photos.filter((x) => x !== p))}><Icon name="x" size={14} /></button>
            </div>
          ))}
          {f.photos.length < FIELD_LIMITS.programPhotos && (
            <button type="button" className="photo-slot" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <span className="spinner" /> : <span><Icon name="camera" size={22} /><br />Tambah gambar</span>}
            </button>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
      </Card>

      <Card title={<><span className="step">5</span> Ulasan & pengesahan</>}>
        <div className="stack">
          <Field label="Ulasan / rumusan" error={err('summary')} count={[(f.summary ?? '').length, FIELD_LIMITS.programSummary]}>
            {(fid) => <Textarea id={fid} rows={4} value={f.summary ?? ''} onChange={(e) => set('summary', e.target.value)} />}
          </Field>
          <div className="grid g2">
            <Field label="Disediakan oleh" required error={err('preparedByName')}>{(fid) => <Input id={fid} value={f.preparedByName} onChange={(e) => set('preparedByName', e.target.value.toUpperCase())} />}</Field>
            <Field label="Jawatan">{(fid) => <Input id={fid} value={f.preparedByTitle ?? ''} onChange={(e) => set('preparedByTitle', e.target.value.toUpperCase())} />}</Field>
          </div>
          <Field label="Guru terlibat">{() => (
            <div className="chips">
              {d.teachers.filter((t) => t.active).map((t) => (
                <button type="button" key={t.id} className={`chip ${f.teacherIds.includes(t.id) ? 'on' : ''}`}
                  onClick={() => set('teacherIds', f.teacherIds.includes(t.id) ? f.teacherIds.filter((x) => x !== t.id) : [...f.teacherIds, t.id])}>{t.name}</button>
              ))}
            </div>
          )}</Field>
        </div>
      </Card>

      <div className="card" style={{ position: 'sticky', bottom: 12, padding: '12px 16px', zIndex: 5 }}>
        <div className="spread">
          <span><strong>{f.participantIds.length} murid · {f.achievements.length} pencapaian · {f.photos.length} gambar</strong></span>
          <div className="row">
            <Button variant="ghost" onClick={() => history.back()}>Batal</Button>
            <Button icon="printer" loading={saving} disabled={uploading || !canEdit} onClick={() => void save()}>Simpan & jana OPR</Button>
          </div>
        </div>
      </div>

      {ach && (
        <Modal title={ach.index === -1 ? 'Tambah pencapaian' : 'Edit pencapaian'} onClose={() => setAch(null)}
          footer={<><Button variant="ghost" onClick={() => setAch(null)}>Batal</Button><Button onClick={saveAchievement}>Simpan</Button></>}>
          <div className="stack">
            <div className="grid g2">
              <Field label="Pencapaian">{(fid) => (
                <select id={fid} className="input" value={ach.value.placement} onChange={(e) => setAch({ ...ach, value: { ...ach.value, placement: e.target.value as AchievementInput['placement'] } })}>
                  {PLACEMENTS.map((p) => <option key={p} value={p}>{PLACEMENT_LABEL[p]}</option>)}
                </select>
              )}</Field>
              <Field label="Jenis">{() => (
                <Segmented value={ach.value.kind} onChange={(kind) => setAch({ ...ach, value: { ...ach.value, kind } })}
                  options={[{ value: 'individu', label: 'Individu' }, { value: 'berkumpulan', label: 'Berkumpulan' }]} />
              )}</Field>
              <Field label="Kategori">{(fid) => <Input id={fid} value={ach.value.category ?? ''} placeholder="BAWAH 15 TAHUN" onChange={(e) => setAch({ ...ach, value: { ...ach.value, category: e.target.value.toUpperCase() } })} />}</Field>
              <Field label="Acara">{(fid) => <Input id={fid} value={ach.value.event ?? ''} placeholder="CATUR INDIVIDU" onChange={(e) => setAch({ ...ach, value: { ...ach.value, event: e.target.value.toUpperCase() } })} />}</Field>
            </div>
            <Field label="Murid">{() => (
              <StudentPicker students={d.students} value={ach.value.studentIds} max={ach.value.kind === 'individu' ? 1 : undefined}
                onChange={(studentIds) => setAch({ ...ach, value: { ...ach.value, studentIds } })} />
            )}</Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

/**
 * Jenis penglibatan PAJSK per murid (KPM 3.1.2). Most participants are jenis I,
 * so this stays folded and only lists the exceptions in its summary.
 */
function InvolvementPicker({ f, setF, name }: {
  f: ProgramInput; setF: (fn: (p: ProgramInput) => ProgramInput) => void; name: (id: string) => string;
}) {
  const placed = new Set(f.achievements.flatMap((a) => a.studentIds));
  const inv = f.involvement ?? {};
  const others = f.participantIds.filter((sid) => !placed.has(sid) && (inv[sid] ?? 1) !== 1).length;
  const setOne = (sid: string, v: Involvement) => setF((p) => {
    const next = { ...(p.involvement ?? {}) };
    if (v === 1) delete next[sid]; else next[sid] = v;
    return { ...p, involvement: Object.keys(next).length ? next : undefined };
  });
  return (
    <details className="kpm-guide">
      <summary>Jenis penglibatan PAJSK{others ? ` · ${others} murid bukan peserta` : ' · semua peserta (I)'}</summary>
      <p className="hint" style={{ margin: '4px 0' }}>{INVOLVEMENTS.map((t) => INVOLVEMENT_LABEL[t]).join(' · ')}. Murid yang mendapat tempat sentiasa dikira I.</p>
      <table className="table compact">
        <tbody>
          {f.participantIds.map((sid) => (
            <tr key={sid}>
              <td>{name(sid)}</td>
              <td>
                <select className="input" value={placed.has(sid) ? 1 : (inv[sid] ?? 1)} disabled={placed.has(sid)}
                  aria-label={`Jenis penglibatan ${name(sid)}`} onChange={(e) => setOne(sid, Number(e.target.value) as Involvement)}>
                  {INVOLVEMENTS.map((t) => <option key={t} value={t}>{INVOLVEMENT_LABEL[t]}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
