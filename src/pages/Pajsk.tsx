import { useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import { useSchool } from '../state';
import { COMPONENT_META, PLACEMENTS, PLACEMENT_LABEL, PROGRAM_LEVELS, PROGRAM_LEVEL_LABEL } from '../domain/constants';
import { formatDateShort } from '../domain/format';
import {
  INVOLVEMENT_LABEL, INVOLVEMENTS, KOMITMEN_ASPECTS, KOMITMEN_MAX_ASPECTS, PAJSK_COMPONENTS, PAJSK_ELEMENTS, PAJSK_ELEMENT_LABEL,
  PAJSK_EXTRA_ELEMENTS, PAJSK_EXTRA_LABEL, SUMBANGAN_OPTIONS, cloneRubric, componentMax, gradeDistribution, isOfficeHolder,
  positionMarks, round2, validateRubric, type PajskComponent, type PajskExtraElement, type PajskResult, type PajskRubric,
} from '../domain/pajsk';
import { buildSppbRows, SPPB_HEADER } from '../domain/sppb';
import {
  gradeUpgrades, upgradeCounts, UPGRADE_LEVER_KINDS, UPGRADE_LEVER_LABEL, type UpgradeLever, type UpgradeLeverKind,
} from '../domain/pajskUpgrade';
import { downloadCsv } from '../lib/csv';
import { usePajsk } from '../lib/usePajsk';
import { Badge, Button, Card, Empty, Input, LinkButton, PageHeader, Segmented, Select, Spinner, Tabs, errMsg, useToast } from '../ui/kit';
import { Icon } from '../ui/Icon';

type Tab = 'murid' | 'peluang' | 'unit' | 'ekstra' | 'rubrik';
type Pajsk = ReturnType<typeof usePajsk>;

const GRADE_COLOR: Record<string, string> = { A: '#047857', B: '#0f766e', C: '#b45309', D: '#c2410c', E: '#b91c1c', TL: '#64748b' };
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Downloads the SPPB keying sheet: one row per student × SPPB tab, in SPPB's field order. */
function exportSppb(pajsk: Pajsk, data: NonNullable<ReturnType<typeof useSchool>['data']>, year: number,
  filter: { className?: string; unitId?: string; tag?: string }) {
  const rows = buildSppbRows({
    rubric: pajsk.rubric!.rubric, results: pajsk.results!, students: data.students, units: data.units,
    extras: pajsk.extras ?? [], className: filter.className || undefined, unitId: filter.unitId,
  });
  downloadCsv(`sppb-pajsk-${year}${filter.tag ? `-${slug(filter.tag)}` : ''}.csv`, [...SPPB_HEADER], rows);
}

const SPPB_HINT = 'Untuk diisi ke SPPB Modul PAJSK: satu baris bagi setiap murid dan tab SPPB, ikut susunan medan dalam borang SPPB.';

/** PAJSK co-curricular scores: per-student results, advisor assessment and the school's rubric. */
export function Pajsk({ initialTab }: { initialTab?: string }) {
  const { year, isStaff } = useSchool();
  const pajsk = usePajsk();
  const [tab, setTab] = useState<Tab>(initialTab === 'peluang' || initialTab === 'unit' || initialTab === 'ekstra' || initialTab === 'rubrik' ? initialTab : 'murid');

  if (pajsk.error) return <Empty icon="alert" title="Gagal memuatkan PAJSK">{pajsk.error}</Empty>;
  if (!pajsk.rubric || !pajsk.results) return <Spinner />;
  const { rubric } = pajsk;

  return (
    <div className="stack">
      <PageHeader title={`PAJSK Kokurikulum ${year}`}
        subtitle="Ikut Garis Panduan PAJSK KPM: jawatan, penglibatan, kehadiran dan pencapaian dikira daripada rekod; guru penasihat menilai komitmen dan khidmat sumbangan" />

      {!rubric.confirmed ? (
        <div className="notice warn" role="status">
          <Icon name="alert" />
          <span>
            <b>Markah ini masih DRAF.</b>{' '}
            {rubric.legacy ? `Rubrik ${year} disimpan dengan jadual lama yang belum disemak; jadual KPM terkini digunakan sehingga disahkan semula.`
              : rubric.source === 'lalai' ? 'Sekolah menggunakan jadual lalai Garis Panduan PAJSK KPM (sekolah menengah) yang belum disahkan.'
                : rubric.source === 'tahun-lepas' ? `Rubrik disalin daripada tahun ${rubric.fromYear} dan belum disahkan untuk ${year}.`
                  : 'Rubrik tahun ini telah diubah dan belum disahkan.'}{' '}
            {isStaff ? <>Semak jadual markah, kemudian <button type="button" className="link" onClick={() => setTab('rubrik')}>sahkan rubrik</button>.</>
              : 'Maklumkan PK Kokurikulum untuk mengesahkan rubrik.'}{' '}
            Slip yang dicetak akan bertanda DRAF.
          </span>
        </div>
      ) : !pajsk.pro && (
        <div className="notice warn" role="status">
          <Icon name="alert" />
          <span>
            Rubrik {year} telah disahkan, tetapi slip rasmi tanpa tanda DRAF tersedia dalam <b>Pelan Pro</b>.
            Markah, penilaian dan eksport CSV kekal tersedia.{' '}
            {isStaff ? <a href="#/langganan">Lihat Pelan Pro</a> : 'Maklumkan Setiausaha Kokurikulum.'}
          </span>
        </div>
      )}

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { value: 'murid', label: 'Markah murid' },
        { value: 'peluang', label: 'Peluang naik gred' },
        { value: 'unit', label: 'Penilaian unit' },
        { value: 'ekstra', label: 'Ekstra kurikulum' },
        { value: 'rubrik', label: isStaff ? 'Rubrik markah' : 'Rubrik (lihat)' },
      ]} />
      {tab === 'murid' && <StudentResults pajsk={pajsk} />}
      {tab === 'peluang' && <Upgrades pajsk={pajsk} />}
      {tab === 'unit' && <UnitAssessment pajsk={pajsk} />}
      {tab === 'ekstra' && <ExtraCurricular pajsk={pajsk} />}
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
        `Purata (/${max})`, 'Purata (/100)', `Ekstra kurikulum (/${rubric.extraMax})`, 'Markah akhir (/100)', 'Gred', 'Catatan'],
      rows.map(({ r, s }) => [
        s.name, s.className,
        ...PAJSK_COMPONENTS.flatMap((c): Array<number | string> => {
          const x = r.components[c];
          return x ? [...PAJSK_ELEMENTS.map((e) => x.marks[e]), x.total] : [...PAJSK_ELEMENTS.map(() => ''), ''];
        }),
        r.average, r.converted, r.extra, r.final, r.grade, r.gaps.join('; '),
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
          <Button variant="secondary" icon="file" onClick={exportCsv} disabled={!rows.length} title="Rumusan markah setiap murid (satu baris seorang)">Eksport rumusan</Button>
          <Button variant="secondary" icon="file" disabled={!rows.length} title={SPPB_HINT}
            onClick={() => exportSppb(pajsk, data!, year, { className: klass, tag: klass })}>Eksport SPPB</Button>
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
                <th className="num">Purata <small>/100</small></th><th className="num">Ekstra</th><th className="num">Markah</th><th>Gred</th><th />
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
          {x ? fmt(x.total) : '–'}
        </td>;
      })}
      <td className="num" title={`Purata ${fmt(r.average)} / 110`}>{fmt(r.converted)}</td>
      <td className="num" title={r.extraElement ? PAJSK_EXTRA_LABEL[r.extraElement] : 'Tiada ekstra kurikulum'}>{r.extra ? `+${fmt(r.extra)}` : '–'}</td>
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
// Tab: students one action away from the next grade (Pro)
// ---------------------------------------------------------------------------
function leverText(l: UpgradeLever, unitOf: (c: PajskComponent) => string): string {
  const where = l.components.map(unitOf).join(', ');
  switch (l.kind) {
    case 'aktif': return `Tanda ahli aktif (${where})`;
    case 'penilaian': return `Nilai komitmen + sumbangan, sekurang-kurangnya ${l.need} markah (${where})`;
    case 'kehadiran': return `Hadir ${l.need} perjumpaan lagi (${where})`;
    case 'penglibatan': return `Sertai 1 program peringkat ${PROGRAM_LEVEL_LABEL[l.level!].toLowerCase()} sebagai peserta (${where})`;
    case 'ekstra': return `Ekstra kurikulum ${l.need} markah`;
  }
}

function Upgrades({ pajsk }: { pajsk: Pajsk }) {
  const { data, year, studentById, isStaff } = useSchool();
  const rubric = pajsk.rubric!.rubric;
  const results = pajsk.results!;
  const [klass, setKlass] = useState('');
  const [kind, setKind] = useState<UpgradeLeverKind | ''>('');

  const unitName = useMemo(() => new Map(data!.units.map((u) => [u.id, u.name])), [data]);
  const hints = useMemo(() => gradeUpgrades(rubric, results.values()), [rubric, results]);
  const classes = useMemo(() => [...new Set(hints.map((h) => studentById.get(h.studentId)?.className ?? ''))]
    .filter(Boolean).sort((a, b) => a.localeCompare(b, 'ms', { numeric: true })), [hints, studentById]);
  const inClass = hints.filter((h) => !klass || studentById.get(h.studentId)?.className === klass);
  const counts = upgradeCounts(inClass);
  const rows = inClass
    .filter((h) => !kind || h.levers.some((l) => l.enough && l.kind === kind))
    .map((h) => ({ h, s: studentById.get(h.studentId)! }))
    .filter((x) => x.s);
  const oneStep = inClass.filter((h) => h.levers.some((l) => l.enough)).length;
  const toB = inClass.filter((h) => h.next === 'B' && h.levers.some((l) => l.enough)).length;
  const unitOf = (studentId: string) => (c: PajskComponent) => {
    const id = results.get(studentId)?.components[c]?.evidence.unitId;
    return id ? unitName.get(id) ?? c : c;
  };

  function exportCsv() {
    downloadCsv(`pajsk-peluang-naik-gred-${year}${klass ? `-${slug(klass)}` : ''}.csv`,
      ['Nama', 'Kelas', 'Markah', 'Gred', 'Gred seterusnya', 'Perlu (markah)', 'Satu tindakan sudah mencukupi', 'Tindakan lain (tidak mencukupi sendiri)'],
      rows.map(({ h, s }) => {
        const u = unitOf(h.studentId);
        return [s.name, s.className, h.final, h.grade, h.next, h.gap,
          h.levers.filter((l) => l.enough).map((l) => leverText(l, u)).join('; '),
          h.levers.filter((l) => !l.enough).map((l) => `${leverText(l, u)} → ${fmt(l.final)}`).join('; ')];
      }));
  }

  return (
    <>
      <div className="grid g3">
        <div className="card stat hero"><div className="ico"><Icon name="trophy" /></div><div>
          <small>Naik gred dengan 1 tindakan</small><strong>{oneStep}</strong><span className="sub">murid{klass ? ` · ${klass}` : ''}</span></div></div>
        <div className="card stat"><div className="ico"><Icon name="award" /></div><div>
          <small>Boleh naik ke gred B</small><strong>{toB}</strong><span className="sub">daripada C, dengan 1 tindakan</span></div></div>
        <div className="card stat"><div className="ico"><Icon name="calendar" /></div><div>
          <small>Melalui 1 program zon / daerah</small><strong>{counts.penglibatan}</strong><span className="sub">murid · rancang penyertaan luar sekolah</span></div></div>
      </div>

      {!pajsk.pro ? (
        <Card>
          <Empty icon="award" title="Senarai murid dan tindakan tersedia dalam Pelan Pro">
            KokoHub mengira, bagi setiap murid, satu tindakan yang cukup untuk naik ke gred seterusnya: tanda ahli aktif, lengkapkan penilaian,
            hadir perjumpaan, sertai satu program luar sekolah, atau ekstra kurikulum.{' '}
            {isStaff ? <a href="#/langganan">Lihat Pelan Pro</a> : 'Maklumkan Setiausaha Kokurikulum.'}
          </Empty>
        </Card>
      ) : (
        <Card title="Murid hampir naik gred" icon="users" pad={false}
          actions={<Button variant="secondary" icon="file" onClick={exportCsv} disabled={!rows.length}>Eksport CSV</Button>}>
          <div style={{ padding: '12px 12px 0' }}>
            <p className="hint" style={{ margin: 0 }}>
              Murid yang kurang <b>5 markah atau kurang</b> daripada gred seterusnya. Setiap cadangan ialah <b>satu tindakan sahaja</b>, dikira dengan formula yang sama seperti markah murid.
              Penglibatan dikira sebagai jenis I (peserta). Kehadiran hanya membantu jika masih ada perjumpaan sebelum tarikh akhir pengisian SPPB.
            </p>
          </div>
          <div className="row filters" style={{ padding: '12px' }}>
            <Select value={klass} onChange={(e) => setKlass(e.target.value)} aria-label="Tapis kelas">
              <option value="">Semua kelas</option>
              {classes.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            <div className="chips" role="group" aria-label="Tapis tindakan">
              <button type="button" className={`chip ${kind === '' ? 'on' : ''}`} onClick={() => setKind('')}>Semua ({inClass.length})</button>
              {UPGRADE_LEVER_KINDS.filter((k) => counts[k] > 0).map((k) => (
                <button key={k} type="button" className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>
                  {UPGRADE_LEVER_LABEL[k]} ({counts[k]})
                </button>
              ))}
            </div>
          </div>
          {rows.length ? (
            <div className="table-wrap">
              <table className="table upgrade-table">
                <thead><tr><th>Nama</th><th>Kelas</th><th className="num">Markah</th><th>Gred</th><th className="num">Perlu</th><th>Tindakan</th></tr></thead>
                <tbody>
                  {rows.map(({ h, s }) => {
                    const u = unitOf(h.studentId);
                    const enough = h.levers.filter((l) => l.enough && (!kind || l.kind === kind));
                    const best = h.levers.filter((l) => !l.enough).sort((a, b) => b.final - a.final)[0];
                    return (
                      <tr key={h.studentId}>
                        <td><a href={`#/profil-murid?id=${h.studentId}`}>{s.name}</a></td>
                        <td>{s.className}</td>
                        <td className="num"><b>{fmt(h.final)}</b></td>
                        <td className="nowrap">
                          <Badge color={GRADE_COLOR[h.grade] ?? '#475569'}>{h.grade}</Badge> → <Badge color={GRADE_COLOR[h.next] ?? '#475569'}>{h.next}</Badge>
                        </td>
                        <td className="num">+{fmt(h.gap)}</td>
                        <td>
                          <ul className="levers">
                            {enough.map((l) => <li key={l.kind} className="ok"><Icon name="check" size={14} />{leverText(l, u)}</li>)}
                            {!enough.length && best && <li className="partial">Paling dekat: {leverText(best, u)} → {fmt(best.final)}</li>}
                          </ul>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <Empty icon="trophy" title="Tiada murid dalam senarai">Tiada murid yang hampir ke gred seterusnya bagi tapisan ini.</Empty>}
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Tab 2: advisor assessment grid for one unit
// ---------------------------------------------------------------------------
type Draft = Record<string, { komitmen: string; sumbangan: string; aktif: boolean }>;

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
    const map = new Map<string, { komitmen?: number; sumbangan?: number; aktif: boolean; note: string }>();
    for (const a of pajsk.assessments ?? []) if (a.component === comp) map.set(a.studentId, a);
    return map;
  }, [pajsk.assessments, comp]);

  const initial = useMemo<Draft>(() => Object.fromEntries(members.map(({ s }) => [s.id, {
    komitmen: saved.get(s.id)?.komitmen?.toString() ?? '', sumbangan: saved.get(s.id)?.sumbangan?.toString() ?? '',
    aktif: saved.get(s.id)?.aktif ?? false,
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
  const differs = (id: string) => {
    const d = draft[id], i = initial[id];
    return !!d && !!i && (d.komitmen !== i.komitmen || d.sumbangan !== i.sumbangan || d.aktif !== i.aktif);
  };
  const dirty = members.filter(({ s }) => differs(s.id));
  const invalid = members.filter(({ s }) => draft[s.id] && (parse(draft[s.id]!.komitmen, rubric.max.komitmen) === 'bad' || parse(draft[s.id]!.sumbangan, rubric.max.sumbangan) === 'bad'));
  const blanks = members.filter(({ s }) => draft[s.id] && (draft[s.id]!.komitmen === '' || draft[s.id]!.sumbangan === '')).length;

  async function save() {
    if (!comp) return;
    if (invalid.length) { toast('err', `Semak markah ${invalid[0]!.s.name}: komitmen 0–${rubric.max.komitmen}, sumbangan 0–${rubric.max.sumbangan}.`); return; }
    setBusy(true);
    try {
      const n = await repo.savePajskAssessments(school.id, year, dirty.map(({ s }) => ({
        studentId: s.id, component: comp, note: saved.get(s.id)?.note ?? '',
        komitmen: parse(draft[s.id]!.komitmen, rubric.max.komitmen) as number | undefined,
        sumbangan: parse(draft[s.id]!.sumbangan, rubric.max.sumbangan) as number | undefined,
        aktif: draft[s.id]!.aktif,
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
        <Button variant="secondary" icon="file" disabled={!members.length || dirty.length > 0} title={dirty.length ? 'Simpan penilaian dahulu' : SPPB_HINT}
          onClick={() => exportSppb(pajsk, data!, year, { unitId, tag: unit?.name })}>Eksport SPPB</Button>
        {editable && <Button icon="check" loading={busy} disabled={!dirty.length} onClick={() => void save()}>Simpan{dirty.length ? ` (${dirty.length})` : ''}</Button>}
      </div>}>
      <div style={{ padding: '10px 12px 0' }}>
        <p className="hint" style={{ margin: 0 }}>
          Jawatan, penglibatan, kehadiran dan pencapaian diisi automatik daripada rekod. Isi <b>komitmen</b> (0–{rubric.max.komitmen}) dan <b>khidmat sumbangan</b> (0–{rubric.max.sumbangan}); kosongkan jika belum dinilai.
          Tandakan <b>Aktif</b> bagi ahli biasa yang aktif ({rubric.activeMemberMarks} markah, ahli berdaftar {rubric.memberMarks}).
          {blanks > 0 && <> <span className="badge warn">{blanks} belum lengkap</span></>}
        </p>
        <details className="kpm-guide">
          <summary>Panduan KPM: komitmen &amp; khidmat sumbangan</summary>
          <div className="grid g2">
            <div>
              <b>Komitmen</b> — tandakan maksimum {KOMITMEN_MAX_ASPECTS} aspek yang diperhatikan, jumlahkan markah:
              <ul>{KOMITMEN_ASPECTS.map(([a, m]) => <li key={a}>{a} — {m}</li>)}</ul>
            </div>
            <div>
              <b>Khidmat sumbangan</b> (peringkat sekolah) — pilih yang tertinggi:
              <ul>{SUMBANGAN_OPTIONS.map(([a, m]) => <li key={a}>{a} — {m}</li>)}</ul>
            </div>
          </div>
        </details>
      </div>
      {members.length ? (
        <div className="table-wrap">
          <table className="table pajsk-grid">
            <thead><tr>
              <th>Nama</th><th>Kelas</th><th>Jawatan</th><th>Aktif</th>
              <th className="num">Jaw.<br /><small>/{rubric.max.jawatan}</small></th>
              <th className="num">Penglibatan<br /><small>/{rubric.max.peringkat}</small></th>
              <th className="num">Kehadiran<br /><small>/{rubric.max.kehadiran}</small></th>
              <th className="num">Pencapaian<br /><small>/{rubric.max.pencapaian}</small></th>
              <th className="num">Komitmen<br /><small>/{rubric.max.komitmen}</small></th>
              <th className="num">Sumbangan<br /><small>/{rubric.max.sumbangan}</small></th>
              <th className="num">Jumlah<br /><small>/{componentMax(rubric)}</small></th>
            </tr></thead>
            <tbody>
              {members.map(({ m, s }) => {
                const x = comp ? pajsk.results!.get(s.id)?.components[comp] : undefined;
                const d = draft[s.id] ?? { komitmen: '', sumbangan: '', aktif: false };
                const k = parse(d.komitmen, rubric.max.komitmen);
                const su = parse(d.sumbangan, rubric.max.sumbangan);
                const officer = comp ? isOfficeHolder(rubric, comp, m.position) : false;
                const jawatan = comp ? positionMarks(rubric, comp, m.position, d.aktif) : 0;
                const auto = x ? x.marks.peringkat + x.marks.kehadiran + x.marks.pencapaian : 0;
                const total = round2(jawatan + auto + (typeof k === 'number' ? k : 0) + (typeof su === 'number' ? su : 0));
                const set = (field: 'komitmen' | 'sumbangan', v: string) => setDraft((p) => ({ ...p, [s.id]: { ...d, [field]: v.replace(/[^\d]/g, '').slice(0, 2) } }));
                const inv = x?.evidence.involvement;
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td><td>{s.className}</td><td><small>{m.position}</small></td>
                    <td>
                      {officer ? <small className="muted" title="Pemegang jawatan: markah ikut jadual jawatan">—</small>
                        : <input type="checkbox" checked={d.aktif} disabled={!editable} aria-label={`Ahli aktif ${s.name}`}
                          onChange={(e) => setDraft((p) => ({ ...p, [s.id]: { ...d, aktif: e.target.checked } }))} />}
                    </td>
                    <td className="num">{jawatan}</td>
                    <td className="num" title={inv ? `${inv.programName} · Penglibatan ${'I'.repeat(inv.type)}` : 'Tiada OPR peringkat zon ke atas'}>
                      {x?.marks.peringkat ?? 0} <small className="muted">{inv ? `${PROGRAM_LEVEL_LABEL[inv.level]} ${'I'.repeat(inv.type)}` : ''}</small>
                    </td>
                    <td className="num" title={`Hadir ${x?.evidence.present ?? 0} daripada ${x?.evidence.meetings ?? 0} perjumpaan (penuh pada ${rubric.attendance.fullAt})`}>
                      {fmt(x?.marks.kehadiran ?? 0)} <small className="muted">{x?.evidence.present ?? 0}/{x?.evidence.meetings ?? 0}</small>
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
                    <td className="num"><b>{fmt(total)}</b></td>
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
// Tab 3: ekstra kurikulum (staff records, everyone reads)
// ---------------------------------------------------------------------------
type ExtraDraft = Record<string, { element: PajskExtraElement | ''; marks: string; note: string }>;

function ExtraCurricular({ pajsk }: { pajsk: Pajsk }) {
  const { data, school, year, isStaff } = useSchool();
  const toast = useToast();
  const rubric = pajsk.rubric!.rubric;
  const classes = useMemo(() => [...new Set(data!.students.filter((s) => s.status === 'aktif').map((s) => s.className))]
    .sort((a, b) => a.localeCompare(b, 'ms', { numeric: true })), [data]);
  const [klass, setKlass] = useState(classes[0] ?? '');
  const students = useMemo(() => data!.students
    .filter((s) => s.status === 'aktif' && s.className === klass)
    .sort((a, b) => a.name.localeCompare(b.name)), [data, klass]);

  const initial = useMemo<ExtraDraft>(() => {
    const byStudent = new Map((pajsk.extras ?? []).map((e) => [e.studentId, e]));
    return Object.fromEntries(students.map((s) => {
      const e = byStudent.get(s.id);
      return [s.id, { element: e?.element ?? '', marks: e ? String(e.marks) : '', note: e?.note ?? '' }];
    }));
  }, [students, pajsk.extras]);
  const [draft, setDraft] = useState<ExtraDraft>(initial);
  useEffect(() => setDraft(initial), [initial]);
  const [busy, setBusy] = useState(false);

  const dirty = students.filter((s) => JSON.stringify(draft[s.id]) !== JSON.stringify(initial[s.id]));
  const problem = (id: string): string | null => {
    const d = draft[id];
    if (!d || !d.element) return null;
    const n = Number(d.marks);
    if (d.marks === '' || !Number.isInteger(n) || n < 0 || n > rubric.extraMax) return `markah 0–${rubric.extraMax}`;
    return null;
  };

  async function save() {
    const bad = dirty.find((s) => problem(s.id));
    if (bad) { toast('err', `Semak ${bad.name}: ${problem(bad.id)}.`); return; }
    setBusy(true);
    try {
      const n = await repo.savePajskExtras(school.id, year, dirty.map((s) => {
        const d = draft[s.id]!;
        return { studentId: s.id, element: d.element || null, marks: d.element ? Number(d.marks) : 0, note: d.note };
      }));
      await pajsk.reload();
      toast('ok', `Ekstra kurikulum ${n} murid disimpan.`);
    } catch (e) {
      toast('err', errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={`Ekstra kurikulum ${klass}`} icon="award" pad={false}
      actions={<div className="row">
        <Select value={klass} onChange={(e) => setKlass(e.target.value)} aria-label="Pilih kelas">
          {classes.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        {isStaff && <Button icon="check" loading={busy} disabled={!dirty.length} onClick={() => void save()}>Simpan{dirty.length ? ` (${dirty.length})` : ''}</Button>}
      </div>}>
      <p className="hint" style={{ margin: 0, padding: '10px 12px 0' }}>
        Hanya <b>satu elemen tertinggi</b> dikira (maks. {rubric.extraMax}), ditambah selepas purata 2 komponen terbaik ditukar kepada 100.
        Contoh KPM: Ketua Murid 10, Pengawas 7, AJK badan perkhidmatan 5; NILAM, anugerah khas, khidmat masyarakat (1 markah setiap aktiviti 3 jam), TIMSS/PISA, tugas-tugas khas.
        {!isStaff && ' Hanya PK atau Setiausaha Kokurikulum boleh merekod.'}
      </p>
      {students.length ? (
        <div className="table-wrap">
          <table className="table pajsk-grid">
            <thead><tr><th>Nama</th><th>Elemen</th><th className="num">Markah<br /><small>/{rubric.extraMax}</small></th><th>Catatan / bukti</th><th className="num">Markah akhir</th></tr></thead>
            <tbody>
              {students.map((s) => {
                const d = draft[s.id] ?? { element: '', marks: '', note: '' };
                const set = (patch: Partial<ExtraDraft[string]>) => setDraft((p) => ({ ...p, [s.id]: { ...d, ...patch } }));
                const r = pajsk.results!.get(s.id);
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>
                      <Select value={d.element} disabled={!isStaff} aria-label={`Elemen ekstra ${s.name}`}
                        onChange={(e) => set({ element: e.target.value as PajskExtraElement | '', ...(e.target.value ? {} : { marks: '', note: '' }) })}>
                        <option value="">— Tiada —</option>
                        {PAJSK_EXTRA_ELEMENTS.map((x) => <option key={x} value={x}>{PAJSK_EXTRA_LABEL[x]}</option>)}
                      </Select>
                    </td>
                    <td className="num">
                      <input className={`input mark ${problem(s.id) ? 'bad' : ''}`} inputMode="numeric" value={d.marks} disabled={!isStaff || !d.element}
                        aria-label={`Markah ekstra ${s.name}`} placeholder="–" onChange={(e) => set({ marks: e.target.value.replace(/[^\d]/g, '').slice(0, 2) })} />
                    </td>
                    <td><Input value={d.note} disabled={!isStaff || !d.element} maxLength={300} aria-label={`Catatan ekstra ${s.name}`}
                      placeholder={d.element ? 'cth. Pengawas sekolah 2026' : ''} onChange={(e) => set({ note: e.target.value })} /></td>
                    <td className="num">{r ? <>{fmt(r.final)} <Badge color={GRADE_COLOR[r.grade] ?? '#475569'}>{r.grade}</Badge></> : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <Empty icon="users" title="Tiada murid">Pilih kelas.</Empty>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab 4: rubric editor (staff) / viewer (teachers)
// ---------------------------------------------------------------------------
function RubricEditor({ pajsk }: { pajsk: Pajsk }) {
  const { school, year, isStaff } = useSchool();
  const toast = useToast();
  const info = pajsk.rubric!;
  const [draft, setDraft] = useState<PajskRubric>(() => cloneRubric(info.rubric));
  useEffect(() => setDraft(cloneRubric(info.rubric)), [info.rubric]);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [posComp, setPosComp] = useState<PajskComponent>('KP');
  const ro = !isStaff;
  const errors = validateRubric(draft);
  // A legacy row is shown as the default; saving it stores the KPM format for the first time.
  const changed = info.legacy || JSON.stringify(draft) !== JSON.stringify(info.rubric);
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
  const dec = (value: number, onChange: (n: number) => void, label: string) => (
    <input className="input mark" inputMode="decimal" defaultValue={value} key={value} disabled={ro} aria-label={label}
      onBlur={(e) => { const n = Number(e.target.value.replace(',', '.')); onChange(Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 100) / 100)) : value); }} />
  );

  return (
    <div className="stack">
      <div className={`notice ${info.confirmed ? '' : 'warn'}`}>
        <Icon name={info.confirmed ? 'check' : 'alert'} />
        <span>
          {info.confirmed ? <>Rubrik {year} <b>disahkan</b>{info.confirmedAt ? ` pada ${formatDateShort(info.confirmedAt.slice(0, 10))}` : ''}. Sebarang perubahan akan memerlukan pengesahan semula.</>
            : info.legacy ? <>Rubrik {year} yang tersimpan menggunakan jadual lama (anggaran awal) dan <b>tidak lagi digunakan</b>. Jadual di bawah ialah jadual KPM terkini; semak dan sahkan semula.</>
              : info.source === 'lalai' ? <>Ini <b>jadual lalai</b> daripada <i>Garis Panduan PAJSK Sekolah Menengah</i> KPM: 6 elemen (110 markah), purata 2 komponen terbaik ditukar kepada 100, campur ekstra kurikulum (maks. 10). {school.level === 'rendah' && <b>Sekolah rendah: semak dengan garis panduan PAJSK SR kerana jadualnya mungkin berbeza. </b>}Semak dengan pekeliling negeri/PPD sebelum disahkan.</>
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
        <Card title={`Jawatan (maks. ${draft.max.jawatan})`} icon="shield"
          actions={<Segmented<PajskComponent> value={posComp} onChange={setPosComp} label="Komponen jawatan"
            options={PAJSK_COMPONENTS.map((c) => ({ value: c, label: c }))} />}>
          <table className="table compact">
            <thead><tr><th>Jawatan / pangkat ({posComp})</th><th className="num">Markah</th><th /></tr></thead>
            <tbody>
              {draft.positions[posComp].map((p, i) => (
                <tr key={i}>
                  <td><input className="input" value={p.name} disabled={ro} aria-label={`Nama jawatan ${posComp} ${i + 1}`}
                    onChange={(e) => upd((r) => { r.positions[posComp][i]!.name = e.target.value.toUpperCase().slice(0, 60); })} /></td>
                  <td className="num">{num(p.marks, (n) => upd((r) => { r.positions[posComp][i]!.marks = n; }), `Markah ${posComp} ${p.name}`)}</td>
                  <td>{!ro && <button type="button" className="icon-btn" aria-label={`Buang ${p.name}`} onClick={() => upd((r) => { r.positions[posComp].splice(i, 1); })}><Icon name="trash" size={15} /></button>}</td>
                </tr>
              ))}
              <tr><td>Ahli aktif <small className="muted">· ditanda guru penasihat</small></td><td className="num">{num(draft.activeMemberMarks, (n) => upd((r) => { r.activeMemberMarks = n; }), 'Markah ahli aktif')}</td><td /></tr>
              <tr><td>Ahli berdaftar / jawatan lain</td><td className="num">{num(draft.memberMarks, (n) => upd((r) => { r.memberMarks = n; }), 'Markah ahli biasa')}</td><td /></tr>
            </tbody>
          </table>
          {!ro && <Button variant="secondary" icon="plus" onClick={() => upd((r) => { r.positions[posComp].push({ name: '', marks: 0 }); })}>Tambah jawatan</Button>}
          <p className="hint">
            Dipadankan dengan jawatan dalam carta organisasi unit (huruf besar/kecil tidak penting). KP &amp; SP ikut Jadual 3; PBB ikut pangkat (Jadual 4–6).
            Briged Putera, SJAM dan Kadet APM memberi markah berbeza bagi pangkat yang sama — tambah baris khusus (cth. <i>SARJAN BP</i> = 8) dan guna nama itu dalam carta organisasi.
          </p>
        </Card>

        <Card title={`Penglibatan (maks. ${draft.max.peringkat})`} icon="trophy">
          <table className="table compact">
            <thead><tr><th>Peringkat</th>{INVOLVEMENTS.map((t) => <th key={t} className="num" title={INVOLVEMENT_LABEL[t]}>{'I'.repeat(t)}</th>)}</tr></thead>
            <tbody>
              {PROGRAM_LEVELS.map((l) => (
                <tr key={l}><td>{PROGRAM_LEVEL_LABEL[l]}</td>
                  {INVOLVEMENTS.map((t) => <td key={t} className="num">{num(draft.involvement[l][t - 1]!, (n) => upd((r) => { r.involvement[l][t - 1] = n; }), `Penglibatan ${'I'.repeat(t)} ${l}`)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            {INVOLVEMENTS.map((t) => INVOLVEMENT_LABEL[t]).join(' · ')}. Jenis ditetapkan bagi setiap murid dalam OPR; markah tertinggi dalam komponen itu dikira.
          </p>
        </Card>
      </div>

      <div className="grid g2" style={{ alignItems: 'start' }}>
        <Card title={`Kehadiran (maks. ${draft.max.kehadiran})`} icon="calendar">
          <div className="row">
            <label className="row" style={{ gap: 6 }}>{dec(draft.attendance.perMeeting, (n) => upd((r) => { r.attendance.perMeeting = n; }), 'Markah setiap perjumpaan')} markah setiap perjumpaan,</label>
            <label className="row" style={{ gap: 6 }}>penuh pada {num(draft.attendance.fullAt, (n) => upd((r) => { r.attendance.fullAt = Math.max(1, n); }), 'Perjumpaan untuk markah penuh', 60)} perjumpaan.</label>
          </div>
          <p className="hint">KPM (Jadual 10A): sekurang-kurangnya 12 perjumpaan × 3 jam setahun; 3.33 markah setiap kehadiran, 40 pada kehadiran ke-12.</p>
        </Card>
        <Card title="Ekstra kurikulum" icon="award">
          <label className="row" style={{ gap: 6 }}>Maksimum {num(draft.extraMax, (n) => upd((r) => { r.extraMax = n; }), 'Maksimum ekstra kurikulum', 20)} markah, ditambah selepas penukaran ke 100 (markah akhir tidak melebihi 100).</label>
          <p className="hint">Satu elemen tertinggi sahaja: perkhidmatan, anugerah khas, khidmat masyarakat, NILAM, TIMSS/PISA atau tugas-tugas khas.</p>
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
        <p className="hint" style={{ padding: '0 12px 12px' }}>
          Pencapaian terbaik murid dalam komponen itu sahaja yang dikira. KPM menyenaraikan Sekolah, Daerah, Negeri, Kebangsaan dan Antarabangsa;
          Zon dan Bahagian menggunakan baris Daerah secara lalai. Tempat keempat dan kelima hanya untuk acara sukan individu.
        </p>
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
              {pajsk.pro ? (
                <label className="row" style={{ gap: 6 }}>
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  Saya telah menyemak jadual ini dengan Garis Panduan PAJSK terkini
                </label>
              ) : <span className="hint" style={{ margin: 0 }}>Pengesahan rubrik tersedia dalam <a href="#/langganan">Pelan Pro</a>.</span>}
              <Button icon="check" loading={busy} disabled={!pajsk.pro || !agree || errors.length > 0 || (info.confirmed && !changed)} onClick={() => void save(true)}>
                Sahkan rubrik {year}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
