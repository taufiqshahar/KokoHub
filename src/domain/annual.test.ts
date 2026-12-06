import { describe, expect, it } from 'vitest';
import {
  annualReadiness, buildAnnualReport, membershipCards, paginate, parseCardFilter, validateReview, type ReportSource,
} from './annual';
import type { MeetingSummary, Membership, Program, Student, Unit } from './types';

const unit: Unit = { id: 'u1', component: 'KP', name: 'KELAB ROBOTIK', maxMembers: 0, registrationOpen: true, active: true };
const other: Unit = { id: 'u2', component: 'SP', name: 'CATUR', maxMembers: 0, registrationOpen: true, active: true };
const st = (id: string, over: Partial<Student> = {}): Student =>
  ({ id, name: id.toUpperCase(), grade: 1, className: '1 AMANAH', status: 'aktif', gender: 'L', ...over });
const mem = (studentId: string, unitId = 'u1', position = 'Ahli', positionRank = 99, year = 2026): Membership => ({
  id: `${studentId}-${unitId}`, year, studentId, unitId, component: unitId === 'u1' ? 'KP' : 'SP', position, positionRank,
});
const meet = (p: Partial<MeetingSummary>): MeetingSummary => ({
  id: Math.random().toString(36), year: 2026, unitId: 'u1', meetingNo: 1, date: '2026-03-10',
  status: 'dihantar', objective: 'x', preparedByName: 'y', photos: [], present: 0, total: 0, ...p,
});
const prog = (p: Partial<Program>): Program => ({
  id: Math.random().toString(36), createdAt: '', year: 2026, type: 'pertandingan', name: 'P', level: 'daerah',
  startDate: '2026-05-01', venue: 'V', preparedByName: 'Y', photos: [], participantIds: [], teacherIds: [], achievements: [],
  unitId: 'u1', ...p,
});

function source(): ReportSource {
  return {
    students: [
      st('ali', { grade: 2, className: '2 ARIF' }), st('siti', { gender: 'P' }), st('chong', { grade: 2, className: '2 ARIF' }),
      st('devi', { gender: 'P', grade: 3, className: '3 CERIA' }),
      st('elan', { gender: undefined }), st('fiza', { gender: 'P' }),
    ],
    memberships: [
      mem('ali'), mem('siti', 'u1', 'PENGERUSI', 1), mem('chong', 'u1', 'SETIAUSAHA', 3), mem('devi'), mem('elan'),
      mem('fiza', 'u2'), mem('ali', 'u1', 'Ahli', 99, 2025),
    ],
    meetings: [
      meet({ meetingNo: 2, date: '2026-04-10', present: 4, total: 5 }),
      meet({ meetingNo: 1, date: '2026-02-03', present: 5, total: 5 }),
      meet({ meetingNo: 3, date: '2026-06-01', present: 2, total: 5, status: 'draf' }),
      meet({ unitId: 'u2', present: 9, total: 9 }),
    ],
    attendance: [
      { studentId: 'ali', component: 'KP', present: 3, total: 3 },
      { studentId: 'siti', component: 'KP', present: 2, total: 3 },
      { studentId: 'chong', component: 'KP', present: 1, total: 3 },
      { studentId: 'devi', component: 'KP', present: 3, total: 3 },
      { studentId: 'ali', component: 'SP', present: 0, total: 4 },
    ],
    programs: [
      prog({ name: 'Robotik Negeri', level: 'negeri', startDate: '2026-08-01', achievements: [
        { placement: 'naib_johan', kind: 'berkumpulan', category: 'Bawah 15', studentIds: ['ali'] },
        { placement: 'johan', kind: 'individu', event: 'Line Following', studentIds: ['siti'] },
      ] }),
      prog({ name: 'Hari Terbuka', level: 'sekolah', startDate: '2026-03-01', achievements: [
        { placement: 'penyertaan', kind: 'berkumpulan', studentIds: ['ali'] },
      ] }),
      prog({ name: 'Catur Zon', unitId: 'u2', level: 'kebangsaan' }),
    ],
  };
}

describe('buildAnnualReport', () => {
  const r = buildAnnualReport(unit, 2026, source(), 60);

  it('lists this year’s members, officers first', () => {
    expect(r.members.map((m) => m.student.id)).toEqual(['siti', 'chong', 'ali', 'devi', 'elan']);
    expect(r.officers.map((m) => m.membership.position)).toEqual(['PENGERUSI', 'SETIAUSAHA']);
  });

  it('breaks membership down by grade and gender', () => {
    expect(r.byGrade).toEqual([
      { grade: 1, L: 0, P: 1, total: 2 },
      { grade: 2, L: 2, P: 0, total: 2 },
      { grade: 3, L: 0, P: 1, total: 1 },
    ]);
    expect(r.gender).toEqual({ L: 2, P: 2, unknown: 1 });
  });

  it('includes drafts in order but counts them; attendance over all sessions', () => {
    expect(r.meetings.map((m) => m.meetingNo)).toEqual([1, 2, 3]);
    expect(r.draftMeetings).toBe(1);
    expect(r.attendance).toMatchObject({ present: 11, total: 15 });
    expect([r.firstDate, r.lastDate]).toEqual(['2026-02-03', '2026-06-01']);
  });

  it('uses the unit’s component attendance only, and bands members', () => {
    expect(r.members.find((m) => m.student.id === 'ali')!.attendance.pct).toBe(100); // SP 0/4 ignored
    expect(r.bands).toEqual({ high: 2, mid: 1, low: 1, none: 1 });
    expect(r.lowMembers.map((m) => m.student.id)).toEqual(['chong']);
  });

  it('lists programmes by date with placements (best first), ignoring participation', () => {
    expect(r.programs.map((p) => p.program.name)).toEqual(['Hari Terbuka', 'Robotik Negeri']);
    expect(r.programs[0]!.results).toEqual([]);
    expect(r.programs[1]!.results).toEqual(['JOHAN (Line Following)', 'NAIB JOHAN (Bawah 15)']);
    expect(r.achievementCount).toBe(2);
    expect(r.bestLevel).toBe('negeri');
  });

  it('copes with an empty unit', () => {
    const e = buildAnnualReport({ ...unit, id: 'none' }, 2026, source(), 60);
    expect([e.members.length, e.meetings.length, e.attendance.pct, e.bestLevel, e.firstDate]).toEqual([0, 0, null, undefined, undefined]);
  });
});

describe('annualReadiness', () => {
  const r = buildAnnualReport(unit, 2026, source(), 60);
  it('flags drafts, missing review and pending verification', () => {
    const x = annualReadiness(r, 1);
    expect(x.items.map((i) => `${i.key}:${i.level}`)).toEqual(['meetings:warn', 'advisors:ok', 'officers:ok', 'review:todo', 'verified:todo']);
    expect([x.done, x.total, x.complete]).toEqual([2, 5, false]);
    expect(x.items[0]!.note).toBe('1 daripada 3 laporan masih draf.');
  });
  it('is complete when everything is submitted and verified', () => {
    const clean = { ...r, draftMeetings: 0 };
    expect(annualReadiness(clean, 2, { status: 'disahkan' }).complete).toBe(true);
    expect(annualReadiness(clean, 2, { status: 'dihantar' }).items[4]!.note).toBe('Menunggu pengesahan PK.');
    expect(annualReadiness(clean, 0, { status: 'draf' }).items.map((i) => i.level)).toEqual(['ok', 'todo', 'ok', 'warn', 'todo']);
  });
});

describe('validateReview', () => {
  it('allows empty drafts, requires some text to submit, caps length', () => {
    expect(validateReview({ strengths: '', challenges: '', plans: '', status: 'draf' })).toBeNull();
    expect(validateReview({ strengths: 'pendek', challenges: '', plans: '  ', status: 'dihantar' })).toMatch(/min. 10/);
    expect(validateReview({ strengths: '', challenges: 'Kekurangan peralatan', plans: '', status: 'dihantar' })).toBeNull();
    expect(validateReview({ strengths: 'x'.repeat(1201), challenges: '', plans: '', status: 'draf' })).toMatch(/1200/);
  });
});

describe('membershipCards', () => {
  const s = source();
  const units = [unit, other];
  it('by class: active students only, all four components, sorted', () => {
    const students = [...s.students, st('zul', { status: 'pindah' }), st('aaron', { className: '1 BESTARI' })];
    const cards = membershipCards({ kelas: '1 AMANAH' }, students, s.memberships, units, 2026);
    expect(cards.map((c) => c.student.id)).toEqual(['elan', 'fiza', 'siti']);
    expect(cards[2]!.lines).toEqual([
      { component: 'PBB' },
      { component: 'KP', unitName: 'KELAB ROBOTIK', position: 'PENGERUSI' },
      { component: 'SP' },
      { component: 'RS' },
    ]);
  });
  it('by unit uses this year’s memberships; by student returns one card', () => {
    const byUnit = membershipCards({ unit: 'u2' }, s.students, s.memberships, units, 2026);
    expect(byUnit.map((c) => c.student.id)).toEqual(['fiza']);
    expect(membershipCards({ unit: 'u1' }, s.students, s.memberships, units, 2025).map((c) => c.student.id)).toEqual(['ali']);
    expect(membershipCards({ murid: 'devi' }, s.students, s.memberships, units, 2026)).toHaveLength(1);
  });
  it('paginates 10 per A4 and parses the URL filter', () => {
    expect(paginate(Array.from({ length: 23 }, (_, i) => i), 10).map((p) => p.length)).toEqual([10, 10, 3]);
    expect(paginate([], 10)).toEqual([]);
    expect(parseCardFilter(new URLSearchParams('kelas=2 ARIF'))).toEqual({ kelas: '2 ARIF' });
    expect(parseCardFilter(new URLSearchParams('unit=u1'))).toEqual({ unit: 'u1' });
    expect(parseCardFilter(new URLSearchParams(''))).toBeNull();
  });
});
