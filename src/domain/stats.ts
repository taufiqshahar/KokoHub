// Pure analytics used by the dashboard, unit profile and student profile.
// All functions are deterministic and side-effect free (unit-tested).

import type {
  Component, MeetingSummary, Membership, Student, StudentAttendanceSummary, Unit,
} from './types';
import { COMPONENTS } from './constants';

export interface Ratio {
  present: number;
  total: number;
  /** null when there is no data (avoid showing a misleading 0%). */
  pct: number | null;
}

export function ratio(present: number, total: number): Ratio {
  return { present, total, pct: total > 0 ? (present / total) * 100 : null };
}

function sum<T>(items: readonly T[], f: (t: T) => number): number {
  let s = 0;
  for (const it of items) s += f(it);
  return s;
}

export function overallAttendance(meetings: readonly MeetingSummary[]): Ratio {
  return ratio(sum(meetings, (m) => m.present), sum(meetings, (m) => m.total));
}

/** Suggest the next meeting number for a unit in a year (max + 1). */
export function nextMeetingNo(meetings: readonly MeetingSummary[], unitId: string, year: number): number {
  let max = 0;
  for (const m of meetings) if (m.unitId === unitId && m.year === year && m.meetingNo > max) max = m.meetingNo;
  return max + 1;
}

export interface UnitStat {
  unit: Unit;
  members: number;
  reports: number;
  attendance: Ratio;
  lastDate?: string;
  meetingNos: Set<number>;
}

export function unitStats(
  units: readonly Unit[],
  memberships: readonly Membership[],
  meetings: readonly MeetingSummary[],
): UnitStat[] {
  const byUnit = new Map<string, UnitStat>();
  for (const u of units) {
    byUnit.set(u.id, { unit: u, members: 0, reports: 0, attendance: ratio(0, 0), meetingNos: new Set() });
  }
  for (const ms of memberships) {
    const s = byUnit.get(ms.unitId);
    if (s) s.members += 1;
  }
  const acc = new Map<string, { p: number; t: number }>();
  for (const m of meetings) {
    const s = byUnit.get(m.unitId);
    if (!s) continue;
    s.reports += 1;
    s.meetingNos.add(m.meetingNo);
    if (!s.lastDate || m.date > s.lastDate) s.lastDate = m.date;
    const a = acc.get(m.unitId) ?? { p: 0, t: 0 };
    a.p += m.present;
    a.t += m.total;
    acc.set(m.unitId, a);
  }
  for (const [id, a] of acc) {
    const s = byUnit.get(id);
    if (s) s.attendance = ratio(a.p, a.t);
  }
  return [...byUnit.values()];
}

export interface ComponentStat {
  component: Component;
  attendance: Ratio;
  reports: number;
  unitsReported: number;
  unitsTotal: number;
}

export function componentStats(stats: readonly UnitStat[]): ComponentStat[] {
  return COMPONENTS.map((component) => {
    const inC = stats.filter((s) => s.unit.component === component && s.unit.active);
    return {
      component,
      attendance: ratio(sum(inC, (s) => s.attendance.present), sum(inC, (s) => s.attendance.total)),
      reports: sum(inC, (s) => s.reports),
      unitsReported: inC.filter((s) => s.reports > 0).length,
      unitsTotal: inC.length,
    };
  });
}

export interface MonthPoint {
  month: string; // yyyy-mm
  reports: number;
  attendance: Ratio;
}

export function monthlyTrend(meetings: readonly MeetingSummary[]): MonthPoint[] {
  const map = new Map<string, { r: number; p: number; t: number }>();
  for (const m of meetings) {
    const key = m.date.slice(0, 7);
    const a = map.get(key) ?? { r: 0, p: 0, t: 0 };
    a.r += 1;
    a.p += m.present;
    a.t += m.total;
    map.set(key, a);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, a]) => ({ month, reports: a.r, attendance: ratio(a.p, a.t) }));
}

export interface StudentRate {
  student: Student;
  attendance: Ratio;
}

/** Overall attendance per active student across all components. */
export function studentRates(
  students: readonly Student[],
  summaries: readonly StudentAttendanceSummary[],
): StudentRate[] {
  const acc = new Map<string, { p: number; t: number }>();
  for (const s of summaries) {
    const a = acc.get(s.studentId) ?? { p: 0, t: 0 };
    a.p += s.present;
    a.t += s.total;
    acc.set(s.studentId, a);
  }
  return students
    .filter((s) => s.status === 'aktif')
    .map((student) => {
      const a = acc.get(student.id) ?? { p: 0, t: 0 };
      return { student, attendance: ratio(a.p, a.t) };
    });
}

/** Students below the threshold who have at least one recorded session. Worst first. */
export function lowAttendance(rates: readonly StudentRate[], thresholdPct: number): StudentRate[] {
  return rates
    .filter((r) => r.attendance.pct !== null && r.attendance.pct < thresholdPct)
    .sort((a, b) => (a.attendance.pct ?? 0) - (b.attendance.pct ?? 0) || a.student.name.localeCompare(b.student.name));
}

export interface GroupRate {
  key: string;
  attendance: Ratio;
  students: number;
}

export function groupRates(rates: readonly StudentRate[], keyOf: (s: Student) => string): GroupRate[] {
  const map = new Map<string, { p: number; t: number; n: number }>();
  for (const r of rates) {
    const k = keyOf(r.student);
    const a = map.get(k) ?? { p: 0, t: 0, n: 0 };
    a.p += r.attendance.present;
    a.t += r.attendance.total;
    a.n += 1;
    map.set(k, a);
  }
  return [...map.entries()]
    .map(([key, a]) => ({ key, attendance: ratio(a.p, a.t), students: a.n }))
    .sort((a, b) => a.key.localeCompare(b.key, 'ms', { numeric: true }));
}

/** Ranking for the leaderboard: highest attendance first, ties by size. */
export function rankGroups(groups: readonly GroupRate[]): GroupRate[] {
  return groups
    .filter((g) => g.attendance.pct !== null)
    .sort((a, b) => (b.attendance.pct ?? 0) - (a.attendance.pct ?? 0) || b.students - a.students);
}

/** Students not yet placed in a unit for each component (registration follow-up). */
export function unplacedByComponent(
  students: readonly Student[],
  memberships: readonly Membership[],
): Record<Component, number> {
  const active = students.filter((s) => s.status === 'aktif');
  const out = { PBB: 0, KP: 0, SP: 0, RS: 0 } as Record<Component, number>;
  for (const c of COMPONENTS) {
    const placed = new Set(memberships.filter((m) => m.component === c).map((m) => m.studentId));
    out[c] = active.filter((s) => !placed.has(s.id)).length;
  }
  return out;
}
