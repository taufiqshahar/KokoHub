// "Peluang naik gred": which students are close to the next PAJSK grade, and
// which single action would get them there.
//
// Every what-if is scored with `scoreFromTotals`, the same arithmetic the engine
// uses, so a suggestion never promises a grade the real computation would not
// give. Each lever changes one thing only; combinations are left to the teacher.
//
// Pure and storage-agnostic, like the engine.

import { PROGRAM_LEVEL_LABEL, PROGRAM_LEVELS } from './constants.ts';
import type { ProgramLevel } from './types.ts';
import {
  attendanceMarks, gradeFor, isOfficeHolder, PAJSK_COMPONENTS, positionMarks, round2, scoreFromTotals,
  type PajskComponent, type PajskResult, type PajskRubric,
} from './pajsk.ts';

export type UpgradeLeverKind = 'aktif' | 'penilaian' | 'kehadiran' | 'penglibatan' | 'ekstra';
export const UPGRADE_LEVER_KINDS: readonly UpgradeLeverKind[] = ['aktif', 'penilaian', 'kehadiran', 'penglibatan', 'ekstra'];
export const UPGRADE_LEVER_LABEL: Record<UpgradeLeverKind, string> = {
  aktif: 'Tanda ahli aktif',
  penilaian: 'Lengkapkan penilaian',
  kehadiran: 'Hadir perjumpaan',
  penglibatan: 'Penglibatan luar sekolah',
  ekstra: 'Ekstra kurikulum',
};

export interface UpgradeLever {
  kind: UpgradeLeverKind;
  /** Components the action applies to (empty for ekstra kurikulum). */
  components: PajskComponent[];
  /**
   * What is needed: meetings to attend (kehadiran), komitmen + sumbangan marks
   * (penilaian) or ekstra kurikulum marks (ekstra). Absent for aktif/penglibatan.
   */
  need?: number;
  /** Penglibatan: the lowest level whose jenis I marks are enough (or the best tried). */
  level?: ProgramLevel;
  /** Final score after this action alone. */
  final: number;
  /** True when this action alone reaches the next grade. */
  enough: boolean;
}

export interface UpgradeHint {
  studentId: string;
  final: number;
  grade: string;
  next: string;
  /** Minimum final score of the next grade. */
  target: number;
  /** Marks (on /100) still needed. */
  gap: number;
  /** Actions that raise the score, sufficient ones first. */
  levers: UpgradeLever[];
}

export interface UpgradeOptions {
  /**
   * Only students within this many marks (on /100) of the next grade. Default 5:
   * further away, a "single action" means something large (eight ekstra marks, a
   * state-level event) and the list stops being a to-do list.
   */
  nearGap?: number;
  /**
   * Highest level a penglibatan suggestion may name. Default 'daerah': a school can
   * enter a student at zon or daerah level; higher levels depend on winning first,
   * so suggesting them would not be an action the school can take.
   */
  maxLevel?: ProgramLevel;
}

/** Students within `nearGap` of the next grade, with the single actions that would get them there, closest first. */
export function gradeUpgrades(r: PajskRubric, results: Iterable<PajskResult>, opts: UpgradeOptions = {}): UpgradeHint[] {
  const nearGap = opts.nearGap ?? 5;
  const levels = PROGRAM_LEVELS.slice(1, PROGRAM_LEVELS.indexOf(opts.maxLevel ?? 'daerah') + 1); // sekolah earns nothing
  const bands = [...r.grades].sort((a, b) => a.min - b.min);
  const out: UpgradeHint[] = [];

  for (const res of results) {
    if (res.grade === 'TL') continue;
    const above = bands.find((b) => b.min > res.final);
    if (!above) continue;
    const target = above.min;
    const comps = PAJSK_COMPONENTS.filter((c) => res.components[c]);
    const base = new Map(comps.map((c) => [c, res.components[c]!.total]));
    const score = (delta: Partial<Record<PajskComponent, number>> = {}, extra = res.extra) =>
      scoreFromTotals(r, comps.map((c) => round2(base.get(c)! + (delta[c] ?? 0))), extra).final;
    const lever = (kind: UpgradeLeverKind, components: PajskComponent[], final: number, more: Partial<UpgradeLever> = {}): UpgradeLever =>
      ({ kind, components, final, enough: final >= target, ...more });
    /** Smallest n in 1..max whose score reaches the target, else max. */
    const smallest = (max: number, at: (n: number) => number) => {
      for (let n = 1; n <= max; n++) if (at(n) >= target) return { need: n, final: at(n) };
      return { need: max, final: at(max) };
    };
    const levers: UpgradeLever[] = [];

    // Ordinary members the advisor has not marked "ahli aktif", in every component at once.
    const aktif: Partial<Record<PajskComponent, number>> = {};
    for (const c of comps) {
      const x = res.components[c]!;
      if (!x.evidence.unitId || x.evidence.aktif || isOfficeHolder(r, c, x.evidence.position)) continue;
      const d = positionMarks(r, c, x.evidence.position, true) - x.marks.jawatan;
      if (d > 0) aktif[c] = d;
    }
    if (Object.keys(aktif).length) levers.push(lever('aktif', Object.keys(aktif) as PajskComponent[], score(aktif)));

    // Per component: keep the best option of each kind.
    const best = (options: UpgradeLever[]) => {
      const pick = options
        .filter((o) => o.final > res.final)
        .sort((a, b) => Number(b.enough) - Number(a.enough) || (a.enough ? (a.need ?? 0) - (b.need ?? 0) : b.final - a.final))[0];
      if (pick) levers.push(pick);
    };

    best(comps.flatMap((c) => {
      const x = res.components[c]!;
      const missing = (x.evidence.assessed.komitmen ? 0 : r.max.komitmen) + (x.evidence.assessed.sumbangan ? 0 : r.max.sumbangan);
      if (!missing) return [];
      const s = smallest(missing, (n) => score({ [c]: n }));
      return [lever('penilaian', [c], s.final, { need: s.need })];
    }));

    best(comps.flatMap((c) => {
      const x = res.components[c]!;
      const left = r.attendance.fullAt - x.evidence.present;
      if (left <= 0 || x.marks.kehadiran >= r.max.kehadiran) return [];
      const s = smallest(left, (n) => score({ [c]: attendanceMarks(r, x.evidence.present + n) - x.marks.kehadiran }));
      return [lever('kehadiran', [c], s.final, { need: s.need })];
    }));

    best(comps.flatMap((c) => {
      const x = res.components[c]!;
      // Lowest allowed level whose jenis I marks beat what the student already has.
      const tries = levels
        .map((l) => ({ l, d: Math.min(r.max.peringkat, r.involvement[l][0]) - x.marks.peringkat }))
        .filter((t) => t.d > 0)
        .sort((a, b) => a.d - b.d);
      // Else the largest gain, naming the lowest level that gives it.
      const hit = tries.find((t) => score({ [c]: t.d }) >= target) ?? tries.reduce<(typeof tries)[number] | undefined>((a, t) => (!a || t.d > a.d ? t : a), undefined);
      return hit ? [lever('penglibatan', [c], score({ [c]: hit.d }), { level: hit.l })] : [];
    }));

    if (res.extra < r.extraMax) {
      const s = smallest(r.extraMax - res.extra, (n) => score({}, res.extra + n));
      if (s.final > res.final) levers.push(lever('ekstra', [], s.final, { need: res.extra + s.need }));
    }

    const gap = round2(target - res.final);
    if (gap > nearGap) continue;
    levers.sort((a, b) => Number(b.enough) - Number(a.enough) || UPGRADE_LEVER_KINDS.indexOf(a.kind) - UPGRADE_LEVER_KINDS.indexOf(b.kind));
    out.push({ studentId: res.studentId, final: res.final, grade: res.grade, next: gradeFor(r, target), target, gap, levers });
  }
  return out.sort((a, b) => a.gap - b.gap || a.studentId.localeCompare(b.studentId));
}

/** How many students one action alone would lift, per kind. */
export function upgradeCounts(hints: readonly UpgradeHint[]): Record<UpgradeLeverKind, number> {
  const counts = Object.fromEntries(UPGRADE_LEVER_KINDS.map((k) => [k, 0])) as Record<UpgradeLeverKind, number>;
  for (const h of hints) for (const k of new Set(h.levers.filter((l) => l.enough).map((l) => l.kind))) counts[k]++;
  return counts;
}

/** One line a teacher can act on, e.g. "Hadir 2 perjumpaan lagi (PENGAKAP)". `unitOf` names a component's unit. */
export function describeLever(l: UpgradeLever, unitOf: (c: PajskComponent) => string): string {
  const where = l.components.map(unitOf).join(', ');
  switch (l.kind) {
    case 'aktif': return `Tanda ahli aktif (${where})`;
    case 'penilaian': return `Nilai komitmen + sumbangan, sekurang-kurangnya ${l.need} markah (${where})`;
    case 'kehadiran': return `Hadir ${l.need} perjumpaan lagi (${where})`;
    case 'penglibatan': return `Sertai 1 program peringkat ${PROGRAM_LEVEL_LABEL[l.level ?? 'zon'].toLowerCase()} sebagai peserta (${where})`;
    case 'ekstra': return `Ekstra kurikulum ${l.need} markah`;
  }
}
