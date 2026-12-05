import { describe, expect, it } from 'vitest';
import { formatDateLong, formatTime, formatTimeRange, initials, parseISODate } from './format';
import {
  detectColumns, parseGender, parseGrade, parseStudentTable, splitRows,
} from './importParser';
import {
  componentStats, groupRates, lowAttendance, monthlyTrend, nextMeetingNo, overallAttendance,
  rankGroups, studentRates, unitStats, unplacedByComponent,
} from './stats';
import { hasErrors, validateMeeting, validateProgram } from './validation';
import { positionRank } from './constants';
import type { MeetingInput, MeetingSummary, Membership, ProgramInput, Student, Unit } from './types';

const ms = (p: Partial<MeetingSummary>): MeetingSummary => ({
  id: Math.random().toString(36), year: 2026, unitId: 'u1', meetingNo: 1, date: '2026-09-10',
  status: 'dihantar', objective: 'x', preparedByName: 'y', photos: [], present: 0, total: 0, ...p,
});
const stu = (id: string, className = '1 AMANAH', status: Student['status'] = 'aktif'): Student =>
  ({ id, name: id.toUpperCase(), grade: 1, className, status });

describe('format', () => {
  it('formats Malay long dates without timezone drift', () => {
    expect(formatDateLong('2026-10-21')).toBe('21 OKTOBER 2026');
    expect(formatDateLong('2026-01-01')).toBe('1 JANUARI 2026');
    expect(parseISODate('2026-13-01')).toBeNull();
  });
  it('formats times with Malay day periods', () => {
    expect(formatTime('08:00')).toBe('8:00 PAGI');
    expect(formatTime('12:30')).toBe('12:30 TENGAH HARI');
    expect(formatTime('14:30')).toBe('2:30 PETANG');
    expect(formatTime('20:00')).toBe('8:00 MALAM');
    expect(formatTime('00:15')).toBe('12:15 PAGI');
    expect(formatTimeRange('14:30', '16:00')).toBe('2:30 PETANG – 4:00 PETANG');
  });
  it('builds initials ignoring patronymic', () => {
    expect(initials('NAUFAL AIMAN BIN MOHD NOOR')).toBe('NA');
    expect(initials('RAJESH A/L KUMAR')).toBe('R');
  });
});

describe('import parser', () => {
  it('splits quoted CSV with embedded commas and newlines', () => {
    expect(splitRows('a,"b,c",d\n"x\ny",2,3\n', ',')).toEqual([['a', 'b,c', 'd'], ['x\ny', '2', '3']]);
  });
  it('detects columns regardless of order and naming', () => {
    const cols = detectColumns(['Bil', 'KELAS', 'Nama Murid', 'No. K/P', 'Pasukan Badan Beruniform', 'Kelab/Persatuan', 'Sukan & Permainan', 'Rumah Sukan']);
    expect(cols).toMatchObject({ className: 1, name: 2, PBB: 4, KP: 5, SP: 6, RS: 7 });
  });
  it('derives gender from IC parity and grade from class name', () => {
    expect(parseGender('', '110203031235')).toBe('L');
    expect(parseGender('', '110203031234')).toBe('P');
    expect(parseGender('Perempuan')).toBe('P');
    expect(parseGrade(undefined, '4 BESTARI')).toBe(4);
    expect(parseGrade('Tingkatan 2', '2 AMANAH')).toBe(2);
    expect(parseGrade(undefined, 'PERALIHAN A')).toBe(0);
  });
  it('parses a pasted IDME table with validation', () => {
    const text = [
      'NAMA MURID\tNO. KP\tJANTINA\tTINGKATAN\tKELAS\tBADAN BERUNIFORM\tKELAB & PERSATUAN\tSUKAN & PERMAINAN\tRUMAH SUKAN',
      'imran  hakim bin ibrahim\t110203-03-1235\tLELAKI\t1\t1 amanah\tKadet Remaja Sekolah\tPersatuan Bahasa Melayu\tCatur\tRumah Biru',
      'aina sofia\t110203031235\t\t1\t1 AMANAH\t-\t\t\t',
      '\t\t\t\t\t\t\t\t',
      'x\t123\t\t9\t\t\t\t\t',
    ].join('\n');
    const r = parseStudentTable(text);
    expect(r.missingRequired).toEqual([]);
    expect(r.rows).toHaveLength(3); // blank row skipped
    expect(r.rows[0]!.row).toMatchObject({
      name: 'IMRAN HAKIM BIN IBRAHIM', icNo: '110203031235', gender: 'L', grade: 1, className: '1 AMANAH',
      units: { PBB: 'KADET REMAJA SEKOLAH', KP: 'PERSATUAN BAHASA MELAYU', SP: 'CATUR', RS: 'RUMAH BIRU' },
    });
    expect(r.rows[1]!.errors).toContain('No. KP sama dengan baris 2');
    expect(r.rows[1]!.row.units).toEqual({});
    expect(r.rows[2]!.errors.length).toBeGreaterThan(1);
    expect(r.rows[2]!.warnings).toContain('No. KP bukan 12 digit — diabaikan');
    expect(r.valid).toHaveLength(1);
  });
  it('reports missing required columns', () => {
    expect(parseStudentTable('FOO,BAR\n1,2').missingRequired).toEqual(['name', 'className']);
  });
});

describe('stats', () => {
  const units: Unit[] = [
    { id: 'u1', component: 'PBB', name: 'PENGAKAP', maxMembers: 0, registrationOpen: true, active: true },
    { id: 'u2', component: 'KP', name: 'KELAB ROBOTIK', maxMembers: 0, registrationOpen: true, active: true },
  ];
  const meetings = [
    ms({ unitId: 'u1', meetingNo: 1, date: '2026-09-10', present: 20, total: 22 }),
    ms({ unitId: 'u1', meetingNo: 2, date: '2026-10-01', present: 18, total: 22 }),
  ];

  it('computes overall attendance and next meeting number', () => {
    expect(overallAttendance(meetings).pct).toBeCloseTo(86.36, 1);
    expect(overallAttendance([]).pct).toBeNull();
    expect(nextMeetingNo(meetings, 'u1', 2026)).toBe(3);
    expect(nextMeetingNo(meetings, 'u2', 2026)).toBe(1);
    expect(nextMeetingNo(meetings, 'u1', 2027)).toBe(1);
  });

  it('aggregates per unit, component and month', () => {
    const mem: Membership[] = [{ id: 'm', year: 2026, studentId: 's', unitId: 'u1', component: 'PBB', position: 'Ahli', positionRank: 99 }];
    const us = unitStats(units, mem, meetings);
    expect(us[0]).toMatchObject({ members: 1, reports: 2, lastDate: '2026-10-01' });
    expect(us[1]!.attendance.pct).toBeNull();
    const cs = componentStats(us);
    expect(cs.find((c) => c.component === 'PBB')).toMatchObject({ reports: 2, unitsReported: 1, unitsTotal: 1 });
    expect(cs.find((c) => c.component === 'KP')).toMatchObject({ unitsReported: 0, unitsTotal: 1 });
    expect(monthlyTrend(meetings).map((m) => m.month)).toEqual(['2026-09', '2026-10']);
  });

  it('flags low attendance, ranks classes and counts unplaced students', () => {
    const students = [stu('a'), stu('b', '2 BESTARI'), stu('c', '2 BESTARI'), stu('d', '1 AMANAH', 'pindah')];
    const rates = studentRates(students, [
      { studentId: 'a', component: 'PBB', present: 3, total: 3 },
      { studentId: 'b', component: 'PBB', present: 0, total: 3 },
      { studentId: 'b', component: 'KP', present: 1, total: 1 },
    ]);
    expect(rates).toHaveLength(3); // inactive excluded
    const low = lowAttendance(rates, 50);
    expect(low.map((r) => r.student.id)).toEqual(['b']); // c has no sessions -> not flagged
    const ranked = rankGroups(groupRates(rates, (s) => s.className));
    expect(ranked[0]!.key).toBe('1 AMANAH');
    const unplaced = unplacedByComponent(students, [
      { id: '1', year: 2026, studentId: 'a', unitId: 'u1', component: 'PBB', position: 'Ahli', positionRank: 99 },
    ]);
    expect(unplaced).toEqual({ PBB: 2, KP: 3, SP: 3, RS: 3 });
  });
});

describe('validation', () => {
  const base: MeetingInput = {
    year: 2026, unitId: 'u1', meetingNo: 1, date: '2026-10-21', startTime: '14:30', endTime: '16:00',
    objective: 'Latihan Ikatan', activities: ['Taklimat'], reflection: 'Bagus', preparedByName: 'A',
    preparedByTitle: 'Guru', verifiedByName: 'B', verifiedByTitle: 'PK', photos: [], status: 'dihantar',
    teacherIds: [], attendance: [{ studentId: 's', present: true }],
  };
  it('accepts a complete meeting', () => {
    expect(hasErrors(validateMeeting(base))).toBe(false);
  });
  it('rejects duplicates, bad times and over-long text', () => {
    const e = validateMeeting({ ...base, endTime: '14:00', objective: 'x'.repeat(151), activities: ['y'.repeat(76)] }, [1]);
    expect(Object.keys(e).sort()).toEqual(['activities.0', 'endTime', 'meetingNo', 'objective']);
  });
  it('relaxes verifier & attendance for drafts only', () => {
    const draft = { ...base, status: 'draf' as const, verifiedByName: '', attendance: [] };
    expect(hasErrors(validateMeeting(draft))).toBe(false);
    expect(validateMeeting({ ...draft, status: 'dihantar' })).toHaveProperty('verifiedByName');
  });
  it('validates programmes and achievements', () => {
    const p: ProgramInput = {
      year: 2026, type: 'kejohanan', name: 'Kejohanan Catur', level: 'daerah', startDate: '2026-10-10',
      endDate: '2026-10-09', venue: 'SMK', preparedByName: 'A', photos: [], participantIds: [], teacherIds: [],
      achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['a', 'b'] }],
    };
    expect(Object.keys(validateProgram(p)).sort()).toEqual(['achievements.0', 'endDate']);
  });
  it('ranks positions for the organisation chart', () => {
    expect(positionRank('Pengerusi')).toBe(1);
    expect(positionRank('ahli')).toBe(99);
    expect(positionRank('Ketua Regu')).toBe(50);
  });
});
