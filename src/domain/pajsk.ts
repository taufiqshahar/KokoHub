// PAJSK (Pentaksiran Aktiviti Jasmani, Sukan dan Kokurikulum): co-curricular score engine.
//
// Source: KPM "Garis Panduan Pentaksiran Aktiviti Jasmani, Sukan dan Kokurikulum
// Sekolah Menengah Tingkatan 1–5 & Calon STAM (PAJSK-SM)". Table numbers in the
// comments below (Jadual 3, 4–6, 8, 9, 10A, 13–19, 20, 22) refer to that document.
//
// Design choice: the marking tables are *data* (a per-school, per-year rubric),
// not code. KPM revises the guideline and the primary-school (SR) tables differ;
// a hard-coded table would silently produce wrong marks the day it changes. The
// default below is the SM guideline. Each school confirms its rubric before
// results are treated as final; editing a confirmed rubric clears the confirmation.
//
// Everything here is pure and storage-agnostic, so the same engine serves the
// screen, the printed slip and the CSV export.

import type { Component, Membership, Placement, Program, ProgramLevel, StudentAttendanceSummary, Unit } from './types.ts';
import { PLACEMENTS, PROGRAM_LEVELS } from './constants.ts';

export type PajskComponent = Exclude<Component, 'RS'>;
/** Rumah Sukan is a school-internal grouping, not a PAJSK co-curricular component. */
export const PAJSK_COMPONENTS: readonly PajskComponent[] = ['PBB', 'KP', 'SP'];

export type PajskElement = 'jawatan' | 'peringkat' | 'komitmen' | 'sumbangan' | 'kehadiran' | 'pencapaian';
export const PAJSK_ELEMENTS: readonly PajskElement[] = ['jawatan', 'peringkat', 'komitmen', 'sumbangan', 'kehadiran', 'pencapaian'];
export const PAJSK_ELEMENT_LABEL: Record<PajskElement, string> = {
  jawatan: 'Jawatan',
  peringkat: 'Penglibatan',
  komitmen: 'Komitmen',
  sumbangan: 'Khidmat sumbangan',
  kehadiran: 'Kehadiran',
  pencapaian: 'Pencapaian',
};
/** Elements a teacher assesses by hand; the rest come from existing records. */
export const MANUAL_ELEMENTS = ['komitmen', 'sumbangan'] as const;
export type ManualElement = (typeof MANUAL_ELEMENTS)[number];

/** Jenis penglibatan (KPM 3.1.2): I peserta/atlet · II AJK pelaksana/teknikal/persembahan · III penyokong. */
export type Involvement = 1 | 2 | 3;
export const INVOLVEMENTS: readonly Involvement[] = [1, 2, 3];
export const INVOLVEMENT_LABEL: Record<Involvement, string> = {
  1: 'I · Atlet / peserta',
  2: 'II · AJK pelaksana / teknikal / persembahan',
  3: 'III · Penyokong / sorak',
};

/** Ekstra kurikulum (KPM 3.2): only the single highest element counts, max 10. */
export type PajskExtraElement = 'perkhidmatan' | 'anugerah_khas' | 'khidmat_masyarakat' | 'nilam' | 'timss_pisa' | 'tugas_khas';
export const PAJSK_EXTRA_ELEMENTS: readonly PajskExtraElement[] = [
  'perkhidmatan', 'anugerah_khas', 'khidmat_masyarakat', 'nilam', 'timss_pisa', 'tugas_khas',
];
export const PAJSK_EXTRA_LABEL: Record<PajskExtraElement, string> = {
  perkhidmatan: 'Perkhidmatan (Ketua Murid, Pengawas, PRS…)',
  anugerah_khas: 'Anugerah khas',
  khidmat_masyarakat: 'Khidmat masyarakat',
  nilam: 'NILAM',
  timss_pisa: 'TIMSS / PISA',
  tugas_khas: 'Tugas-tugas khas',
};

/** Guidance shown beside the teacher's inputs (KPM Jadual 8 and 9). */
export const KOMITMEN_ASPECTS: ReadonlyArray<[string, number]> = [
  ['Menunjukkan kepimpinan', 3], ['Mengurus aktiviti', 3], ['Membantu guru atau rakan', 2], ['Menyedia peralatan', 2],
  ['Mengemas peralatan', 2], ['Membersih kawasan', 2], ['Menepati waktu', 2], ['Menunjukkan minat', 2],
  ['Menunjukkan kesungguhan', 2], ['Mengikut arahan', 2], ['Mencuba', 2], ['Memberi kerjasama', 2], ['Nilai murni lain', 2],
];
export const KOMITMEN_MAX_ASPECTS = 4;
export const SUMBANGAN_OPTIONS: ReadonlyArray<[string, number]> = [
  ['Atlet / peserta program', 10], ['Kemahiran khusus (pengadil, jurulatih, teknikal)', 10],
  ['Persembahan selingan', 8], ['Sokongan (perbarisan, sorak, penyokong)', 5],
];

export interface PajskPosition { name: string; marks: number }

export interface PajskRubric {
  version: 2;
  /** Maximum marks per element; their sum is the per-component maximum (110). */
  max: Record<PajskElement, number>;
  /** Position → marks per component, matched case-insensitively against the membership position. */
  positions: Record<PajskComponent, PajskPosition[]>;
  /** Ordinary (registered) member, or a position not in the table. */
  memberMarks: number;
  /** Ordinary member the advisor marked as "ahli aktif". */
  activeMemberMarks: number;
  /** Level × jenis penglibatan (I, II, III) → marks. */
  involvement: Record<ProgramLevel, [number, number, number]>;
  /** Level × placement → marks. */
  achievements: Record<ProgramLevel, Record<Placement, number>>;
  /** Kehadiran: marks per meeting attended; full marks once `fullAt` meetings are attended. */
  attendance: { perMeeting: number; fullAt: number };
  /** Ekstra kurikulum, added to the converted score (capped at 100). */
  extraMax: number;
  /** How many of the best component scores are averaged (KPM: 2 of 3). */
  bestOf: number;
  /** Grade bands on the final 0–100 score, highest first. */
  grades: Array<{ grade: string; min: number }>;
}

export interface PajskRubricRow {
  year: number;
  rubric: PajskRubric;
  confirmedAt?: string;
  updatedAt?: string;
  /** Stored with an older rubric format; replaced by the default and never treated as confirmed. */
  legacy?: boolean;
}

export interface PajskAssessment {
  studentId: string;
  year: number;
  component: PajskComponent;
  komitmen?: number;
  sumbangan?: number;
  /** Ordinary member judged "ahli aktif" by the advisor (4 marks instead of 2). */
  aktif: boolean;
  note: string;
}

export interface PajskExtra {
  studentId: string;
  year: number;
  element: PajskExtraElement;
  marks: number;
  note: string;
}

// ---------------------------------------------------------------------------
// Default rubric — KPM PAJSK-SM.
// ---------------------------------------------------------------------------
const P = (marks: number, ...names: string[]): PajskPosition[] => names.map((name) => ({ name, marks }));

/** Jadual 3 — Kelab/Persatuan and Sukan/Permainan. Synonyms in common school use are included. */
const CLUB_POSITIONS: PajskPosition[] = [
  ...P(10, 'PENGERUSI', 'PRESIDEN', 'KETUA', 'KAPTEN', 'KAPTEN PASUKAN', 'KETUA RUMAH'),
  ...P(8, 'NAIB PENGERUSI', 'NAIB PRESIDEN', 'PENOLONG KETUA', 'PENOLONG KETUA RUMAH', 'PENOLONG KAPTEN', 'NAIB KAPTEN', 'SETIAUSAHA', 'BENDAHARI'),
  ...P(6, 'PENOLONG SETIAUSAHA', 'PENOLONG BENDAHARI', 'AHLI JAWATANKUASA', 'AJK'),
];

/**
 * Jadual 4–6 — Pasukan Badan Beruniform, scored by rank. Where uniformed bodies
 * disagree on the same rank name (Briged Putera, SJAM, Kadet APM), the majority
 * value is used; the school adds a qualified row (e.g. "SARJAN BP") for the others.
 */
const UNIFORM_POSITIONS: PajskPosition[] = [
  ...P(10, 'PENGERUSI', 'KETUA', 'PEGAWAI WARAN', 'PEGAWAI WARAN I', 'PEGAWAI WARAN II', 'WARAN II', 'SUB INSPEKTOR',
    'PEGAWAI KADET', 'PEGAWAI KANAN KADET', 'INSPEKTOR KADET', 'KETUA TRUP', 'MEGA PUTERI', 'KETUA SEKSYEN UTAMA',
    'SARJAN MAJOR', 'DRUM MAJOR', 'BENGKUNG MERAH', 'TALI PINGGANG HITAM'),
  ...P(8, 'NAIB PENGERUSI', 'TIMBALAN PENGERUSI', 'PENOLONG KETUA', 'STAF SARJAN', 'STAFF SARJAN', 'BINTARA KANAN', 'FLIGHT SARJAN',
    'SARJAN MEJAR', 'PEGAWAI WARAN KADET', 'PENOLONG KETUA TRUP', 'PUTERI MEGASARI', 'PENOLONG KETUA SEKSYEN', 'KETUA SEKSYEN'),
  ...P(7, 'SETIAUSAHA', 'BENDAHARI', 'SARJAN', 'BINTARA MUDA', 'SARJAN UDARA', 'KETUA PATROL', 'PUTERI BISTARIA', 'KETUA PLATUN'),
  ...P(6, 'PENOLONG SETIAUSAHA', 'PENOLONG BENDAHARI', 'NAIB SETIAUSAHA', 'NAIB BENDAHARI', 'KOPERAL', 'LASKAR KANAN',
    'KOPERAL UDARA', 'PENOLONG KETUA PATROL', 'PUTERI KEJORA', 'PENOLONG KETUA PLATUN'),
  ...P(5, 'AHLI JAWATANKUASA', 'AJK', 'LANS KOPERAL', 'LASKAR MUDA', 'QUARTERMASTER', 'KUARTERMASTER', 'PUTERI SAUJANA'),
];

/** Penglibatan (3.1.2): [I, II, III]. Sekolah earns nothing; Zon and Daerah share a row. */
const INVOLVEMENT_DEFAULT: Record<ProgramLevel, [number, number, number]> = {
  sekolah: [0, 0, 0], zon: [11, 8, 4], daerah: [11, 8, 4], bahagian: [12, 9, 5],
  negeri: [14, 10, 6], kebangsaan: [17, 12, 8], antarabangsa: [20, 15, 10],
};

/**
 * Pencapaian (3.1.3): Johan … Kelima. KPM lists Sekolah, Daerah, Negeri, Kebangsaan
 * and Antarabangsa; Zon and Bahagian are not listed and take the Daerah row.
 */
const ACHIEVEMENT_TOP: Record<ProgramLevel, number> = {
  sekolah: 8, zon: 11, daerah: 11, bahagian: 11, negeri: 14, kebangsaan: 17, antarabangsa: 20,
};
const PLACEMENT_OFFSET: Record<Placement, number | null> = {
  johan: 0, naib_johan: 1, ketiga: 2, keempat: 3, kelima: 4, penyertaan: null,
};

function defaultAchievements(): PajskRubric['achievements'] {
  const out = {} as PajskRubric['achievements'];
  for (const level of PROGRAM_LEVELS) {
    out[level] = {} as Record<Placement, number>;
    for (const p of PLACEMENTS) {
      const off = PLACEMENT_OFFSET[p];
      out[level][p] = off === null ? 0 : ACHIEVEMENT_TOP[level] - off;
    }
  }
  return out;
}

export const DEFAULT_PAJSK_RUBRIC: PajskRubric = Object.freeze({
  version: 2,
  max: { jawatan: 10, peringkat: 20, komitmen: 10, sumbangan: 10, kehadiran: 40, pencapaian: 20 },
  positions: { PBB: UNIFORM_POSITIONS, KP: CLUB_POSITIONS, SP: CLUB_POSITIONS },
  memberMarks: 2,
  activeMemberMarks: 4,
  involvement: INVOLVEMENT_DEFAULT,
  achievements: defaultAchievements(),
  // Jadual 10A: 12 meetings × 3 hours a year; 3.33 per meeting, 40 at the twelfth.
  attendance: { perMeeting: 3.33, fullAt: 12 },
  extraMax: 10,
  bestOf: 2,
  grades: [
    { grade: 'A', min: 80 }, { grade: 'B', min: 60 }, { grade: 'C', min: 40 }, { grade: 'D', min: 20 }, { grade: 'E', min: 0 },
  ],
}) as PajskRubric;

export function cloneRubric(r: PajskRubric = DEFAULT_PAJSK_RUBRIC): PajskRubric {
  return JSON.parse(JSON.stringify(r)) as PajskRubric;
}

export function componentMax(r: PajskRubric): number {
  return PAJSK_ELEMENTS.reduce((s, e) => s + r.max[e], 0);
}

// ---------------------------------------------------------------------------
// Parsing (defensive: stored JSON may be old, partial or hand-edited) and validation
// ---------------------------------------------------------------------------
const num = (v: unknown, lo: number, hi: number, fallback: number, decimals = 0): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  const f = 10 ** decimals;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * f) / f)) : fallback;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** True when stored JSON is in the current rubric format. */
export function isCurrentRubric(raw: unknown): boolean {
  return obj(raw).version === 2;
}

function parsePositions(raw: unknown, fallback: PajskPosition[]): PajskPosition[] {
  if (!Array.isArray(raw)) return fallback.map((p) => ({ ...p }));
  const seen = new Set<string>();
  const out: PajskPosition[] = [];
  for (const p of raw) {
    const name = String(obj(p).name ?? '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 60);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, marks: num(obj(p).marks, 0, 100, 0) });
  }
  return out;
}

/**
 * Never throws: missing or malformed parts fall back to the default rubric.
 * An older format is replaced by the default entirely — its values were never
 * checked against the KPM tables and must not leak into official marks.
 */
export function parseRubric(raw: unknown): PajskRubric {
  const d = DEFAULT_PAJSK_RUBRIC;
  const out = cloneRubric();
  if (!isCurrentRubric(raw)) return out;
  const src = obj(raw);
  const max = obj(src.max);
  const positions = obj(src.positions);
  const inv = obj(src.involvement);
  const ach = obj(src.achievements);
  const att = obj(src.attendance);
  for (const e of PAJSK_ELEMENTS) out.max[e] = num(max[e], 0, 100, d.max[e]);
  for (const c of PAJSK_COMPONENTS) out.positions[c] = parsePositions(positions[c], d.positions[c]);
  out.memberMarks = num(src.memberMarks, 0, 100, d.memberMarks);
  out.activeMemberMarks = num(src.activeMemberMarks, 0, 100, d.activeMemberMarks);
  for (const l of PROGRAM_LEVELS) {
    const row = Array.isArray(inv[l]) ? (inv[l] as unknown[]) : [];
    out.involvement[l] = [0, 1, 2].map((i) => num(row[i], 0, 100, d.involvement[l][i]!)) as [number, number, number];
    const a = obj(ach[l]);
    for (const p of PLACEMENTS) out.achievements[l][p] = num(a[p], 0, 100, d.achievements[l][p]);
  }
  out.attendance = {
    perMeeting: num(att.perMeeting, 0, 100, d.attendance.perMeeting, 2),
    fullAt: num(att.fullAt, 1, 60, d.attendance.fullAt),
  };
  out.extraMax = num(src.extraMax, 0, 20, d.extraMax);
  out.bestOf = num(src.bestOf, 1, 3, d.bestOf);
  if (Array.isArray(src.grades)) {
    const g = src.grades
      .map((x) => ({ grade: String(obj(x).grade ?? '').trim().toUpperCase().slice(0, 4), min: num(obj(x).min, 0, 100, -1) }))
      .filter((x) => x.grade && x.min >= 0)
      .sort((a, b) => b.min - a.min);
    if (g.length) out.grades = g;
  }
  return out;
}

/** Human-readable problems; empty when the rubric is internally consistent. */
export function validateRubric(r: PajskRubric): string[] {
  const errs: string[] = [];
  if (componentMax(r) <= 0) errs.push('Jumlah markah maksimum mesti melebihi 0.');
  for (const c of PAJSK_COMPONENTS) {
    for (const p of r.positions[c]) {
      if (p.marks > r.max.jawatan) errs.push(`Jawatan ${c} ${p.name}: ${p.marks} melebihi maksimum jawatan (${r.max.jawatan}).`);
    }
  }
  if (r.memberMarks > r.max.jawatan) errs.push(`Markah ahli biasa melebihi maksimum jawatan (${r.max.jawatan}).`);
  if (r.activeMemberMarks > r.max.jawatan) errs.push(`Markah ahli aktif melebihi maksimum jawatan (${r.max.jawatan}).`);
  for (const l of PROGRAM_LEVELS) {
    r.involvement[l].forEach((v, i) => {
      if (v > r.max.peringkat) errs.push(`Penglibatan ${'I'.repeat(i + 1)} peringkat ${l}: ${v} melebihi maksimum (${r.max.peringkat}).`);
    });
    for (const p of PLACEMENTS) {
      if (r.achievements[l][p] > r.max.pencapaian) {
        errs.push(`Pencapaian ${p} peringkat ${l}: ${r.achievements[l][p]} melebihi maksimum (${r.max.pencapaian}).`);
      }
    }
  }
  if (r.attendance.perMeeting <= 0) errs.push('Markah setiap perjumpaan mesti melebihi 0.');
  if (r.attendance.perMeeting * (r.attendance.fullAt - 1) > r.max.kehadiran) {
    errs.push(`Kehadiran: ${r.attendance.perMeeting} × ${r.attendance.fullAt - 1} perjumpaan sudah melebihi maksimum (${r.max.kehadiran}).`);
  }
  if (!r.grades.some((g) => g.min === 0)) errs.push('Gred terendah mesti bermula pada 0.');
  if (new Set(r.grades.map((g) => g.grade)).size !== r.grades.length) errs.push('Nama gred berulang.');
  return errs;
}

export type RubricSource = 'tahun' | 'tahun-lepas' | 'lalai';

/** The rubric in force for a year: its own, else the latest earlier one (unconfirmed), else the default. */
export function rubricForYear(rows: PajskRubricRow[], year: number): {
  rubric: PajskRubric; confirmed: boolean; source: RubricSource; fromYear?: number; confirmedAt?: string; legacy: boolean;
} {
  const own = rows.find((r) => r.year === year);
  if (own) {
    const legacy = !!own.legacy;
    return {
      rubric: legacy ? cloneRubric() : parseRubric(own.rubric), confirmed: !legacy && !!own.confirmedAt,
      source: 'tahun', fromYear: year, confirmedAt: legacy ? undefined : own.confirmedAt, legacy,
    };
  }
  const earlier = rows.filter((r) => r.year < year && !r.legacy).sort((a, b) => b.year - a.year)[0];
  if (earlier) return { rubric: parseRubric(earlier.rubric), confirmed: false, source: 'tahun-lepas', fromYear: earlier.year, legacy: false };
  return { rubric: cloneRubric(), confirmed: false, source: 'lalai', legacy: false };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------
export interface PajskEvidence {
  unitId?: string;
  position: string;
  aktif: boolean;
  involvement?: { level: ProgramLevel; type: Involvement; programName: string };
  achievement?: { placement: Placement; level: ProgramLevel; programName: string };
  present: number;
  meetings: number;
  assessed: Record<ManualElement, boolean>;
}

export interface PajskComponentScore {
  component: PajskComponent;
  marks: Record<PajskElement, number>;
  total: number;
  evidence: PajskEvidence;
}

export interface PajskResult {
  studentId: string;
  components: Partial<Record<PajskComponent, PajskComponentScore>>;
  /** Components whose totals were averaged, best first. */
  counted: PajskComponent[];
  /** Average of the counted component totals, on the component scale (0–110). */
  average: number;
  /** Average converted to 0–100 (KPM section 7). */
  converted: number;
  /** Ekstra kurikulum marks added on top. */
  extra: number;
  extraElement?: PajskExtraElement;
  /** Final score on 0–100: converted + extra, capped at 100. */
  final: number;
  /** 'TL' (tidak laksana) when the student took part in no PAJSK component. */
  grade: string;
  /** Things that lower the score only because data is missing. */
  gaps: string[];
}

export interface PajskInput {
  rubric: PajskRubric;
  studentIds: string[];
  units: Unit[];
  memberships: Membership[];
  attendance: StudentAttendanceSummary[];
  programs: Program[];
  assessments: PajskAssessment[];
  extras?: PajskExtra[];
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
const isPajsk = (c: Component | undefined): c is PajskComponent => !!c && c !== 'RS';

const normalise = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase();

/** Marks for the position held; an ordinary member scores as "ahli aktif" or "ahli biasa". */
export function positionMarks(r: PajskRubric, component: PajskComponent, position: string, aktif = false): number {
  const p = normalise(position);
  const hit = r.positions[component].find((x) => x.name === p);
  return Math.min(r.max.jawatan, hit ? hit.marks : aktif ? r.activeMemberMarks : r.memberMarks);
}

/** True when the position is in the rubric's table (an office holder, not an ordinary member). */
export function isOfficeHolder(r: PajskRubric, component: PajskComponent, position: string): boolean {
  const p = normalise(position);
  return r.positions[component].some((x) => x.name === p);
}

/** Jadual 10A: a fixed mark per meeting attended, full marks once `fullAt` meetings are attended. */
export function attendanceMarks(r: PajskRubric, present: number): number {
  if (present <= 0) return 0;
  if (present >= r.attendance.fullAt) return r.max.kehadiran;
  return Math.min(r.max.kehadiran, round2(present * r.attendance.perMeeting));
}

/**
 * Final-score arithmetic (KPM section 7 and 3.2), shared by the engine and by
 * what-if simulations so both always agree: best `bestOf` component totals
 * (missing ones count as zero), ÷ max × 100, plus ekstra, capped at 100.
 */
export function scoreFromTotals(r: PajskRubric, totals: readonly number[], extra: number): { average: number; converted: number; final: number } {
  const best = [...totals].sort((a, b) => b - a).slice(0, r.bestOf);
  const average = round2(best.reduce((s, t) => s + t, 0) / r.bestOf);
  const max = componentMax(r);
  const converted = max > 0 ? round2((average / max) * 100) : 0;
  const ex = totals.length ? Math.min(r.extraMax, Math.max(0, extra)) : 0;
  return { average, converted, final: Math.min(100, round2(converted + ex)) };
}

export function gradeFor(r: PajskRubric, final: number): string {
  return [...r.grades].sort((a, b) => b.min - a.min).find((g) => final >= g.min)?.grade ?? r.grades[r.grades.length - 1]?.grade ?? '-';
}

/** Computes every student's PAJSK score in one pass over the school's records. */
export function computePajsk(input: PajskInput): Map<string, PajskResult> {
  const { rubric: r } = input;
  const unitComponent = new Map(input.units.map((u) => [u.id, u.component]));

  const key = (s: string, c: PajskComponent) => `${s}|${c}`;
  const membership = new Map<string, Membership>();
  for (const m of input.memberships) if (isPajsk(m.component)) membership.set(key(m.studentId, m.component), m);
  const attendance = new Map<string, StudentAttendanceSummary>();
  for (const a of input.attendance) if (isPajsk(a.component)) attendance.set(key(a.studentId, a.component), a);
  const assessment = new Map<string, PajskAssessment>();
  for (const a of input.assessments) assessment.set(key(a.studentId, a.component), a);
  const extra = new Map<string, PajskExtra>();
  for (const e of input.extras ?? []) extra.set(e.studentId, e);

  // Best penglibatan and best achievement per student and component, from OPR records.
  type Inv = { level: ProgramLevel; type: Involvement; programName: string; marks: number };
  type Ach = { placement: Placement; level: ProgramLevel; programName: string; marks: number };
  const bestInv = new Map<string, Inv>();
  const bestAch = new Map<string, Ach>();
  for (const p of input.programs) {
    const comp = p.component ?? (p.unitId ? unitComponent.get(p.unitId) : undefined);
    if (!isPajsk(comp)) continue;
    const types = new Map<string, Involvement>();
    for (const s of p.participantIds) types.set(s, p.involvement?.[s] ?? 1);
    // Anyone placed in a competition took part as a participant (jenis I).
    for (const a of p.achievements) a.studentIds.forEach((s) => types.set(s, 1));
    for (const [s, type] of types) {
      const k = key(s, comp);
      const marks = r.involvement[p.level][type - 1] ?? 0;
      const cur = bestInv.get(k);
      if (!cur || marks > cur.marks) bestInv.set(k, { level: p.level, type, programName: p.name, marks });
    }
    for (const a of p.achievements) {
      const marks = r.achievements[p.level][a.placement];
      for (const s of a.studentIds) {
        const k = key(s, comp);
        const cur = bestAch.get(k);
        if (!cur || marks > cur.marks) bestAch.set(k, { placement: a.placement, level: p.level, programName: p.name, marks });
      }
    }
  }

  const out = new Map<string, PajskResult>();
  for (const studentId of input.studentIds) {
    const components: PajskResult['components'] = {};
    const gaps: string[] = [];
    for (const c of PAJSK_COMPONENTS) {
      const k = key(studentId, c);
      const m = membership.get(k);
      const inv = bestInv.get(k);
      const ach = bestAch.get(k);
      if (!m && !inv) { gaps.push(`Tiada penglibatan ${c}`); continue; }
      const att = attendance.get(k);
      const as = assessment.get(k);
      const aktif = !!as?.aktif;
      const marks: Record<PajskElement, number> = {
        jawatan: m ? positionMarks(r, c, m.position, aktif) : 0,
        peringkat: inv ? Math.min(r.max.peringkat, inv.marks) : 0,
        komitmen: Math.min(r.max.komitmen, Math.max(0, as?.komitmen ?? 0)),
        sumbangan: Math.min(r.max.sumbangan, Math.max(0, as?.sumbangan ?? 0)),
        kehadiran: att ? attendanceMarks(r, att.present) : 0,
        pencapaian: ach ? Math.min(r.max.pencapaian, ach.marks) : 0,
      };
      const assessed = { komitmen: as?.komitmen !== undefined, sumbangan: as?.sumbangan !== undefined };
      if (!assessed.komitmen || !assessed.sumbangan) gaps.push(`${c}: komitmen/sumbangan belum dinilai`);
      if (m && (att?.total ?? 0) < r.attendance.fullAt) {
        gaps.push(`${c}: ${att?.total ?? 0} perjumpaan direkod (markah penuh pada ${r.attendance.fullAt})`);
      }
      components[c] = {
        component: c,
        marks,
        total: round2(PAJSK_ELEMENTS.reduce((s, e) => s + marks[e], 0)),
        evidence: {
          unitId: m?.unitId,
          position: m?.position ?? '',
          aktif,
          involvement: inv ? { level: inv.level, type: inv.type, programName: inv.programName } : undefined,
          achievement: ach ? { placement: ach.placement, level: ach.level, programName: ach.programName } : undefined,
          present: att?.present ?? 0,
          meetings: att?.total ?? 0,
          assessed,
        },
      };
    }
    const ranked = PAJSK_COMPONENTS
      .filter((c) => components[c])
      .sort((a, b) => components[b]!.total - components[a]!.total || PAJSK_COMPONENTS.indexOf(a) - PAJSK_COMPONENTS.indexOf(b));
    const counted = ranked.slice(0, r.bestOf);
    // Missing components count as zero: averaging over fewer would reward joining less.
    const ex = extra.get(studentId);
    const extraMarks = ranked.length && ex ? Math.min(r.extraMax, Math.max(0, ex.marks)) : 0;
    const { average, converted, final } = scoreFromTotals(r, ranked.map((c) => components[c]!.total), extraMarks);
    out.set(studentId, {
      studentId, components, counted, average, converted,
      extra: extraMarks, extraElement: extraMarks > 0 ? ex?.element : undefined,
      final,
      grade: ranked.length ? gradeFor(r, final) : 'TL',
      gaps,
    });
  }
  return out;
}

/** Grade distribution for a set of results, in rubric order, TL last. */
export function gradeDistribution(r: PajskRubric, results: Iterable<PajskResult>): Array<{ grade: string; count: number }> {
  const counts = new Map<string, number>();
  for (const x of results) counts.set(x.grade, (counts.get(x.grade) ?? 0) + 1);
  const order = [...[...r.grades].sort((a, b) => b.min - a.min).map((g) => g.grade), 'TL'];
  return order.map((grade) => ({ grade, count: counts.get(grade) ?? 0 }));
}
