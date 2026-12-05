import { useEffect, useMemo, useRef, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import {
  CIVIC_SUGGESTIONS, COMPONENT_META, COMPONENTS, FIELD_LIMITS, KBAT_SUGGESTIONS, PIKEBM_SUGGESTIONS,
} from '../domain/constants';
import { formatDateShort, formatPct, todayISO } from '../domain/format';
import { nextMeetingNo } from '../domain/stats';
import type { MeetingInput, ReportStatus, Student } from '../domain/types';
import { hasErrors, validateMeeting, type Errors } from '../domain/validation';
import { prepareImage } from '../lib/image';
import { navigate } from '../lib/router';
import { Button, Card, Empty, Field, Input, PageHeader, Photo, Progress, Segmented, Spinner, Textarea, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

const SIGNER_KEY = 'kokohub-signers';
type Signers = Pick<MeetingInput, 'preparedByName' | 'preparedByTitle' | 'verifiedByName' | 'verifiedByTitle'>;

function blank(year: number, unitId = ''): MeetingInput {
  let signers: Partial<Signers> = {};
  try { signers = JSON.parse(localStorage.getItem(SIGNER_KEY) ?? '{}') as Signers; } catch { /* ignore */ }
  return {
    year, unitId, meetingNo: 1, date: todayISO(), startTime: '14:30', endTime: '16:00', venue: '',
    civicElement: '', kbatElement: '', pikebm: '', objective: '', activities: ['', '', ''], reflection: '',
    preparedByName: signers.preparedByName ?? '', preparedByTitle: signers.preparedByTitle ?? '',
    verifiedByName: signers.verifiedByName ?? '', verifiedByTitle: signers.verifiedByTitle ?? '',
    photos: [], status: 'dihantar', teacherIds: [], attendance: [],
  };
}

export function MeetingForm({ id, unitId: presetUnit }: { id?: string; unitId?: string }) {
  const { school, year, data, canManageUnit, isStaff, studentById, teacherById, reload, teacherId } = useSchool();
  const d = data!;
  const toast = useToast();
  const draftKey = `kokohub-draft-${school.id}`;
  const [form, setForm] = useState<MeetingInput | null>(null);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Errors<MeetingInput>>({});
  const [saving, setSaving] = useState<ReportStatus | null>(null);
  const [uploading, setUploading] = useState(false);
  const [remember, setRemember] = useState(true);
  const [restored, setRestored] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [view, setView] = useState<'all' | 'in' | 'out'>('all');
  const fileRef = useRef<HTMLInputElement>(null);

  const manageable = d.units.filter((u) => u.active && canManageUnit(u.id));

  // ---- initial load: existing report, saved draft, or blank -------------
  useEffect(() => {
    if (id) {
      repo.getMeeting(id).then((m) => {
        setForm({ ...m, activities: [...m.activities, '', '', ''].slice(0, Math.max(3, m.activities.length)) });
        setMarks(Object.fromEntries(m.attendance.map((a) => [a.studentId, a.present])));
      }).catch((e) => setLoadError(errMsg(e)));
      return;
    }
    const raw = localStorage.getItem(draftKey);
    if (raw) {
      try {
        const saved = JSON.parse(raw) as { form: MeetingInput; marks: Record<string, boolean> };
        const sameUnit = !presetUnit || saved.form.unitId === presetUnit;
        if (sameUnit && saved.form.year === year && canManageUnit(saved.form.unitId)) {
          setForm(saved.form);
          setMarks(saved.marks);
          setRestored(true);
          return;
        }
      } catch { /* ignore corrupt draft */ }
    }
    const first = presetUnit && canManageUnit(presetUnit) ? presetUnit : manageable.length === 1 ? manageable[0]!.id : '';
    const f = blank(year, first);
    if (first) applyUnit(f, first, true);
    else setForm(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // ---- autosave draft (new reports only) --------------------------------
  useEffect(() => {
    if (id || !form) return;
    const t = setTimeout(() => localStorage.setItem(draftKey, JSON.stringify({ form, marks })), 400);
    return () => clearTimeout(t);
  }, [form, marks, id, draftKey]);

  const members = useMemo(() => {
    if (!form?.unitId) return [];
    const unitMs = d.memberships.filter((m) => m.unitId === form.unitId && m.year === form.year);
    const position = new Map(unitMs.map((m) => [m.studentId, m.position]));
    // Members of the unit plus anyone already marked (keeps history intact when editing).
    const ids = new Set([...unitMs.map((m) => m.studentId), ...Object.keys(marks)]);
    const out: Array<{ s: Student; pos?: string }> = [];
    for (const sid of ids) {
      const s = studentById.get(sid);
      if (!s || (s.status !== 'aktif' && !(sid in marks))) continue;
      out.push({ s, pos: position.get(sid) });
    }
    return out.sort((a, b) => a.s.className.localeCompare(b.s.className, 'ms', { numeric: true }) || a.s.name.localeCompare(b.s.name));
  }, [form?.unitId, form?.year, d.memberships, studentById, marks]);

  if (loadError) return <Empty icon="alert" title="Laporan tidak dapat dibuka">{loadError}</Empty>;
  if (!form) return <Spinner />;
  if (!manageable.length && !id) {
    return (
      <>
        <PageHeader title="Isi Laporan Perjumpaan" />
        <Empty icon="unit" title="Anda belum ditetapkan sebagai guru penasihat mana-mana unit">
          Minta setiausaha kokurikulum menetapkan unit anda di Profil Unit → Guru Penasihat.
        </Empty>
      </>
    );
  }
  if (id && !canManageUnit(form.unitId)) {
    return <Empty icon="shield" title="Anda tiada kebenaran mengedit laporan ini"><a href={`#/laporan/${id}/cetak`}>Lihat PDF</a></Empty>;
  }

  function applyUnit(base: MeetingInput, unitId: string, initial = false) {
    const unitMembers = d.memberships.filter((m) => m.unitId === unitId && m.year === base.year)
      .filter((m) => studentById.get(m.studentId)?.status === 'aktif');
    const advisors = d.advisors.filter((a) => a.unitId === unitId).map((a) => a.teacherId);
    const unit = d.units.find((u) => u.id === unitId);
    const me = teacherId ? teacherById.get(teacherId) : undefined;
    setForm({
      ...base,
      unitId,
      meetingNo: nextMeetingNo(d.meetings, unitId, base.year),
      teacherIds: advisors,
      preparedByName: base.preparedByName || me?.name || '',
      preparedByTitle: base.preparedByTitle || (unit ? `GURU PENASIHAT ${unit.name}` : ''),
    });
    setMarks(Object.fromEntries(unitMembers.map((m) => [m.studentId, true])));
    if (!initial) setErrors({});
  }

  const set = <K extends keyof MeetingInput>(k: K, v: MeetingInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const present = members.filter((x) => marks[x.s.id]).length;
  const pct = members.length ? (present / members.length) * 100 : null;
  const classes = [...new Set(members.map((x) => x.s.className))];
  const shown = members.filter((x) =>
    (!cls || x.s.className === cls)
    && (!q || x.s.name.includes(q.toUpperCase()))
    && (view === 'all' || (view === 'in') === !!marks[x.s.id]));
  const grouped = classes.map((c) => [c, shown.filter((x) => x.s.className === c)] as const).filter(([, xs]) => xs.length);
  const existingNos = d.meetings.filter((m) => m.unitId === form.unitId && m.year === form.year && m.id !== form.id).map((m) => m.meetingNo);
  const unit = d.units.find((u) => u.id === form.unitId);
  const currentInput = (): MeetingInput => ({
    ...form, attendance: members.map((x) => ({ studentId: x.s.id, present: !!marks[x.s.id] })),
  });
  const liveErrors = validateMeeting({ ...currentInput(), status: 'dihantar' }, existingNos);

  async function save(status: ReportStatus) {
    const input = { ...currentInput(), status };
    const errs = validateMeeting(input, existingNos);
    setErrors(errs);
    if (hasErrors(errs)) {
      toast('err', 'Sila lengkapkan medan yang ditanda.');
      document.querySelector('.has-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSaving(status);
    try {
      const newId = await repo.saveMeeting(school.id, input);
      if (remember) {
        localStorage.setItem(SIGNER_KEY, JSON.stringify({
          preparedByName: input.preparedByName, preparedByTitle: input.preparedByTitle,
          verifiedByName: input.verifiedByName, verifiedByTitle: input.verifiedByTitle,
        }));
      }
      if (!id) localStorage.removeItem(draftKey);
      await reload('meetings', 'attendance');
      toast('ok', status === 'draf' ? 'Draf disimpan.' : 'Laporan disimpan. PDF sedia dicetak.');
      navigate(status === 'draf' ? '/laporan' : `/laporan/${newId}/cetak`);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setSaving(null);
    }
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = FIELD_LIMITS.meetingPhotos - form!.photos.length;
    setUploading(true);
    try {
      const paths: string[] = [];
      for (const f of [...files].slice(0, room)) {
        const blob = await prepareImage(f);
        paths.push(await repo.uploadImage(school.id, 'meetings', blob));
      }
      set('photos', [...form!.photos, ...paths]);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function resetForm() {
    if (!confirm('Kosongkan borang? Draf yang belum disimpan akan hilang.')) return;
    localStorage.removeItem(draftKey);
    setRestored(false);
    const f = blank(year);
    if (manageable.length === 1) applyUnit(f, manageable[0]!.id);
    else { setForm(f); setMarks({}); }
  }

  const err = (k: string) => errors[k];
  const checklist: Array<[string, boolean]> = [
    ['Unit & tarikh', !!form.unitId && !liveErrors.date && !liveErrors.meetingNo],
    ['Kehadiran ditanda', members.length > 0],
    ['Objektif & aktiviti', !liveErrors.objective && !liveErrors.activities],
    ['Refleksi', !liveErrors.reflection],
    ['Pengesahan', !liveErrors.preparedByName && !liveErrors.preparedByTitle && !liveErrors.verifiedByName],
  ];

  return (
    <div className="stack">
      <PageHeader title={id ? `Edit Laporan · Kali ke-${form.meetingNo}` : 'Isi Laporan Perjumpaan'}
        subtitle="Rekod kehadiran & aktiviti — PDF berformat rasmi dijana serta-merta" />
      {restored && (
        <div className="notice"><Icon name="refresh" />Draf terdahulu dipulihkan secara automatik.
          <button className="btn btn-ghost" style={{ marginLeft: 'auto', padding: '2px 8px' }} onClick={resetForm}>Mula baharu</button></div>
      )}
      <div className="form-layout">
        <div className="stack">
          <Card title={<><span className="step">1</span> Maklumat perjumpaan</>}>
            <div className="grid g2">
              <Field label="Unit" required error={err('unitId')}>{(fid) => (
                <select id={fid} className="input" value={form.unitId} disabled={!!id}
                  onChange={(e) => applyUnit(form, e.target.value)}>
                  <option value="">— Pilih unit —</option>
                  {COMPONENTS.map((c) => {
                    const us = manageable.filter((u) => u.component === c);
                    return us.length ? (
                      <optgroup key={c} label={COMPONENT_META[c].label}>
                        {us.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </optgroup>
                    ) : null;
                  })}
                </select>
              )}</Field>
              <Field label="Kali perjumpaan" required error={err('meetingNo')} hint="Dicadangkan secara automatik">{(fid) => (
                <Input id={fid} type="number" min={1} max={60} value={form.meetingNo} onChange={(e) => set('meetingNo', Number(e.target.value))} />
              )}</Field>
              <Field label="Tarikh" required error={err('date')}>{(fid) => <Input id={fid} type="date" value={form.date} max={todayISO()} onChange={(e) => set('date', e.target.value)} />}</Field>
              <div className="grid g2">
                <Field label="Masa mula">{(fid) => <Input id={fid} type="time" value={form.startTime ?? ''} onChange={(e) => set('startTime', e.target.value)} />}</Field>
                <Field label="Masa tamat" error={err('endTime')}>{(fid) => <Input id={fid} type="time" value={form.endTime ?? ''} onChange={(e) => set('endTime', e.target.value)} />}</Field>
              </div>
              <Field label="Tempat">{(fid) => <Input id={fid} value={form.venue ?? ''} maxLength={120} placeholder="Dataran sekolah" onChange={(e) => set('venue', e.target.value.toUpperCase())} />}</Field>
              <Field label="Guru bertugas" hint="Klik untuk pilih">{() => (
                <div className="chips">
                  {d.teachers.filter((t) => t.active && (form.teacherIds.includes(t.id) || d.advisors.some((a) => a.unitId === form.unitId && a.teacherId === t.id))).map((t) => (
                    <button type="button" key={t.id} className={`chip ${form.teacherIds.includes(t.id) ? 'on' : ''}`}
                      onClick={() => set('teacherIds', form.teacherIds.includes(t.id) ? form.teacherIds.filter((x) => x !== t.id) : [...form.teacherIds, t.id])}>{t.name}</button>
                  ))}
                  {!form.unitId && <span className="hint">Pilih unit dahulu</span>}
                </div>
              )}</Field>
            </div>
          </Card>

          <Card title={<><span className="step">2</span> Kehadiran murid</>} actions={<span className="badge">{members.length} ahli</span>}>
            {!form.unitId ? <Empty icon="users" title="Pilih unit untuk memaparkan senarai ahli" /> : members.length === 0 ? (
              <Empty icon="users" title="Unit ini belum mempunyai ahli">Tambah ahli melalui Urus Murid atau import senarai murid.</Empty>
            ) : (
              <>
                <div className="att-toolbar">
                  <Input placeholder="Cari nama murid…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari murid" />
                  <select className="input" style={{ maxWidth: 170 }} value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Tapis kelas">
                    <option value="">Semua kelas</option>{classes.map((c) => <option key={c}>{c}</option>)}
                  </select>
                  <Segmented value={view} onChange={setView} options={[{ value: 'all', label: 'Semua' }, { value: 'in', label: 'Hadir' }, { value: 'out', label: 'Tidak' }]} />
                  <Button variant="secondary" icon="check" onClick={() => setMarks(Object.fromEntries(members.map((x) => [x.s.id, true])))}>Tanda semua</Button>
                  <Button variant="ghost" icon="x" onClick={() => setMarks(Object.fromEntries(members.map((x) => [x.s.id, false])))}>Kosongkan</Button>
                </div>
                <div className="att-list">
                  {grouped.map(([c, xs]) => {
                    const inC = members.filter((x) => x.s.className === c);
                    const presentC = inC.filter((x) => marks[x.s.id]).length;
                    return (
                      <div key={c}>
                        <div className="att-class">
                          <span>{c}</span>
                          <span>{presentC}/{inC.length} · <button type="button" onClick={() => setMarks((mk) => ({ ...mk, ...Object.fromEntries(inC.map((x) => [x.s.id, true])) }))}>Tanda kelas</button></span>
                        </div>
                        {xs.map((x) => (
                          <label key={x.s.id} className={`att-row ${marks[x.s.id] ? '' : 'absent'}`}>
                            <input type="checkbox" checked={!!marks[x.s.id]} onChange={(e) => setMarks((mk) => ({ ...mk, [x.s.id]: e.target.checked }))} />
                            <span>{x.s.name}</span>
                            {x.pos && x.pos !== 'Ahli' && <span className="badge pos">{x.pos}</span>}
                          </label>
                        ))}
                      </div>
                    );
                  })}
                  {!grouped.length && <Empty title="Tiada murid sepadan dengan tapisan" />}
                </div>
                <div className="att-summary">
                  <div><small className="muted">HADIR</small><br /><strong>{present} / {members.length}</strong></div>
                  <Progress value={pct} color={pct !== null && pct < school.lowAttendanceThreshold ? 'var(--warn)' : undefined} />
                  <strong>{formatPct(pct)}</strong>
                </div>
              </>
            )}
          </Card>

          <Card title={<><span className="step">3</span> Pengisian aktiviti</>}>
            <div className="stack">
              <div className="grid g3">
                <Field label="Elemen Pendidikan Sivik">{(fid) => <><Input id={fid} list="civic" value={form.civicElement ?? ''} onChange={(e) => set('civicElement', e.target.value.toUpperCase())} placeholder="Pilih atau taip" /><datalist id="civic">{CIVIC_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist></>}</Field>
                <Field label="Elemen KBAT">{(fid) => <><Input id={fid} list="kbat" value={form.kbatElement ?? ''} onChange={(e) => set('kbatElement', e.target.value.toUpperCase())} placeholder="Pilih atau taip" /><datalist id="kbat">{KBAT_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist></>}</Field>
                <Field label="Sisipan PIKeBM">{(fid) => <><Input id={fid} list="pikebm" value={form.pikebm ?? ''} onChange={(e) => set('pikebm', e.target.value.toUpperCase())} placeholder="Pilih atau taip" /><datalist id="pikebm">{PIKEBM_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist></>}</Field>
              </div>
              <Field label="Aktiviti utama / objektif" required error={err('objective')} count={[form.objective.length, FIELD_LIMITS.objective]}>
                {(fid) => <Input id={fid} value={form.objective} maxLength={FIELD_LIMITS.objective + 20} onChange={(e) => set('objective', e.target.value)} placeholder="Latihan Ikatan dan Simpulan Asas" />}
              </Field>
              {form.activities.map((a, i) => (
                <Field key={i} label={`Aktiviti ${i + 1}`} error={err(`activities.${i}`) ?? (i === 0 ? err('activities') : undefined)} count={[a.length, FIELD_LIMITS.activity]}>
                  {(fid) => (
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <Input id={fid} value={a} onChange={(e) => set('activities', form.activities.map((x, j) => (j === i ? e.target.value : x)))} />
                      {i >= 3 && <button type="button" className="icon-btn" aria-label="Buang aktiviti" onClick={() => set('activities', form.activities.filter((_, j) => j !== i))}><Icon name="trash" /></button>}
                    </div>
                  )}
                </Field>
              ))}
              {form.activities.length < FIELD_LIMITS.maxActivities && (
                <Button variant="ghost" icon="plus" onClick={() => set('activities', [...form.activities, ''])}>Tambah aktiviti</Button>
              )}
              <Field label="Refleksi / rumusan / impak" required error={err('reflection')} count={[form.reflection.length, FIELD_LIMITS.reflection]}>
                {(fid) => <Textarea id={fid} value={form.reflection} onChange={(e) => set('reflection', e.target.value)} rows={4} />}
              </Field>
            </div>
          </Card>

          <Card title={<><span className="step">4</span> Pengesahan & gambar</>}>
            <div className="stack">
              <div className="grid g2">
                <Field label="Disediakan oleh" required error={err('preparedByName')}>{(fid) => <Input id={fid} value={form.preparedByName} onChange={(e) => set('preparedByName', e.target.value.toUpperCase())} />}</Field>
                <Field label="Jawatan" required error={err('preparedByTitle')}>{(fid) => <Input id={fid} value={form.preparedByTitle} onChange={(e) => set('preparedByTitle', e.target.value.toUpperCase())} />}</Field>
                <Field label="Disemak oleh" required error={err('verifiedByName')}>{(fid) => <Input id={fid} value={form.verifiedByName ?? ''} onChange={(e) => set('verifiedByName', e.target.value.toUpperCase())} />}</Field>
                <Field label="Jawatan penyemak">{(fid) => <Input id={fid} value={form.verifiedByTitle ?? ''} onChange={(e) => set('verifiedByTitle', e.target.value.toUpperCase())} placeholder="PENOLONG KANAN KOKURIKULUM" />}</Field>
              </div>
              <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Ingat maklumat penyedia & penyemak pada peranti ini</label>
              <div>
                <div className="spread" style={{ marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>Gambar aktiviti ({form.photos.length}/{FIELD_LIMITS.meetingPhotos})</strong>
                  <span className="hint">Dipotong automatik ke nisbah 4:3 & dimampatkan</span>
                </div>
                <div className="photo-grid">
                  {form.photos.map((p, i) => (
                    <div key={p} className="photo-slot filled">
                      <Photo path={p} alt={`Gambar aktiviti ${i + 1}`} />
                      <span className="num">{i + 1}</span>
                      <button type="button" className="icon-btn rm" aria-label="Buang gambar" onClick={() => set('photos', form.photos.filter((x) => x !== p))}><Icon name="x" size={14} /></button>
                    </div>
                  ))}
                  {form.photos.length < FIELD_LIMITS.meetingPhotos && (
                    <button type="button" className="photo-slot" onClick={() => fileRef.current?.click()} disabled={uploading}>
                      {uploading ? <span className="spinner" /> : <span><Icon name="camera" size={22} /><br />Tambah gambar</span>}
                    </button>
                  )}
                </div>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
              </div>
            </div>
          </Card>
        </div>

        <aside className="stack">
          <Card title="Ringkasan laporan" icon="file">
            <ul className="list">
              <li><small>Unit</small><strong>{unit?.name ?? '—'}</strong></li>
              <li><small>Perjumpaan</small><strong>Kali ke-{form.meetingNo}</strong></li>
              <li><small>Tarikh</small><strong>{formatDateShort(form.date)}</strong></li>
              <li><small>Kehadiran</small><strong>{present}/{members.length} ({formatPct(pct, 0)})</strong></li>
              <li><small>Guru</small><strong>{form.teacherIds.length} orang</strong></li>
            </ul>
            <ul className="list" style={{ marginTop: 8 }}>
              {checklist.map(([label, ok]) => (
                <li key={label} style={{ padding: '5px 0' }}><span className="row" style={{ gap: 6 }}>
                  <span className={`tick ${ok ? '' : 'no'}`} style={{ width: 18, height: 18 }}>{ok && <Icon name="check" size={12} />}</span>{label}</span></li>
              ))}
            </ul>
            <div className="stack" style={{ gap: 8, marginTop: 12 }}>
              <Button icon="printer" className="block" loading={saving === 'dihantar' || saving === 'disahkan'} disabled={!!saving || uploading}
                onClick={() => void save(isStaff && form.status === 'disahkan' ? 'disahkan' : 'dihantar')}>Simpan & jana PDF</Button>
              {isStaff && id && form.status !== 'disahkan' && (
                <Button variant="secondary" icon="shield" className="block" disabled={!!saving} onClick={() => void save('disahkan')}>Sahkan laporan</Button>
              )}
              {(!id || form.status === 'draf') && (
                <Button variant="secondary" className="block" loading={saving === 'draf'} disabled={!!saving || uploading} onClick={() => void save('draf')}>Simpan sebagai draf</Button>
              )}
              {!id && <Button variant="ghost" icon="refresh" className="block" onClick={resetForm}>Kosongkan borang</Button>}
              {!id && <p className="hint" style={{ margin: 0, textAlign: 'center' }}>Borang disimpan automatik pada peranti ini.</p>}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
