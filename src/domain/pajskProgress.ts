// PAJSK progress over the school year, from the monthly snapshots the digest e-mail stores.
//
// Shared by the Edge Function (month-on-month line in the e-mail) and the web app
// (Laporan Kemajuan PAJSK, printed by the PK before budget and renewal decisions).
// Pure: no I/O, no clock.
import type { PajskResult } from './pajsk.ts';
import type { Component, MeetingSummary, Membership, Student, Unit } from './types.ts';

/** One month: every graded student's [final score, grade], and who was one action away. */
export interface PajskSnapshot {
  grades: Record<string, [number, string]>;
  near: string[];
}

export interface PajskSnapshotRow {
  month: string;   // "2027-03"
  data: PajskSnapshot;
}

/** Month-on-month change (stored in the e-mail payload, hence snake_case). */
export interface SnapshotComparison {
  since: string;
  improved: number;
  from_list: number;
  down: number;
  avg_delta: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Snapshot of computed results (TL students are left out: they have no grade to compare). */
export function snapshotOf(results: Iterable<PajskResult>, near: readonly string[]): PajskSnapshot {
  const grades: PajskSnapshot['grades'] = {};
  for (const r of results) if (r.grade !== 'TL') grades[r.studentId] = [r.final, r.grade];
  return { grades, near: [...near] };
}

/** Compares two snapshots; `only` limits it to some students (an advisor's units). */
export function compareSnapshots(
  gradeOrder: readonly string[], since: string, prev: PajskSnapshot, cur: PajskSnapshot, only?: ReadonlySet<string>,
): SnapshotComparison {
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
  return { since, improved, from_list: fromList, down, avg_delta: n ? r2(sum / n) : 0 };
}

// ---------------------------------------------------------------------------
// Year report
// ---------------------------------------------------------------------------
export interface ProgressMonth {
  month: string;          // "2027-03", or 'sekarang' for today's live figures
  graded: number;
  grades: Record<string, number>;
  /** Share of graded students at the second-best grade or better (B and above under KPM). */
  goodShare: number;
  near: number;
  average: number;
}

export interface ProgressStudent {
  id: string;
  name: string;
  className: string;
  from: [number, string];
  to: [number, string];
  /** Was on a monthly "one action away" list at some point. */
  listed: boolean;
}

export interface ProgressUnit {
  unitId: string;
  name: string;
  component: Component;
  /** Members compared (graded at the start and now). */
  compared: number;
  improved: number;
  avgDelta: number;
  meetings: number;
}

export interface ProgressReport {
  from: string;
  months: ProgressMonth[];
  start: ProgressMonth;
  now: ProgressMonth;
  /** Students graded both at their first snapshot and now. */
  compared: number;
  improved: number;
  /** ... of whom were on a monthly list. */
  listed: number;
  down: number;
  avgDelta: number;
  students: ProgressStudent[];
  units: ProgressUnit[];
}

export interface ProgressInput {
  /** Grades best first (rubric bands sorted by minimum, descending). */
  gradeOrder: readonly string[];
  snapshots: readonly PajskSnapshotRow[];
  /** Today's live figures (from the same engine). */
  current: PajskSnapshot;
  students: readonly Pick<Student, 'id' | 'name' | 'className'>[];
  units: readonly Unit[];
  memberships: readonly Membership[];
  meetings: readonly Pick<MeetingSummary, 'unitId'>[];
}

function month(label: string, s: PajskSnapshot, gradeOrder: readonly string[]): ProgressMonth {
  const grades: Record<string, number> = {};
  let sum = 0;
  const all = Object.values(s.grades);
  for (const [final, g] of all) {
    grades[g] = (grades[g] ?? 0) + 1;
    sum += final;
  }
  const good = new Set(gradeOrder.slice(0, 2));
  const goodN = all.filter(([, g]) => good.has(g)).length;
  return {
    month: label, graded: all.length, grades, near: s.near.length,
    goodShare: all.length ? r2((goodN / all.length) * 100) : 0, average: all.length ? r2(sum / all.length) : 0,
  };
}

/**
 * The year's progress: each student's first snapshot (so a student who joined in
 * June is compared from June) against today's live result. Null before the first
 * monthly snapshot exists.
 */
export function buildProgressReport(input: ProgressInput): ProgressReport | null {
  const snaps = [...input.snapshots].sort((a, b) => a.month.localeCompare(b.month));
  if (!snaps.length) return null;
  const { gradeOrder, current } = input;
  const rank = (g: string) => gradeOrder.indexOf(g);

  const baseline = new Map<string, [number, string]>();
  for (const s of snaps) for (const [id, v] of Object.entries(s.data.grades)) if (!baseline.has(id)) baseline.set(id, v);
  // "On the list" only counts while the student was still at their starting grade:
  // the list pointed at the very step they later took.
  const listed = new Set<string>();
  for (const s of snaps) for (const id of s.data.near) if (s.data.grades[id]?.[1] === baseline.get(id)?.[1]) listed.add(id);

  const student = new Map(input.students.map((s) => [s.id, s]));
  const deltas = new Map<string, number>();
  const up = new Set<string>();
  const students: ProgressStudent[] = [];
  let down = 0;
  for (const [id, to] of Object.entries(current.grades)) {
    const from = baseline.get(id);
    const s = student.get(id);
    if (!from || !s) continue;   // new this month, or no longer active
    deltas.set(id, to[0] - from[0]);
    const a = rank(from[1]), b = rank(to[1]);
    if (a < 0 || b < 0) continue;
    if (b < a) {
      up.add(id);
      students.push({ id, name: s.name, className: s.className, from, to, listed: listed.has(id) });
    } else if (b > a) down++;
  }
  students.sort((x, y) => x.className.localeCompare(y.className, 'ms', { numeric: true }) || x.name.localeCompare(y.name, 'ms'));

  const meetings = new Map<string, number>();
  for (const m of input.meetings) meetings.set(m.unitId, (meetings.get(m.unitId) ?? 0) + 1);
  const membersOf = new Map<string, string[]>();
  for (const m of input.memberships) {
    if (!deltas.has(m.studentId)) continue;
    membersOf.set(m.unitId, [...(membersOf.get(m.unitId) ?? []), m.studentId]);
  }
  const units: ProgressUnit[] = input.units
    .filter((u) => u.component !== 'RS' && membersOf.has(u.id))
    .map((u) => {
      const ids = membersOf.get(u.id)!;
      return {
        unitId: u.id, name: u.name, component: u.component, compared: ids.length,
        improved: ids.filter((id) => up.has(id)).length,
        avgDelta: r2(ids.reduce((t, id) => t + deltas.get(id)!, 0) / ids.length),
        meetings: meetings.get(u.id) ?? 0,
      };
    })
    // Most active first (meetings are the unit's own doing), then the share of members who moved up.
    .sort((a, b) => b.meetings - a.meetings || b.improved / b.compared - a.improved / a.compared
      || b.avgDelta - a.avgDelta || a.name.localeCompare(b.name, 'ms'));

  const months = snaps.map((s) => month(s.month, s.data, gradeOrder));
  const now = month('sekarang', current, gradeOrder);
  const all = [...deltas.values()];
  return {
    from: snaps[0]!.month, months: [...months, now], start: months[0]!, now,
    compared: deltas.size, improved: up.size, listed: students.filter((s) => s.listed).length, down,
    avgDelta: all.length ? r2(all.reduce((t, d) => t + d, 0) / all.length) : 0,
    students, units,
  };
}
