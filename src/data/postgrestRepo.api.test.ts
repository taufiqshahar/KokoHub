// The production repository against a real PostgREST + PostgreSQL with every
// migration (run by `npm run test:api`; skipped by plain `npm test`). Each step goes
// through the same HTTP calls, tokens, roles and RLS policies as the live app.
import { beforeAll, describe, expect, it } from 'vitest';
import type { AuthProvider } from './auth';
import type { MediaClient } from './mediaClient';
import { PostgrestRepo } from './postgrestRepo';
import { AppError, type AuthUser } from './repo';
import { testEnv, token } from './testToken';

const API = testEnv('KOKOHUB_API_URL');
const YEAR = 2027;

/** Stands in for Supabase Auth / Better Auth: whoever the test signs in. */
class TestAuth implements AuthProvider {
  user: AuthUser | null = null;
  tokenOverride?: string;
  async currentUser() { return this.user; }
  async accessToken() { return this.tokenOverride ?? (this.user ? await token(this.user) : null); }
  onAuthChange() { return () => {}; }
  async signInWithEmail() {}
  async signInWithGoogle() {}
  async signOut() { this.user = null; }
}

const noMedia: MediaClient = {
  upload: () => Promise.reject(new Error('not used')),
  url: (p) => Promise.resolve(p),
};

const person = (name: string): AuthUser => ({ id: crypto.randomUUID(), email: `${name}.${crypto.randomUUID().slice(0, 8)}@sekolah.test` });

describe.skipIf(!API)('PostgrestRepo against PostgREST', () => {
  const auth = new TestAuth();
  const repo = new PostgrestRepo({ restUrl: API!, functionsUrl: 'http://127.0.0.1:9/unused', auth, media: noMedia });
  const admin = person('admin');
  const teacher = person('guru');
  const outsider = person('luar');
  const as = (u: AuthUser | null) => { auth.user = u; auth.tokenOverride = undefined; };
  let school = '';
  let unitA = '';
  let unitB = '';
  let teacherId = '';
  const students: string[] = [];

  beforeAll(async () => {
    as(admin);
    school = await repo.createSchool({ name: 'SMK Ujian API', level: 'menengah', year: YEAR, adminName: 'Cikgu Admin' });
  });

  it('a new school belongs to its creator, as admin', async () => {
    as(admin);
    const mine = await repo.mySchools();
    expect(mine.map((m) => [m.school.id, m.role])).toEqual([[school, 'admin']]);
    expect(mine[0]!.school.name).toBe('SMK UJIAN API');
  });

  it('admin sets up units, a teacher and students (with No. KP)', async () => {
    as(admin);
    unitA = await repo.saveUnit(school, { component: 'PBB', name: 'PENGAKAP', maxMembers: 60, registrationOpen: true, active: true });
    unitB = await repo.saveUnit(school, { component: 'SP', name: 'BOLA SEPAK', maxMembers: 60, registrationOpen: true, active: true });
    teacherId = await repo.saveTeacher(school, { name: 'CIKGU GURU', email: teacher.email.toUpperCase(), active: true });
    await repo.setUnitAdvisors(school, unitA, YEAR, [teacherId]);
    for (const [i, name] of ['AINA', 'BADRUL', 'CHONG'].entries()) {
      students.push(await repo.saveStudent(school, {
        name, grade: 3, className: '3 BESTARI', status: 'aktif', gender: i === 1 ? 'L' : 'P', icNo: `1101011${i}1234`,
      }));
    }
    for (const s of students) await repo.setMembership(school, YEAR, s, 'PBB', unitA);

    expect((await repo.listUnits(school)).map((u) => u.name).sort()).toEqual(['BOLA SEPAK', 'PENGAKAP']);
    const listed = await repo.listStudents(school, { withIdentity: true });
    expect(listed.map((s) => s.icNo)).toEqual(['110101101234', '110101111234', '110101121234']);
    expect(await repo.listMemberships(school, YEAR)).toHaveLength(3);
    expect(await repo.listAdvisors(school, YEAR)).toEqual([{ unitId: unitA, teacherId, year: YEAR }]);
  });

  it('an invited teacher joins on first sign-in (accept_invites matches the e-mail in the token)', async () => {
    as(teacher);
    const mine = await repo.mySchools();
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ role: 'teacher', teacherId });
  });

  it('a teacher sees students but never their No. KP', async () => {
    as(teacher);
    const listed = await repo.listStudents(school, { withIdentity: true });
    expect(listed).toHaveLength(3);
    expect(listed.every((s) => s.icNo === undefined)).toBe(true);
  });

  it('a teacher files a meeting report for their unit; attendance and summaries add up', async () => {
    as(teacher);
    const id = await repo.saveMeeting(school, {
      year: YEAR, unitId: unitA, meetingNo: 1, date: `${YEAR}-02-03`, startTime: '14:30', endTime: '16:00',
      objective: 'Ikatan asas', activities: ['Simpulan buku sila'], reflection: 'Baik', preparedByName: 'CIKGU GURU',
      preparedByTitle: 'Guru Penasihat', photos: [], status: 'dihantar', teacherIds: [teacherId],
      attendance: students.map((s, i) => ({ studentId: s, present: i !== 2 })),
    });
    const m = await repo.getMeeting(id);
    expect(m).toMatchObject({ unitId: unitA, meetingNo: 1, startTime: '14:30', teacherIds: [teacherId], status: 'dihantar' });
    expect(m.attendance.filter((a) => a.present)).toHaveLength(2);
    expect((await repo.listMeetingSummaries(school, YEAR))[0]).toMatchObject({ id, present: 2, total: 3 });
    const detail = await repo.studentAttendanceDetail(students[2]!, YEAR);
    expect(detail).toEqual([expect.objectContaining({ meetingId: id, component: 'PBB', present: false })]);
    const sums = await repo.listStudentAttendance(school, YEAR);
    expect(sums.find((s) => s.studentId === students[0])).toMatchObject({ component: 'PBB', present: 1, total: 1 });
  });

  it('database errors reach the user in Malay: duplicate meeting number, a unit the teacher does not advise, a too-short field', async () => {
    as(teacher);
    const base = {
      year: YEAR, meetingNo: 1, date: `${YEAR}-02-10`, objective: 'Ikatan asas', activities: [], reflection: 'Murid faham.', preparedByName: 'G',
      preparedByTitle: 'G', photos: [], status: 'draf' as const, teacherIds: [], attendance: [],
    };
    await expect(repo.saveMeeting(school, { ...base, unitId: unitA })).rejects.toThrow('Nombor perjumpaan ini sudah digunakan bagi unit ini.');
    const err = await repo.saveMeeting(school, { ...base, unitId: unitB }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    const short = await repo.saveMeeting(school, { ...base, unitId: unitA, meetingNo: 9, objective: 'x' }).catch((e: unknown) => e);
    expect(short).toBeInstanceOf(AppError);
    expect((short as AppError).message).not.toMatch(/violates|constraint/);
  });

  it('a programme with participants, teachers and an achievement reads back nested', async () => {
    as(admin);
    const id = await repo.saveProgram(school, {
      year: YEAR, type: 'kejohanan', name: 'KEJOHANAN ZON', level: 'zon', startDate: `${YEAR}-04-01`, venue: 'Stadium',
      preparedByName: 'Cikgu Admin', photos: [], participantIds: students, involvement: { [students[1]!]: 2 },
      teacherIds: [teacherId], component: 'SP', unitId: unitB,
      achievements: [{ placement: 'johan', kind: 'individu', event: '100m', studentIds: [students[0]!] }],
    });
    const p = (await repo.listPrograms(school, YEAR)).find((x) => x.id === id)!;
    expect(p.participantIds.sort()).toEqual([...students].sort());
    expect(p.involvement).toEqual({ [students[1]!]: 2 });
    expect(p.achievements).toEqual([expect.objectContaining({ placement: 'johan', studentIds: [students[0]] })]);
  });

  it('pages past the server\'s 1,000-row cap (import of 1,200 students)', async () => {
    as(admin);
    const rows = Array.from({ length: 1200 }, (_, i) => ({
      name: `MURID ${String(i).padStart(4, '0')}`, grade: 1 + (i % 5), className: `${1 + (i % 5)} AMANAH`, units: { PBB: 'PENGAKAP' },
    }));
    const res = await repo.importStudents(school, YEAR, rows);
    expect(res.inserted).toBe(1200);
    expect(await repo.listStudents(school, { withIdentity: false })).toHaveLength(1203);
    expect(await repo.listMemberships(school, YEAR)).toHaveLength(1203);
  });

  it('another school\'s user sees nothing and cannot write', async () => {
    as(outsider);
    expect(await repo.mySchools()).toEqual([]);
    expect(await repo.listStudents(school, { withIdentity: true })).toEqual([]);
    expect(await repo.listPrograms(school, YEAR)).toEqual([]);
    await expect(repo.saveTeacher(school, { name: 'PENCEROBOH', active: true })).rejects.toThrow('Anda tiada kebenaran untuk tindakan ini.');
  });

  it('billing: plans, an invoice for the school, visible to its admin only', async () => {
    as(admin);
    expect((await repo.listPlans()).map((p) => p.code)).toEqual(expect.arrayContaining(['sekolah-1y', 'pro-1y']));
    const inv = await repo.createInvoice(school, 'sekolah-1y', 'manual', { name: 'SMK Ujian API', email: admin.email });
    expect(inv).toMatchObject({ status: 'open', totalCents: 24900 });
    expect((await repo.listInvoices(school)).map((i) => i.id)).toEqual([inv.id]);
    as(teacher);
    expect(await repo.listInvoices(school)).toEqual([]);
  });

  it('certificate check works signed out (anon role), and rejects unknown tokens', async () => {
    as(null);
    expect(await repo.verifyCertificate('A'.repeat(22))).toBeNull();
  });

  it('a forged or expired token is refused by the server, not silently treated as signed out', async () => {
    as(admin);
    auth.tokenOverride = await token(admin, { secret: 'not-the-server-secret-but-long-enough-32' });
    await expect(repo.listUnits(school)).rejects.toBeInstanceOf(AppError);
    auth.tokenOverride = await token(admin, { expiresIn: -60 });
    await expect(repo.listUnits(school)).rejects.toBeInstanceOf(AppError);
  });
});
