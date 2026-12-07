// PAJSK (Pentaksiran Aktiviti Jasmani, Sukan dan Kokurikulum): co-curricular score engine.
//
// Design choice: the marking tables are *data* (a per-school, per-year rubric),
// not code. KPM revises the guideline from time to time and states/districts add
// their own interpretations; a hard-coded table would silently produce wrong
// official marks the day it changes. The default below follows the structure of
// the KPM guideline (each activity scored out of 110, best two of three
// components averaged, converted to 100, graded A–E) but its detailed tables
// must be checked against the current Garis Panduan PAJSK and confirmed by the
// school before results are treated as official — the UI enforces that.
//
// Everything here is pure and storage-agnostic, so the same engine serves the
// screen, the printed slip and the CSV export.

import type { Component, Membership, Placement, Program, ProgramLevel, StudentAttendanceSummary, Unit } from './types';
import { PLACEMENTS, PROGRAM_LEVELS } from './constants';

export type PajskComponent = Exclude<Component, 'RS'>;
/** Rumah Sukan is a school-internal grouping, not a PAJSK co-curricular component. */
export const PAJSK_COMPONENTS: readonly PajskComponent[] = ['PBB', 'KP', 'SP'];

export type PajskElement = 'jawatan' | 'peringkat' | 'komitmen' | 'sumbangan' | 'kehadiran' | 'pencapaian';
export const PAJSK_ELEMENTS: readonly PajskElement[] = ['jawatan', 'peringkat', 'komitmen', 'sumbangan', 'kehadiran', 'pencapaian'];
export const PAJSK_ELEMENT_LABEL: Record<PajskElement, string> = {
  jawatan: 'Jawatan',
  peringkat: 'Peringkat penglibatan',
  komitmen: 'Komitmen',
  sumbangan: 'Sumbangan',
  kehadiran: 'Kehadiran',
  pencapaian: 'Pencapaian',
};
/** Elements a teacher assesses by hand; the rest come from existing records. */
export const MANUAL_ELEMENTS = ['komitmen', 'sumbangan'] as const;
export type ManualElement = (typeof MANUAL_ELEMENTS)[number];

export interface PajskRubric {
  version: 1;
  /** Maximum marks per element; their sum is the per-component maximum (110 by default). */
  max: Record<PajskElement, number>;
  /** Position → marks, matched case-insensitively against the membership position. */
  positions: Array<{ name: string; marks: number }>;
  /** Marks for an ordinary member or a position not in the list. */
  memberMarks: number;
  /** Highest level the student took part in → marks. Every member counts at 'sekolah'. */
  levels: Record<ProgramLevel, number>;
  /** Best placement × level → marks. */
  achievements: Record<ProgramLevel, Record<Placement, number>>;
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
}

export interface PajskAssessment {
  studentId: string;
  year: number;
  component: PajskComponent;
  komitmen?: number;
  sumbangan?: number;
  note: string;
}

// ---------------------------------------------------------------------------
// Default rubric — structure per KPM; detailed values need school confirmation.
// ---------------------------------------------------------------------------
const LEVEL_DEFAULT: Record<ProgramLevel, number> = {
  sekolah: 6, zon: 8, daerah: 10, bahagian: 12, negeri: 14, kebangsaan: 17, antarabangsa: 20,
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
      out[level][p] = off === null ? 0 : Math.max(1, LEVEL_DEFAULT[level] - off);
    }
  }
  return out;
}

export const DEFAULT_PAJSK_RUBRIC: PajskRubric = Object.freeze({
  version: 1,
  max: { jawatan: 10, peringkat: 20, komitmen: 10, sumbangan: 10, kehadiran: 40, pencapaian: 20 },
  positions: [
    { name: 'PENGERUSI', marks: 10 }, { name: 'PRESIDEN', marks: 10 }, { name: 'KETUA', marks: 10 }, { name: 'KAPTEN', marks: 10 },
    { name: 'NAIB PENGERUSI', marks: 9 }, { name: 'PENOLONG KETUA', marks: 9 }, { name: 'NAIB KAPTEN', marks: 9 },
    { name: 'SETIAUSAHA', marks: 8 }, { name: 'PENOLONG SETIAUSAHA', marks: 7 }, { name: 'BENDAHARI', marks: 7 },
    { name: 'AHLI JAWATANKUASA', marks: 6 },
  ],
  memberMarks: 3,
  levels: LEVEL_DEFAULT,
  achievements: defaultAchievements(),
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
const int = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Never throws: missing or malformed parts fall back to the default rubric. */
export function parseRubric(raw: unknown): PajskRubric {
  const d = DEFAULT_PAJSK_RUBRIC;
  const src = obj(raw);
  const max = obj(src.max);
  const levels = obj(src.levels);
  const ach = obj(src.achievements);
  const out = cloneRubric();
  for (const e of PAJSK_ELEMENTS) out.max[e] = int(max[e], 0, 100, d.max[e]);
  if (Array.isArray(src.positions)) {
    const seen = new Set<string>();
    out.positions = [];
    for (const p of src.positions) {
      const name = String(obj(p).name ?? '').trim().toUpperCase().slice(0, 60);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.positions.push({ name, marks: int(obj(p).marks, 0, 100, 0) });
    }
  }
  out.memberMarks = int(src.memberMarks, 0, 100, d.memberMarks);
  for (const l of PROGRAM_LEVELS) {
    out.levels[l] = int(levels[l], 0, 100, d.levels[l]);
    const row = obj(ach[l]);
    for (const p of PLACEMENTS) out.achievements[l][p] = int(row[p], 0, 100, d.achievements[l][p]);
  }
  out.bestOf = int(src.bestOf, 1, 3, d.bestOf);
  if (Array.isArray(src.grades)) {
    const g = src.grades
      .map((x) => ({ grade: String(obj(x).grade ?? '').trim().toUpperCase().slice(0, 4), min: int(obj(x).min, 0, 100, -1) }))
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
  for (const p of r.positions) {
    if (p.marks > r.max.jawatan) errs.push(`Jawatan ${p.name}: ${p.marks} melebihi maksimum jawatan (${r.max.jawatan}).`);
  }
  if (r.memberMarks > r.max.jawatan) errs.push(`Markah ahli biasa melebihi maksimum jawatan (${r.max.jawatan}).`);
  for (const l of PROGRAM_LEVELS) {
    if (r.levels[l] > r.max.peringkat) errs.push(`Peringkat ${l}: ${r.levels[l]} melebihi maksimum (${r.max.peringkat}).`);
    for (const p of PLACEMENTS) {
      if (r.achievements[l][p] > r.max.pencapaian) {
        errs.push(`Pencapaian ${p} peringkat ${l}: ${r.achievements[l][p]} melebihi maksimum (${r.max.pencapaian}).`);
      }
    }
  }
  if (!r.grades.some((g) => g.min === 0)) errs.push('Gred terendah mesti bermula pada 0.');
  if (new Set(r.grades.map((g) => g.grade)).size !== r.grades.length) errs.push('Nama gred berulang.');
  return errs;
}

export type RubricSource = 'tahun' | 'tahun-lepas' | 'lalai';

/** The rubric in force for a year: its own, else the latest earlier one (unconfirmed), else the default. */
export function rubricForYear(rows: PajskRubricRow[], year: number): {
  rubric: PajskRubric; confirmed: boolean; source: RubricSource; fromYear?: number; confirmedAt?: string;
} {
  const own = rows.find((r) => r.year === year);
  if (own) return { rubric: parseRubric(own.rubric), confirmed: !!own.confirmedAt, source: 'tahun', fromYear: year, confirmedAt: own.confirmedAt };
  const earlier = rows.filter((r) => r.year < year).sort((a, b) => b.year - a.year)[0];
  if (earlier) return { rubric: parseRubric(earlier.rubric), confirmed: false, source: 'tahun-lepas', fromYear: earlier.year };
  return { rubric: cloneRubric(), confirmed: false, source: 'lalai' };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------
export interface PajskEvidence {
  unitId?: string;
  position: string;
  level?: { level: ProgramLevel; programName?: string };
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
  /** Average of the counted component totals, on the component scale (0–110 by default). */
  average: number;
  /** Final score on 0–100. */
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
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const isPajsk = (c: Component | undefined): c is PajskComponent => !!c && c !== 'RS';

export function positionMarks(r: PajskRubric, position: string): number {
  const p = position.trim().toUpperCase();
  const hit = r.positions.find((x) => x.name === p);
  return Math.min(r.max.jawatan, hit ? hit.marks : r.memberMarks);
}

export function attendanceMarks(r: PajskRubric, present: number, meetings: number): number {
  if (meetings <= 0) return 0;
  return Math.round((Math.min(present, meetings) / meetings) * r.max.kehadiran);
}

export function gradeFor(r: PajskRubric, final: number): string {
  return [...r.grades].sort((a, b) => b.min - a.min).find((g) => final >= g.min)?.grade ?? r.grades[r.grades.length - 1]?.grade ?? '-';
}

const LEVEL_RANK = new Map(PROGRAM_LEVELS.map((l, i) => [l, i]));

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

  // Best level and best achievement per student and component, from OPR records.
  const bestLevel = new Map<string, { level: ProgramLevel; programName: string }>();
  const bestAch = new Map<string, { placement: Placement; level: ProgramLevel; programName: string; marks: number }>();
  for (const p of input.programs) {
    const comp = p.component ?? (p.unitId ? unitComponent.get(p.unitId) : undefined);
    if (!isPajsk(comp)) continue;
    const involved = new Set(p.participantIds);
    for (const a of p.achievements) a.studentIds.forEach((s) => involved.add(s));
    for (const s of involved) {
      const k = key(s, comp);
      const cur = bestLevel.get(k);
      if (!cur || LEVEL_RANK.get(p.level)! > LEVEL_RANK.get(cur.level)!) bestLevel.set(k, { level: p.level, programName: p.name });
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
      const lvl = bestLevel.get(k);
      const ach = bestAch.get(k);
      if (!m && !lvl) { gaps.push(`Tiada penglibatan ${c}`); continue; }
      const att = attendance.get(k);
      const as = assessment.get(k);
      // Members always count at school level; an OPR at a higher level raises it.
      const level: ProgramLevel | undefined = lvl ? lvl.level : m ? 'sekolah' : undefined;
      const marks: Record<PajskElement, number> = {
        jawatan: m ? positionMarks(r, m.position) : 0,
        peringkat: level ? Math.min(r.max.peringkat, r.levels[level]) : 0,
        komitmen: Math.min(r.max.komitmen, Math.max(0, as?.komitmen ?? 0)),
        sumbangan: Math.min(r.max.sumbangan, Math.max(0, as?.sumbangan ?? 0)),
        kehadiran: att ? attendanceMarks(r, att.present, att.total) : 0,
        pencapaian: ach ? Math.min(r.max.pencapaian, ach.marks) : 0,
      };
      const assessed = { komitmen: as?.komitmen !== undefined, sumbangan: as?.sumbangan !== undefined };
      if (!assessed.komitmen || !assessed.sumbangan) gaps.push(`${c}: komitmen/sumbangan belum dinilai`);
      components[c] = {
        component: c,
        marks,
        total: PAJSK_ELEMENTS.reduce((s, e) => s + marks[e], 0),
        evidence: {
          unitId: m?.unitId,
          position: m?.position ?? '',
          level: level ? { level, programName: lvl?.programName } : undefined,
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
    const average = round2(counted.reduce((s, c) => s + components[c]!.total, 0) / r.bestOf);
    const max = componentMax(r);
    const final = max > 0 ? round2((average / max) * 100) : 0;
    out.set(studentId, {
      studentId, components, counted, average, final,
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
