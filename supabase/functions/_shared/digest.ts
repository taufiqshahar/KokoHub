// Monthly PAJSK digest: "this month, N students can move up a grade with one action".
//
// Runs the SAME engine as the web app (src/domain), so the e-mail and the
// "Peluang naik gred" tab always agree. Pure builder + injected orchestration.
import {
  computePajsk, isCurrentRubric, parseRubric, rubricForYear,
  type PajskAssessment, type PajskComponent, type PajskExtra, type PajskExtraElement, type PajskRubricRow,
} from '../../../src/domain/pajsk.ts';
import { describeLever, gradeUpgrades, upgradeCounts, type UpgradeLeverKind } from '../../../src/domain/pajskUpgrade.ts';
import type { Component, Membership, Placement, Program, ProgramLevel, StudentAttendanceSummary, Unit } from '../../../src/domain/types.ts';

/** A school owed this month's digest (public.pajsk_digest_due). */
export interface DueSchool {
  school_id: string;
  school_name: string;
  year: number;
  month: string;          // "2027-03", Malaysia time
  pro: boolean;
  /** Pro school with advisor digests on: build one per guru penasihat. */
  advisors: boolean;
  recipients: string[];
}

/** public.pajsk_digest_input — the school's records in the engine's shape. */
export interface DigestInput {
  rubrics: Array<{ year: number; rubric: unknown; confirmedAt: string | null }>;
  students: Array<{ id: string; name: string; className: string }>;
  units: Array<{ id: string; component: Component; name: string; active: boolean }>;
  memberships: Array<{ studentId: string; unitId: string; component: Component; position: string }>;
  attendance: Array<{ studentId: string; component: Component; present: number; total: number }>;
  programs: Array<{
    id: string; name: string; level: ProgramLevel; component: Component | null; unitId: string | null;
    participantIds: string[]; involvement: Record<string, number>;
    achievements: Array<{ placement: Placement; studentIds: string[] }>;
  }>;
  assessments: Array<{ studentId: string; component: PajskComponent; komitmen: number | null; sumbangan: number | null; aktif: boolean }>;
  extras: Array<{ studentId: string; element: PajskExtraElement; marks: number }>;
  /** Advisors of PAJSK units this year who can receive e-mail; one row per unit advised. */
  advisors?: Array<{ teacherId: string; name: string; unitId: string }>;
  /** Last month's snapshot of the same school year (public.pajsk_digest_previous), if any. */
  previous?: { month: string; data: DigestSnapshot } | null;
}

/** Stored each month so the next digest can show what changed. */
export interface DigestSnapshot {
  /** Every graded student: [final score, grade]. */
  grades: Record<string, [number, string]>;
  /** Students who were one action from the next grade. */
  near: string[];
}

/** What changed since the previous digest. */
export interface DigestProgress {
  since: string;            // "2027-03"
  improved: number;         // moved up at least one grade
  from_list: number;        // ... of whom were on last month's list
  down: number;             // moved down (data corrections, rubric change)
  avg_delta: number;        // mean change in final score, students in both months
}

export interface DigestStudent {
  name: string;
  class_name: string;
  final: number;
  grade: string;
  next: string;
  action: string;
}

/** Stored in billing_notifications.payload and rendered by emails.ts. */
export interface DigestPayload {
  school_name: string;
  year: number;
  month: string;
  pro: boolean;
  confirmed: boolean;
  /** Students with a PAJSK grade (not TL). */
  graded: number;
  grades: Record<string, number>;
  /** Students who move up a grade with one action. */
  near: number;
  to_b: number;
  counts: Record<UpgradeLeverKind, number>;
  /** Pro only: the closest students first. */
  top: DigestStudent[];
  /** Advisors who get their own units' list this month. */
  advisors: number;
  progress?: DigestProgress;
}

export interface AdvisorStudent extends DigestStudent {
  unit: string;
}

/** One guru penasihat's digest: only their units' students, only actions that are theirs. */
export interface AdvisorPayload {
  school_name: string;
  year: number;
  month: string;
  confirmed: boolean;
  teacher_name: string;
  units: string[];
  near: number;
  rows: AdvisorStudent[];
  /** Students of this teacher's units who moved up since the previous digest. */
  progress?: { since: string; improved: number };
}

export const DIGEST_TOP = 10;
export const ADVISOR_ROWS = 40;

export type DigestBuild = {
  payload: DigestPayload;
  skip?: string;
  advisors: Array<{ teacherId: string; payload: AdvisorPayload }>;
  snapshot: DigestSnapshot;
};

/** Pure: compares two snapshots; `only` limits it to some students (an advisor's units). */
export function compareSnapshots(
  gradeOrder: readonly string[], since: string, prev: DigestSnapshot, cur: DigestSnapshot, only?: ReadonlySet<string>,
): DigestProgress {
  const rank = (g: string) => gradeOrder.indexOf(g);   // 0 = best
  const wasNear = new Set(prev.near);
  let improved = 0, fromList = 0, down = 0, sum = 0, n = 0;
  for (const [id, [final, grade]] of Object.entries(cur.grades)) {
    if (only && !only.has(id)) continue;
    const before = prev.grades[id];
    if (!before) continue;
    n++;
    sum += final - before[0];
    const a = rank(before[1]), b = rank(grade);
    if (a < 0 || b < 0) continue;   // grade not in today's rubric
    if (b < a) {
      improved++;
      if (wasNear.has(id)) fromList++;
    } else if (b > a) down++;
  }
  return { since, improved, from_list: fromList, down, avg_delta: n ? Math.round((sum / n) * 100) / 100 : 0 };
}

/** Pure: the school's records → this month's digest, or the reason not to send one. */
export function buildDigest(school: DueSchool, input: DigestInput): DigestBuild {
  const rows: PajskRubricRow[] = input.rubrics.map((r) => ({
    year: r.year, rubric: parseRubric(r.rubric), confirmedAt: r.confirmedAt ?? undefined, legacy: !isCurrentRubric(r.rubric),
  }));
  const { rubric, confirmed } = rubricForYear(rows, school.year);

  const units: Unit[] = input.units.map((u) => ({ ...u, maxMembers: 0, registrationOpen: false }));
  const memberships: Membership[] = input.memberships.map((m, i) => ({
    id: `m${i}`, year: school.year, positionRank: 99, ...m,
  }));
  const attendance: StudentAttendanceSummary[] = input.attendance.map((a) => ({ ...a, present: Number(a.present), total: Number(a.total) }));
  const programs: Program[] = input.programs.map((p) => ({
    id: p.id, createdAt: '', year: school.year, type: 'program', name: p.name, level: p.level,
    startDate: '', venue: '', preparedByName: '', photos: [], teacherIds: [],
    component: p.component ?? undefined, unitId: p.unitId ?? undefined, participantIds: p.participantIds,
    involvement: Object.fromEntries(Object.entries(p.involvement)
      .filter(([, v]) => v === 2 || v === 3)) as Record<string, 1 | 2 | 3>,
    achievements: p.achievements.map((a) => ({ placement: a.placement, kind: 'individu', studentIds: a.studentIds })),
  }));
  const assessments: PajskAssessment[] = input.assessments.map((a) => ({
    studentId: a.studentId, year: school.year, component: a.component,
    komitmen: a.komitmen ?? undefined, sumbangan: a.sumbangan ?? undefined, aktif: !!a.aktif, note: '',
  }));
  const extras: PajskExtra[] = input.extras.map((e) => ({ ...e, year: school.year, note: '' }));

  const results = computePajsk({
    rubric, studentIds: input.students.map((s) => s.id), units, memberships, attendance, programs, assessments, extras,
  });
  const hints = gradeUpgrades(rubric, results.values());
  const actionable = hints.filter((h) => h.levers.some((l) => l.enough));

  const grades: Record<string, number> = {};
  const snapshot: DigestSnapshot = { grades: {}, near: actionable.map((h) => h.studentId) };
  let graded = 0;
  for (const r of results.values()) {
    if (r.grade === 'TL') continue;
    graded++;
    grades[r.grade] = (grades[r.grade] ?? 0) + 1;
    snapshot.grades[r.studentId] = [r.final, r.grade];
  }
  const gradeOrder = [...rubric.grades].sort((a, b) => b.min - a.min).map((g) => g.grade);
  const prev = input.previous ?? null;
  const progressFor = (only?: ReadonlySet<string>) =>
    prev && prev.month < school.month ? compareSnapshots(gradeOrder, prev.month, prev.data, snapshot, only) : undefined;

  const student = new Map(input.students.map((s) => [s.id, s]));
  const unitName = new Map(input.units.map((u) => [u.id, u.name]));
  const top: DigestStudent[] = school.pro
    ? actionable.slice(0, DIGEST_TOP).map((h) => {
      const comps = results.get(h.studentId)?.components;
      const unitOf = (c: PajskComponent) => {
        const id = comps?.[c]?.evidence.unitId;
        return id ? unitName.get(id) ?? c : c;
      };
      const lever = h.levers.find((l) => l.enough)!;
      const s = student.get(h.studentId);
      return { name: s?.name ?? '—', class_name: s?.className ?? '', final: h.final, grade: h.grade, next: h.next, action: describeLever(lever, unitOf) };
    })
    : [];

  // Per advisor: students of the units they advise whose one-step action is theirs to take
  // (ekstra kurikulum is the PK's, so it is left out).
  const advisors: DigestBuild['advisors'] = [];
  if (school.advisors) {
    const byTeacher = new Map<string, { name: string; units: Set<string> }>();
    for (const a of input.advisors ?? []) {
      const t = byTeacher.get(a.teacherId) ?? { name: a.name, units: new Set<string>() };
      t.units.add(a.unitId);
      byTeacher.set(a.teacherId, t);
    }
    for (const [teacherId, t] of byTeacher) {
      const rows: AdvisorStudent[] = [];
      for (const h of actionable) {
        const comps = results.get(h.studentId)?.components;
        const mine = (c: PajskComponent) => {
          const id = comps?.[c]?.evidence.unitId;
          return !!id && t.units.has(id);
        };
        const lever = h.levers.find((l) => l.enough && l.kind !== 'ekstra' && l.components.some(mine));
        if (!lever) continue;
        const unitOf = (c: PajskComponent) => {
          const id = comps?.[c]?.evidence.unitId;
          return id ? unitName.get(id) ?? c : c;
        };
        const s = student.get(h.studentId);
        rows.push({
          name: s?.name ?? '—', class_name: s?.className ?? '', unit: unitOf(lever.components.find(mine)!),
          final: h.final, grade: h.grade, next: h.next, action: describeLever(lever, unitOf),
        });
      }
      if (!rows.length) continue;
      const theirs = new Set(input.memberships.filter((m) => t.units.has(m.unitId)).map((m) => m.studentId));
      const p = progressFor(theirs);
      advisors.push({
        teacherId,
        payload: {
          school_name: school.school_name, year: school.year, month: school.month, confirmed, teacher_name: t.name,
          units: [...t.units].map((u) => unitName.get(u) ?? u).sort(), near: rows.length, rows: rows.slice(0, ADVISOR_ROWS),
          ...(p && p.improved > 0 ? { progress: { since: p.since, improved: p.improved } } : {}),
        },
      });
    }
  }

  const payload: DigestPayload = {
    school_name: school.school_name, year: school.year, month: school.month, pro: school.pro, confirmed,
    graded, grades, near: actionable.length, to_b: actionable.filter((h) => h.next === 'B').length,
    counts: upgradeCounts(actionable), top, advisors: advisors.length,
  };
  const progress = progressFor();
  if (progress) payload.progress = progress;
  if (!input.students.length) return { payload, skip: 'Tiada murid aktif', advisors: [], snapshot };
  if (!graded) return { payload, skip: 'Tiada data PAJSK lagi', advisors: [], snapshot };
  if (!payload.near) return { payload, skip: 'Tiada murid yang boleh naik gred dengan satu tindakan', advisors: [], snapshot };
  return { payload, advisors, snapshot };
}

export interface DigestDeps {
  due(): Promise<DueSchool[]>;
  input(schoolId: string, year: number): Promise<DigestInput>;
  /** The previous snapshot of this school year, or null. */
  previous(schoolId: string, year: number): Promise<{ month: string; data: DigestSnapshot } | null>;
  /** Stores this month's snapshot; called only once the month is recorded. */
  snapshot(schoolId: string, month: string, year: number, data: DigestSnapshot): Promise<void>;
  /** Records the month (PK digest + advisor digests, one transaction); `pending` = e-mails to send. */
  enqueue(
    schoolId: string, month: string, payload: DigestPayload, skipReason: string | undefined,
    advisors: DigestBuild['advisors'],
  ): Promise<{ recorded: boolean; pending: number }>;
  log?(msg: string, extra?: unknown): void;
}

/**
 * Enqueues this month's digests (PK + advisors) for every school owed one; returns
 * how many e-mails are now waiting to be sent. One school's
 * failure never blocks the others: a read error is retried on the next run; a
 * build error (deterministic) is recorded as skipped so the operator sees it.
 */
export async function enqueueDigests(deps: DigestDeps): Promise<number> {
  let enqueued = 0;
  for (const school of await deps.due()) {
    let input: DigestInput;
    try {
      const [records, previous] = await Promise.all([
        deps.input(school.school_id, school.year), deps.previous(school.school_id, school.year),
      ]);
      input = { ...records, previous };
    } catch (e) {
      deps.log?.('digest input failed', { school: school.school_id, error: String(e) });
      continue;
    }
    let built: DigestBuild;
    try {
      built = buildDigest(school, input);
    } catch (e) {
      deps.log?.('digest build failed', { school: school.school_id, error: String(e) });
      built = {
        payload: { school_name: school.school_name, year: school.year, month: school.month, pro: school.pro, confirmed: false,
          graded: 0, grades: {}, near: 0, to_b: 0, counts: { aktif: 0, penilaian: 0, kehadiran: 0, penglibatan: 0, ekstra: 0 },
          top: [], advisors: 0 },
        skip: `Ralat menjana laporan: ${e instanceof Error ? e.message : String(e)}`.slice(0, 400),
        advisors: [],
        snapshot: { grades: {}, near: [] },
      };
    }
    let recorded = false;
    try {
      const r = await deps.enqueue(school.school_id, school.month, built.payload, built.skip, built.advisors);
      enqueued += r.pending;
      recorded = r.recorded;
    } catch (e) {
      deps.log?.('digest enqueue failed', { school: school.school_id, error: String(e) });
    }
    // A missing snapshot only means next month compares against an older one.
    if (recorded && Object.keys(built.snapshot.grades).length) {
      await deps.snapshot(school.school_id, school.month, school.year, built.snapshot)
        .catch((e) => deps.log?.('digest snapshot failed', { school: school.school_id, error: String(e) }));
    }
  }
  return enqueued;
}
