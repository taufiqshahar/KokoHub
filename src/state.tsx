// App-wide state: the active school, the user's role, and an in-memory snapshot
// of the school's data for the selected year. School-sized data (≈ a few
// thousand rows) fits comfortably in memory and makes every screen instant.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  MeetingSummary, Membership, MySchool, Program, Role, School, Student, StudentAttendanceSummary, Teacher,
  Unit, UnitAdvisor,
} from './domain/types';
import { repo } from './data';

export interface Snapshot {
  teachers: Teacher[];
  units: Unit[];
  advisors: UnitAdvisor[];
  students: Student[];
  memberships: Membership[];
  meetings: MeetingSummary[];
  attendance: StudentAttendanceSummary[];
  programs: Program[];
}

type Part = keyof Snapshot;

interface Ctx {
  school: School;
  role: Role;
  teacherId?: string;
  year: number;
  setYear: (y: number) => void;
  data: Snapshot | null;
  loading: boolean;
  error: string | null;
  reload: (...parts: Part[]) => Promise<void>;
  refreshSchool: () => Promise<void>;
  isStaff: boolean;
  isAdmin: boolean;
  canManageUnit: (unitId: string) => boolean;
  myUnitIds: Set<string>;
  // lookups
  unitById: Map<string, Unit>;
  studentById: Map<string, Student>;
  teacherById: Map<string, Teacher>;
}

const SchoolCtx = createContext<Ctx | null>(null);

export function useSchool(): Ctx {
  const c = useContext(SchoolCtx);
  if (!c) throw new Error('useSchool outside SchoolProvider');
  return c;
}

export function SchoolProvider({ my, onSchoolChange, children }: {
  my: MySchool;
  onSchoolChange: () => Promise<void>;
  children: ReactNode;
}) {
  const { school, role, teacherId } = my;
  const [year, setYear] = useState(school.currentYear);
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isStaff = role === 'admin' || role === 'pk';

  const loaders = useMemo<Record<Part, () => Promise<unknown>>>(() => ({
    teachers: () => repo.listTeachers(school.id),
    units: () => repo.listUnits(school.id),
    advisors: () => repo.listAdvisors(school.id, year),
    students: () => repo.listStudents(school.id, { withIdentity: isStaff }),
    memberships: () => repo.listMemberships(school.id, year),
    meetings: () => repo.listMeetingSummaries(school.id, year),
    attendance: () => repo.listStudentAttendance(school.id, year),
    programs: () => repo.listPrograms(school.id, year),
  }), [school.id, year, isStaff]);

  const reload = useCallback(async (...parts: Part[]) => {
    const keys = (parts.length ? parts : (Object.keys(loaders) as Part[]));
    setError(null);
    if (!parts.length) setLoading(true);
    try {
      const results = await Promise.all(keys.map((k) => loaders[k]()));
      setData((prev) => {
        const next = { ...(prev ?? ({} as Snapshot)) };
        keys.forEach((k, i) => { (next as Record<Part, unknown>)[k] = results[i]; });
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [loaders]);

  useEffect(() => { void reload(); }, [reload]);

  const value = useMemo<Ctx>(() => {
    const myUnitIds = new Set(
      (data?.advisors ?? []).filter((a) => a.teacherId === teacherId).map((a) => a.unitId),
    );
    return {
      school, role, teacherId, year, setYear, data, loading, error, reload,
      refreshSchool: onSchoolChange,
      isStaff,
      isAdmin: role === 'admin',
      canManageUnit: (unitId) => isStaff || myUnitIds.has(unitId),
      myUnitIds,
      unitById: new Map((data?.units ?? []).map((u) => [u.id, u])),
      studentById: new Map((data?.students ?? []).map((s) => [s.id, s])),
      teacherById: new Map((data?.teachers ?? []).map((t) => [t.id, t])),
    };
  }, [school, role, teacherId, year, data, loading, error, reload, onSchoolChange, isStaff]);

  return <SchoolCtx.Provider value={value}>{children}</SchoolCtx.Provider>;
}
