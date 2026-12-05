import { useEffect, useMemo, useState } from 'react';
import { repo, type AttendanceDetail } from '../data';
import { useSchool } from '../state';
import { COMPONENTS } from '../domain/constants';
import { ratio, type Ratio } from '../domain/stats';
import type { Component, Membership, Program, AchievementInput, Unit } from '../domain/types';

export interface ComponentRecord {
  component: Component;
  unit?: Unit;
  membership?: Membership;
  attendance: Ratio;
}

/** Everything the student profile & its PDF need, derived from the snapshot plus one detail query. */
export function useStudentProfile(studentId?: string) {
  const { data, year, studentById, unitById } = useSchool();
  const d = data!;
  const [detail, setDetail] = useState<AttendanceDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!studentId) return;
    setDetail(null);
    setError(null);
    repo.studentAttendanceDetail(studentId, year).then(setDetail).catch((e) => setError(String(e?.message ?? e)));
  }, [studentId, year]);

  return useMemo(() => {
    const student = studentId ? studentById.get(studentId) : undefined;
    if (!student) return null;
    const records: ComponentRecord[] = COMPONENTS.map((c) => {
      const membership = d.memberships.find((m) => m.studentId === student.id && m.component === c);
      const s = d.attendance.find((a) => a.studentId === student.id && a.component === c);
      return { component: c, membership, unit: membership ? unitById.get(membership.unitId) : undefined, attendance: ratio(s?.present ?? 0, s?.total ?? 0) };
    });
    const overall = ratio(records.reduce((n, r) => n + r.attendance.present, 0), records.reduce((n, r) => n + r.attendance.total, 0));
    const programs: Array<{ program: Program; achievement?: AchievementInput }> = d.programs
      .filter((p) => p.participantIds.includes(student.id))
      .map((program) => ({ program, achievement: program.achievements.find((a) => a.studentIds.includes(student.id)) }));
    const positions = records.filter((r) => r.membership && r.membership.positionRank < 99);
    return { student, records, overall, programs, positions, detail, error };
  }, [studentId, studentById, unitById, d, detail, error]);
}
