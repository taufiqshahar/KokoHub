// Demo only: the monthly PAJSK snapshots a real school accumulates from the digest
// e-mail (March–November), rebuilt from the demo's dated records so the progress
// report has a believable year behind it.
//
// Attendance and programmes are taken as of each month end. Teachers' assessments
// and the PK's ekstra entries carry no history in the demo, so each is "entered" in
// a fixed month between March and August (deterministic per student), as happens
// at a real school.
import { computePajsk, rubricForYear } from '../domain/pajsk';
import { gradeUpgrades } from '../domain/pajskUpgrade';
import { snapshotOf, type PajskSnapshotRow } from '../domain/pajskProgress';
import type { StudentAttendanceSummary } from '../domain/types';
import type { DemoDB } from './seed';

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const pad = (n: number) => String(n).padStart(2, '0');

export function demoSnapshots(db: DemoDB, year: number, today = new Date()): PajskSnapshotRow[] {
  const nowKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
  const { rubric } = rubricForYear(db.pajskRubrics ?? [], year);
  const unitComp = new Map(db.units.map((u) => [u.id, u.component]));
  const studentIds = db.students.filter((s) => s.status === 'aktif').map((s) => s.id);
  const out: PajskSnapshotRow[] = [];

  for (let m = 3; m <= 11; m++) {
    const month = `${year}-${pad(m)}`;
    if (month > nowKey) break;
    const end = `${month}-31`;   // string compare: every date in the month is ≤ "YYYY-MM-31"
    const acc = new Map<string, StudentAttendanceSummary>();
    for (const mt of db.meetings) {
      if (mt.year !== year || mt.date > end) continue;
      const component = unitComp.get(mt.unitId)!;
      for (const a of mt.attendance) {
        const k = `${a.studentId}|${component}`;
        const row = acc.get(k) ?? { studentId: a.studentId, component, present: 0, total: 0 };
        row.total++;
        if (a.present) row.present++;
        acc.set(k, row);
      }
    }
    const entered = (key: string) => 3 + (hash(key) % 6) <= m;
    const results = computePajsk({
      rubric, studentIds, units: db.units,
      memberships: db.memberships.filter((x) => x.year === year),
      attendance: [...acc.values()],
      programs: db.programs.filter((p) => p.year === year && p.startDate <= end),
      assessments: (db.pajskAssessments ?? []).filter((a) => a.year === year && entered(`${a.studentId}|${a.component}`)),
      extras: (db.pajskExtras ?? []).filter((e) => e.year === year && entered(`x|${e.studentId}`)),
    });
    const near = gradeUpgrades(rubric, results.values()).filter((h) => h.levers.some((l) => l.enough)).map((h) => h.studentId);
    out.push({ month, data: snapshotOf(results.values(), near) });
  }
  return out;
}
