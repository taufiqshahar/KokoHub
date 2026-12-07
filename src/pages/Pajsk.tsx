import { useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META, PLACEMENTS, PLACEMENT_LABEL, PROGRAM_LEVELS, PROGRAM_LEVEL_LABEL } from '../domain/constants';
import { formatDateShort } from '../domain/format';
import {
  PAJSK_COMPONENTS, PAJSK_ELEMENTS, PAJSK_ELEMENT_LABEL, cloneRubric, componentMax, gradeDistribution, validateRubric,
  type PajskComponent, type PajskResult, type PajskRubric,
} from '../domain/pajsk';
import { downloadCsv } from '../lib/csv';
import { usePajsk } from '../lib/usePajsk';
import { Badge, Button, Card, Empty, Input, LinkButton, PageHeader, Segmented, Select, Spinner, Tabs, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

type Tab = 'murid' | 'unit' | 'rubrik';
type Pajsk = ReturnType<typeof usePajsk>;

const GRADE_COLOR: Record<string, string> = { A: '#047857', B: '#0f766e', C: '#b45309', D: '#c2410c', E: '#b91c1c', TL: '#64748b' };
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** PAJSK co-curricular scores: per-student results, advisor assessment and the school's rubric. */
export function Pajsk({ initialTab }: { initialTab?: string }) {
  const { year, isStaff } = useSchool();
  const pajsk = usePajsk();
  const [tab, setTab] = useState<Tab>(initialTab === 'unit' || initialTab === 'rubrik' ? initialTab : 'murid');

  if (pajsk.error) return <Empty icon="alert" title="Gagal memuatkan PAJSK">{pajsk.error}</Empty>;
  if (!pajsk.rubric || !pajsk.results) return <Spinner />;
  const { rubric } = pajsk;

  return (
    <div className="stack">
      <PageHeader title={`PAJSK Kokurikulum ${year}`}
        subtitle="Markah dikira automatik daripada keahlian, kehadiran dan OPR; guru penasihat hanya menilai komitmen dan sumbangan" />

      {!rubric.confirmed && (
        <div className="notice warn" role="status">
          <Icon name="alert" />
          <span>
            <b>Markah ini masih DRAF.</b>{' '}
            {rubric.source === 'lalai' ? 'Sekolah menggunakan rubrik lalai yang belum disemak.'
              : rubric.source === 'tahun-lepas' ? `Rubrik disalin daripada tahun ${rubric.fromYear} dan belum disahkan untuk ${year}.`
                : 'Rubrik tahun ini telah diubah dan belum disahkan.'}{' '}
            {isStaff ? <>Semak jadual markah dengan Garis Panduan PAJSK terkini, kemudian <button type="button" className="link" onClick={() => setTab('rubrik')}>sahkan rubrik</button>.</>
              : 'Maklumkan PK Kokurikulum untuk mengesahkan rubrik.'}{' '}
            Slip yang dicetak akan bertanda DRAF.
          </span>
        </div>
      )}

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { value: 'murid', label: 'Markah murid' },
        { value: 'unit', label: 'Penilaian unit' },
        { value: 'rubrik', label: isStaff ? 'Rubrik markah' : 'Rubrik (lihat)' },
      ]} />
      {tab === 'murid' && <StudentResults pajsk={pajsk} />}
      {tab === 'unit' && <UnitAssessment pajsk={pajsk} />}
      {tab === 'rubrik' && <RubricEditor pajsk={pajsk} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab 1: per-student results
// ---------------------------------------------------------------------------
function StudentResults({ pajsk }: { pajsk: Pajsk }) {
  const { data, year, studentById } = useSchool();
  const results = pajsk.results!;
  const rubric = pajsk.rubric!.rubric;
  const max = componentMax(rubric);
  const [klass, setKlass] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'semua' | 'jurang'>('semua');

  const classes = useMemo(() => [...new Set(data!.students.filter((s) => s.status === 'aktif').map((s) => s.className))]
    .sort((a, b) => a.localeCompare(b, 'ms', { numeric: true })), [data]);

  const rows = useMemo(() => {
    const t = q.trim().toUpperCase();
    return [...results.values()]
      .map((r) => ({ r, s: studentById.get(r.studentId)! }))
      .filter(({ r, s }) => s && (!klass || s.className === klass) && (!t || s.name.includes(t))
        && (view === 'semua' || r.gaps.some((g) => g.includes('belum dinilai'))))
      .sort((a, b) => a.s.className.localeCompare(b.s.className, 'ms', { numeric: true }) || a.s.name.localeCompare(b.s.name));
  }, [results, studentById, klass, q, view]);

  const scored = rows.filter(({ r }) => r.grade !== 'TL');
  const avg = scored.length ? scored.reduce((s, { r }) => s + r.final, 0) / scored.length : 0;
  const pending = rows.filter(({ r }) => r.gaps.some((g) => g.includes('belum dinilai'))).length;
  const dist = gradeDistribution(rubric, rows.map(({ r }) => r));

  function exportCsv() {
    downloadCsv(`pajsk-${year}${klass ? `-${klass.replace(/\s+/g, '-').toLowerCase()}` : ''}.csv`,
      ['Nama', 'Kelas', ...PAJSK_COMPONENTS.flatMap((c) => PAJSK_ELEMENTS.map((e) => `${c} ${PAJSK_ELEMENT_LABEL[e]}`).concat(`${c} Jumlah`)),
        `Purata (/${max})`, 'Markah (/100)', 'Gred', 'Catatan'],
      rows.map(({ r, s }) => [
        s.name, s.className,
        ...PAJSK_COMPONENTS.flatMap((c): Array<number | string> => {
          const x = r.components[c];
          return x ? [...PAJSK_ELEMENTS.map((e) => x.marks[e]), x.total] : [...PAJSK_ELEMENTS.map(() => ''), ''];
        }),
        r.average, r.final, r.grade, r.gaps.join('; '),
      ]));
  }

  return (
    <>
      <div className="grid g4">
        <div className="card stat hero"><div className="ico"><Icon name="award" /></div><div><small>Purata markah</small><strong>{avg.toFixed(1)}</strong><span className="sub">daripada 100 · {scored.length} murid</span></div></div>
        {dist.filter((d) => d.grade === 'A' || d.grade === 'TL').map((d) => (
          <div key={d.grade} className="card stat"><div className="ico"><Icon name={d.grade === 'A' ? 'trophy' : 'alert'} /></div><div>
            <small>{d.grade === 'TL' ? 'Tidak laksana (TL)' : `Gred ${d.grade}`}</small><strong>{d.count}</strong>
            <span className="sub">{d.grade === 'TL' ? 'tiada penglibatan PAJSK' : 'murid'}</span></div></div>
        ))}
        <div className="card stat"><div className="ico"><Icon name="edit" /></div><div><small>Belum dinilai</small><strong>{pending}</strong><span className="sub">komitmen / sumbangan</span></div></div>
      </div>

      <Card title="Taburan gred" icon="list">
        <div className="grade-dist">
          {dist.map((d) => (
            <div key={d.grade} className="grade-bar" style={{ ['--g' as string]: GRADE_COLOR[d.grade] ?? '#475569' }}>
              <span className="g">{d.grade}</span>
              <span className="bar"><span style={{ width: `${rows.length ? (d.count / rows.length) * 100 : 0}%` }} /></span>
              <span className="n">{d.count}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Markah murid" icon="users" pad={false}
        actions={<div className="row">
          <Button variant="secondary" icon="file" onClick={exportCsv} disabled={!rows.length}>Eksport CSV</Button>
          <LinkButton href={`#/pajsk/cetak?kelas=${encodeURIComponent(klass)}`} variant="primary" icon="printer">
            {klass ? `Cetak slip ${klass}` : 'Cetak semua slip'}
          </LinkButton>
        </div>}>
        <div className="row filters" style={{ padding: '12px' }}>
          <Select value={klass} onChange={(e) => setKlass(e.target.value)} aria-label="Tapis kelas">
            <option value="">Semua kelas</option>
            {classes.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Input placeholder="Cari nama…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari nama murid" style={{ maxWidth: 240 }} />
          <Segmented value={view} onChange={setView} label="Tapis status" options={[
            { value: 'semua', label: 'Semua' }, { value: 'jurang', label: 'Belum dinilai' },
          ]} />
        </div>
        {rows.length ? (
          <div className="table-wrap">
            <table className="table pajsk-table">
              <thead><tr>
                <th>Nama</th><th>Kelas</th>
                {PAJSK_COMPONENTS.map((c) => <th key={c} className="num">{c} <small>/{max}</small></th>)}
                <th className="num">Purata</th><th className="num">Markah</th><th>Gred</th><th />
              </tr></thead>
              <tbody>
                {rows.map(({ r, s }) => <ResultRow key={r.studentId} r={r} name={s.name} className={s.className} />)}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="users" title="Tiada murid">Tiada murid aktif yang sepadan dengan tapisan.</Empty>}
      </Card>
    </>
  );
}

function ResultRow({ r, name, className }: { r: PajskResult; name: string; className: string }) {
  const gaps = r.gaps.filter((g) => g.includes('belum dinilai'));
  return (
    <tr>
      <td><a href={`#/profil-murid?id=${r.studentId}`}>{name}</a></td>
      <td>{className}</td>
      {PAJSK_COMPONENTS.map((c) => {
        const x = r.components[c];
        return <td key={c} className={`num ${r.counted.includes(c) ? 'counted' : 'dim'}`} title={x ? PAJSK_ELEMENTS.map((e) => `${PAJSK_ELEMENT_LABEL[e]}: ${x.marks[e]}`).join('\n') : 'Tiada penglibatan'}>
          {x ? x.total : '–'}
        </td>;
      })}
      <td className="num">{fmt(r.average)}</td>
      <td className="num"><b>{fmt(r.final)}</b></td>
      <td><Badge color={GRADE_COLOR[r.grade] ?? '#475569'}>{r.grade}</Badge></td>
      <td className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        {gaps.length > 0 && <span className="badge warn" title={gaps.join('\n')}>{gaps.length} belum dinilai</span>}
        <a className="icon-btn" href={`#/pajsk/cetak?murid=${r.studentId}`} title="Cetak slip" aria-label={`Cetak slip ${name}`}><Icon name="printer" size={16} /></a>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Tab 2: advisor assessment grid for one unit
// ---------------------------------------------------------------------------
type Draft = Record<string, { komitmen: string; sumbangan: string }>;

function UnitAssessment({ pajsk }: { pajsk: Pajsk }) {
  const { data, school, year, isStaff, myUnitIds, canManageUnit, studentById } = useSchool();
  const toast = useToast();
  const rubric = pajsk.rubric!.rubric;
  const units = useMemo(() => data!.units
    .filter((u) => u.active && u.component !== 'RS' && (isStaff || myUnitIds.has(u.id)))
    .sort((a, b) => PAJSK_COMPONENTS.indexOf(a.component as PajskComponent) - PAJSK_COMPONENTS.indexOf(b.component as PajskComponent) || a.name.localeCompare(b.name)),
  [data, isStaff, myUnitIds]);
  const [unitId, setUnitId] = useState(() => units.find((u) => myUnitIds.has(u.id))?.id ?? units[0]?.id ?? '');
  const unit = units.find((u) => u.id === unitId);
  const comp = unit?.component as PajskComponent | undefined;

  const members = useMemo(() => data!.memberships
    .filter((m) => m.unitId === unitId && m.year === year)
    .map((m) => ({ m, s: studentById.get(m.studentId) }))
    .filter((x): x is { m: typeof x.m; s: NonNullable<typeof x.s> } => !!x.s && x.s.status === 'aktif')
    .sort((a, b) => a.s.className.localeCompare(b.s.className, 'ms', { numeric: true }) || a.s.name.localeCompare(b.s.name)),
  [data, unitId, year, studentById]);

  const saved = useMemo(() => {
    const map = new Map<string, { komitmen?: number; sumbangan?: number }>();
    for (const a of pajsk.assessments ?? []) if (a.component === comp) map.set(a.studentId, a);
    return map;
  }, [pajsk.assessments, comp]);

  const initial = useMemo<Draft>(() => Object.fromEntries(members.map(({ s }) => [s.id, {
    komitmen: saved.get(s.id)?.komitmen?.toString() ?? '', sumbangan: saved.get(s.id)?.sumbangan?.toString() ?? '',
  }])), [members, saved]);
  const [draft, setDraft] = useState<Draft>(initial);
  useEffect(() => setDraft(initial), [initial]);
  const [busy, setBusy] = useState(false);

  if (!units.length) {
    return <Card><Empty icon="unit" title="Tiada unit untuk dinilai">{isStaff ? 'Tiada unit PBB, KP atau SP yang aktif.' : 'Anda belum dilantik sebagai guru penasihat mana-mana unit tahun ini.'}</Empty></Card>;
  }

  const editable = !!unit && canManageUnit(unit.id);
  const parse = (v: string, max: number): number | undefined | 'bad' => {
    if (v.trim() === '') return undefined;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : 'bad';
  };
  const dirty = members.filter(({ s }) => draft[s.id] && (draft[s.id]!.komitmen !== initial[s.id]!.komitmen || draft[s.id]!.sumbangan !== initial[s.id]!.sumbangan));
  const invalid = members.filter(({ s }) => draft[s.id] && (parse(draft[s.id]!.komitmen, rubric.max.komitmen) === 'bad' || parse(draft[s.id]!.sumbangan, rubric.max.sumbangan) === 'bad'));
  const blanks = members.filter(({ s }) => draft[s.id] && (draft[s.id]!.komitmen === '' || draft[s.id]!.sumbangan === '')).length;

  async function save() {
    if (!comp) return;
    if (invalid.length) { toast('err', `Semak markah ${invalid[0]!.s.name}: komitmen 0–${rubric.max.komitmen}, sumbangan 0–${rubric.max.sumbangan}.`); return; }
    setBusy(true);
    try {
      const n = await repo.savePajskAssessments(school.id, year, dirty.map(({ s }) => ({
        studentId: s.id, component: comp, note: '',
        komitmen: parse(draft[s.id]!.komitmen, rubric.max.komitmen) as number | undefined,
        sumbangan: parse(draft[s.id]!.sumbangan, rubric.max.sumbangan) as number | undefined,
      })));
      await pajsk.reload();
      toast('ok', `Penilaian ${n} murid disimpan.`);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={unit ? `${unit.name} · ${COMPONENT_META[unit.component].label}` : 'Penilaian unit'} icon="edit" pad={false}
      actions={<div className="row">
        <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} aria-label="Pilih unit">
          {units.map((u) => <option key={u.id} value={u.id}>{u.component} · {u.name}</option>)}
        </Select>
        {editable && <Button icon="check" loading={busy} disabled={!dirty.length} onClick={() => void save()}>Simpan{dirty.length ? ` (${dirty.length})` : ''}</Button>}
      </div>}>
      <div style={{ padding: '10px 12px 0' }}>
        <p className="hint" style={{ margin: 0 }}>
          Jawatan, peringkat, kehadiran dan pencapaian diisi automatik daripada rekod. Isi <b>komitmen</b> (0–{rubric.max.komitmen}) dan <b>sumbangan</b> (0–{rubric.max.sumbangan}); kosongkan jika belum dinilai.
          {blanks > 0 && <> <span className="badge warn">{blanks} belum lengkap</span></>}
        </p>
      </div>
      {members.length ? (
        <div className="table-wrap">
          <table className="table pajsk-grid">
            <thead><tr>
              <th>Nama</th><th>Kelas</th><th>Jawatan</th>
              <th className="num">Jaw.<br /><small>/{rubric.max.jawatan}</small></th>
              <th className="num">Peringkat<br /><small>/{rubric.max.peringkat}</small></th>
              <th className="num">Kehadiran<br /><small>/{rubric.max.kehadiran}</small></th>
              <th className="num">Pencapaian<br /><small>/{rubric.max.pencapaian}</small></th>
              <th className="num">Komitmen<br /><small>/{rubric.max.komitmen}</small></th>
              <th className="num">Sumbangan<br /><small>/{rubric.max.sumbangan}</small></th>
              <th className="num">Jumlah<br /><small>/{componentMax(rubric)}</small></th>
            </tr></thead>
            <tbody>
              {members.map(({ m, s }) => {
                const x = comp ? pajsk.results!.get(s.id)?.components[comp] : undefined;
                const d = draft[s.id] ?? { komitmen: '', sumbangan: '' };
                const k = parse(d.komitmen, rubric.max.komitmen);
                const su = parse(d.sumbangan, rubric.max.sumbangan);
                const auto = x ? x.total - x.marks.komitmen - x.marks.sumbangan : 0;
                const total = auto + (typeof k === 'number' ? k : 0) + (typeof su === 'number' ? su : 0);
                const set = (field: 'komitmen' | 'sumbangan', v: string) => setDraft((p) => ({ ...p, [s.id]: { ...d, [field]: v.replace(/[^\d]/g, '').slice(0, 2) } }));
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td><td>{s.className}</td><td><small>{m.position}</small></td>
                    <td className="num">{x?.marks.jawatan ?? 0}</td>
                    <td className="num" title={x?.evidence.level?.programName ?? 'Peringkat sekolah (ahli)'}>
                      {x?.marks.peringkat ?? 0} <small className="muted">{x?.evidence.level ? PROGRAM_LEVEL_LABEL[x.evidence.level.level] : ''}</small>
                    </td>
                    <td className="num" title={`${x?.evidence.present ?? 0}/${x?.evidence.meetings ?? 0} perjumpaan`}>
                      {x?.marks.kehadiran ?? 0} <small className="muted">{x?.evidence.present ?? 0}/{x?.evidence.meetings ?? 0}</small>
                    </td>
                    <td className="num" title={x?.evidence.achievement ? `${PLACEMENT_LABEL[x.evidence.achievement.placement]} · ${x.evidence.achievement.programName}` : 'Tiada pencapaian direkodkan'}>
                      {x?.marks.pencapaian ?? 0}
                    </td>
                    {(['komitmen', 'sumbangan'] as const).map((f) => (
                      <td key={f} className="num">
                        <input className={`input mark ${(f === 'komitmen' ? k : su) === 'bad' ? 'bad' : ''}`} inputMode="numeric" value={d[f]} disabled={!editable}
                          aria-label={`${f} ${s.name}`} placeholder="–" onChange={(e) => set(f, e.target.value)} />
                      </td>
                    ))}
                    <td className="num"><b>{total}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <Empty icon="users" title="Tiada ahli">Unit ini tiada ahli aktif bagi tahun {year}.</Empty>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab 3: rubric editor (staff) / viewer (teachers)
// ---------------------------------------------------------------------------
function RubricEditor({ pajsk }: { pajsk: Pajsk }) {
  const { school, year, isStaff } = useSchool();
  const toast = useToast();
  const info = pajsk.rubric!;
  const [draft, setDraft] = useState<PajskRubric>(() => cloneRubric(info.rubric));
  useEffect(() => setDraft(cloneRubric(info.rubric)), [info.rubric]);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const ro = !isStaff;
  const errors = validateRubric(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(info.rubric);
  const upd = (fn: (r: PajskRubric) => void) => setDraft((p) => { const n = cloneRubric(p); fn(n); return n; });

  async function save(confirm: boolean) {
    if (errors.length) { toast('err', errors[0]!); return; }
    setBusy(true);
    try {
      await repo.savePajskRubric(school.id, year, draft, confirm);
      await pajsk.reload();
      setAgree(false);
      toast('ok', confirm ? `Rubrik PAJSK ${year} disahkan. Markah murid kini rasmi.` : 'Draf rubrik disimpan (belum disahkan).');
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const num = (value: number, onChange: (n: number) => void, label: string, max = 100) => (
    <input className="input mark" inputMode="numeric" value={value} disabled={ro} aria-label={label}
      onChange={(e) => { const n = Number(e.target.value.replace(/[^\d]/g, '') || 0); onChange(Math.min(max, n)); }} />
  );

  return (
    <div className="stack">
      <div className={`notice ${info.confirmed ? '' : 'warn'}`}>
        <Icon name={info.confirmed ? 'check' : 'alert'} />
        <span>
          {info.confirmed ? <>Rubrik {year} <b>disahkan</b>{info.confirmedAt ? ` pada ${formatDateShort(info.confirmedAt.slice(0, 10))}` : ''}. Sebarang perubahan akan memerlukan pengesahan semula.</>
            : info.source === 'lalai' ? <>Ini <b>rubrik lalai</b> berdasarkan struktur Garis Panduan PAJSK KPM (6 elemen, jumlah 110, purata 2 komponen terbaik, ditukar kepada 100). <b>Nilai terperinci perlu disemak</b> dengan garis panduan terkini dan panduan negeri/PPD sebelum disahkan.</>
              : info.source === 'tahun-lepas' ? <>Disalin daripada rubrik {info.fromYear}. Semak sebarang perubahan garis panduan, kemudian sahkan untuk {year}.</>
                : <>Draf rubrik {year} belum disahkan.</>}
        </span>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title="Markah maksimum setiap elemen" icon="list">
          <table className="table compact">
            <tbody>
              {PAJSK_ELEMENTS.map((e) => (
                <tr key={e}><td>{PAJSK_ELEMENT_LABEL[e]}{e === 'komitmen' || e === 'sumbangan' ? <small className="muted"> · dinilai guru</small> : <small className="muted"> · automatik</small>}</td>
                  <td className="num">{num(draft.max[e], (n) => upd((r) => { r.max[e] = n; }), `Maksimum ${e}`)}</td></tr>
              ))}
              <tr><td><b>Jumlah setiap komponen</b></td><td className="num"><b>{componentMax(draft)}</b></td></tr>
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 12 }}>
            <label className="row" style={{ gap: 6 }}>Purata
              <Select value={draft.bestOf} disabled={ro} onChange={(e) => upd((r) => { r.bestOf = Number(e.target.value); })} aria-label="Bilangan komponen terbaik">
                {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
              komponen terbaik (PBB / KP / SP), ditukar kepada 100.</label>
          </div>
        </Card>

        <Card title="Gred (markah akhir /100)" icon="award">
          <table className="table compact">
            <thead><tr><th>Gred</th><th className="num">Markah minimum</th><th /></tr></thead>
            <tbody>
              {draft.grades.map((g, i) => (
                <tr key={i}>
                  <td><input className="input mark" value={g.grade} disabled={ro} aria-label={`Gred ${i + 1}`}
                    onChange={(e) => upd((r) => { r.grades[i]!.grade = e.target.value.toUpperCase().slice(0, 4); })} /></td>
                  <td className="num">{num(g.min, (n) => upd((r) => { r.grades[i]!.min = n; }), `Minimum gred ${g.grade}`)}</td>
                  <td>{!ro && draft.grades.length > 1 && <button type="button" className="icon-btn" aria-label={`Buang gred ${g.grade}`} onClick={() => upd((r) => { r.grades.splice(i, 1); })}><Icon name="trash" size={15} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ro && <Button variant="secondary" icon="plus" onClick={() => upd((r) => { r.grades.push({ grade: '', min: 0 }); })}>Tambah gred</Button>}
          <p className="hint">TL (tidak laksana) diberi automatik kepada murid tanpa sebarang penglibatan PAJSK.</p>
        </Card>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title={`Jawatan (maks. ${draft.max.jawatan})`} icon="shield">
          <table className="table compact">
            <thead><tr><th>Jawatan</th><th className="num">Markah</th><th /></tr></thead>
            <tbody>
              {draft.positions.map((p, i) => (
                <tr key={i}>
                  <td><input className="input" value={p.name} disabled={ro} aria-label={`Nama jawatan ${i + 1}`}
                    onChange={(e) => upd((r) => { r.positions[i]!.name = e.target.value.toUpperCase().slice(0, 60); })} /></td>
                  <td className="num">{num(p.marks, (n) => upd((r) => { r.positions[i]!.marks = n; }), `Markah ${p.name}`)}</td>
                  <td>{!ro && <button type="button" className="icon-btn" aria-label={`Buang ${p.name}`} onClick={() => upd((r) => { r.positions.splice(i, 1); })}><Icon name="trash" size={15} /></button>}</td>
                </tr>
              ))}
              <tr><td>Ahli biasa / jawatan lain</td><td className="num">{num(draft.memberMarks, (n) => upd((r) => { r.memberMarks = n; }), 'Markah ahli biasa')}</td><td /></tr>
            </tbody>
          </table>
          {!ro && <Button variant="secondary" icon="plus" onClick={() => upd((r) => { r.positions.push({ name: '', marks: 0 }); })}>Tambah jawatan</Button>}
          <p className="hint">Dipadankan dengan jawatan dalam carta organisasi unit (huruf besar/kecil tidak penting).</p>
        </Card>

        <Card title={`Peringkat penglibatan (maks. ${draft.max.peringkat})`} icon="trophy">
          <table className="table compact">
            <tbody>
              {PROGRAM_LEVELS.map((l) => (
                <tr key={l}><td>{PROGRAM_LEVEL_LABEL[l]}</td><td className="num">{num(draft.levels[l], (n) => upd((r) => { r.levels[l] = n; }), `Peringkat ${l}`)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="hint">Peringkat tertinggi daripada OPR komponen itu; setiap ahli dikira sekurang-kurangnya peringkat sekolah.</p>
        </Card>
      </div>

      <Card title={`Pencapaian (maks. ${draft.max.pencapaian})`} icon="award" pad={false}>
        <div className="table-wrap">
          <table className="table compact rubric-matrix">
            <thead><tr><th>Peringkat</th>{PLACEMENTS.map((p) => <th key={p} className="num">{PLACEMENT_LABEL[p]}</th>)}</tr></thead>
            <tbody>
              {PROGRAM_LEVELS.map((l) => (
                <tr key={l}><td>{PROGRAM_LEVEL_LABEL[l]}</td>
                  {PLACEMENTS.map((p) => <td key={p} className="num">{num(draft.achievements[l][p], (n) => upd((r) => { r.achievements[l][p] = n; }), `Pencapaian ${p} ${l}`)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ padding: '0 12px 12px' }}>Pencapaian terbaik murid dalam komponen itu sahaja yang dikira.</p>
      </Card>

      {errors.length > 0 && <div className="notice err"><Icon name="alert" /><span>{errors.slice(0, 4).join(' ')}{errors.length > 4 ? ` (+${errors.length - 4} lagi)` : ''}</span></div>}

      {!ro && (
        <Card>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <Button variant="secondary" icon="refresh" onClick={() => setDraft(cloneRubric())}>Set semula ke lalai</Button>
              <Button variant="secondary" loading={busy} disabled={!changed || errors.length > 0} onClick={() => void save(false)}>Simpan draf</Button>
            </div>
            <div className="row">
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                Saya telah menyemak jadual ini dengan Garis Panduan PAJSK terkini
              </label>
              <Button icon="check" loading={busy} disabled={!agree || errors.length > 0 || (info.confirmed && !changed)} onClick={() => void save(true)}>
                Sahkan rubrik {year}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
