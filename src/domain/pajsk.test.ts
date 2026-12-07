import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAJSK_RUBRIC, attendanceMarks, cloneRubric, componentMax, computePajsk, gradeDistribution, gradeFor,
  isOfficeHolder, parseRubric, positionMarks, rubricForYear, validateRubric, type PajskAssessment, type PajskInput,
} from './pajsk';
import type { Membership, Program, Unit } from './types';

const units: Unit[] = [
  { id: 'u-pbb', component: 'PBB', name: 'PENGAKAP', maxMembers: 60, registrationOpen: true, active: true },
  { id: 'u-kp', component: 'KP', name: 'KELAB ROBOTIK', maxMembers: 60, registrationOpen: true, active: true },
  { id: 'u-sp', component: 'SP', name: 'CATUR', maxMembers: 60, registrationOpen: true, active: true },
  { id: 'u-rs', component: 'RS', name: 'RUMAH MERAH', maxMembers: 200, registrationOpen: true, active: true },
];
const mem = (studentId: string, unitId: string, position = 'AHLI'): Membership => ({
  id: `${studentId}-${unitId}`, year: 2026, studentId, unitId,
  component: units.find((u) => u.id === unitId)!.component, position, positionRank: 99,
});
const program = (p: Partial<Program> & Pick<Program, 'id' | 'level'>): Program => ({
  year: 2026, type: 'kejohanan', name: p.id.toUpperCase(), startDate: '2026-05-01', venue: 'X', preparedByName: 'Y',
  photos: [], participantIds: [], teacherIds: [], achievements: [], createdAt: '2026-05-01', ...p,
});
const assess = (a: Partial<PajskAssessment> & Pick<PajskAssessment, 'studentId' | 'component'>): PajskAssessment => ({
  year: 2026, aktif: false, note: '', ...a,
});

function input(over: Partial<PajskInput> = {}): PajskInput {
  return {
    rubric: cloneRubric(), studentIds: ['ali'], units, memberships: [], attendance: [], programs: [], assessments: [], ...over,
  };
}

describe('PAJSK rubric (KPM PAJSK-SM defaults)', () => {
  const r = DEFAULT_PAJSK_RUBRIC;
  it('Jadual 2: six elements totalling 110, best 2 of 3; Jadual 22: A80 B60 C40 D20 E', () => {
    expect(r.max).toEqual({ jawatan: 10, peringkat: 20, komitmen: 10, sumbangan: 10, kehadiran: 40, pencapaian: 20 });
    expect(componentMax(r)).toBe(110);
    expect(r.bestOf).toBe(2);
    expect(r.extraMax).toBe(10);
    expect(r.grades.map((g) => `${g.grade}${g.min}`)).toEqual(['A80', 'B60', 'C40', 'D20', 'E0']);
    expect(validateRubric(r)).toEqual([]);
  });

  it('3.1.2 penglibatan I/II/III by level; sekolah earns nothing', () => {
    expect(r.involvement.antarabangsa).toEqual([20, 15, 10]);
    expect(r.involvement.kebangsaan).toEqual([17, 12, 8]);
    expect(r.involvement.negeri).toEqual([14, 10, 6]);
    expect(r.involvement.bahagian).toEqual([12, 9, 5]);
    expect(r.involvement.daerah).toEqual([11, 8, 4]);
    expect(r.involvement.zon).toEqual([11, 8, 4]);
    expect(r.involvement.sekolah).toEqual([0, 0, 0]);
  });

  it('3.1.3 pencapaian: Johan … Kelima per level, penyertaan 0', () => {
    const row = (l: keyof typeof r.achievements) => ['johan', 'naib_johan', 'ketiga', 'keempat', 'kelima', 'penyertaan']
      .map((p) => r.achievements[l][p as 'johan']);
    expect(row('antarabangsa')).toEqual([20, 19, 18, 17, 16, 0]);
    expect(row('kebangsaan')).toEqual([17, 16, 15, 14, 13, 0]);
    expect(row('negeri')).toEqual([14, 13, 12, 11, 10, 0]);
    expect(row('daerah')).toEqual([11, 10, 9, 8, 7, 0]);
    expect(row('sekolah')).toEqual([8, 7, 6, 5, 4, 0]);
  });

  it('parseRubric never throws, repairs bad JSON, and replaces an older format with the default', () => {
    expect(parseRubric(null)).toEqual(cloneRubric());
    // v1 values were never checked against KPM: none of them may survive.
    expect(parseRubric({ version: 1, memberMarks: 3, positions: [{ name: 'KETUA', marks: 9 }] })).toEqual(cloneRubric());
    const x = parseRubric({
      version: 2,
      max: { jawatan: '12', kehadiran: -5, pencapaian: 1e9 },
      positions: { KP: [{ name: ' ketua   rumah ', marks: 9.6 }, { name: 'KETUA RUMAH', marks: 1 }, { name: '', marks: 3 }, 'junk'] },
      involvement: { negeri: ['abc', 3] },
      attendance: { perMeeting: '3.5', fullAt: 0 },
      bestOf: 9,
      grades: [{ grade: 'b', min: 50 }, { grade: 'a', min: 75 }, { grade: 'z', min: 'x' }, { grade: 'c', min: 0 }],
    });
    expect(x.max.jawatan).toBe(12);
    expect(x.max.kehadiran).toBe(0);
    expect(x.max.pencapaian).toBe(100);
    expect(x.positions.KP).toEqual([{ name: 'KETUA RUMAH', marks: 10 }]);
    expect(x.positions.SP).toEqual(r.positions.SP);
    expect(x.involvement.negeri).toEqual([14, 3, 6]);
    expect(x.attendance).toEqual({ perMeeting: 3.5, fullAt: 1 });
    expect(x.bestOf).toBe(3);
    expect(x.grades.map((g) => g.grade)).toEqual(['A', 'B', 'C']);
  });

  it('validateRubric reports values above an element maximum and impossible attendance', () => {
    const x = cloneRubric();
    x.positions.KP[0]!.marks = 11;
    x.achievements.negeri.johan = 25;
    x.involvement.kebangsaan[0] = 21;
    x.attendance.perMeeting = 5;
    x.grades = [{ grade: 'A', min: 50 }];
    const errs = validateRubric(x);
    expect(errs).toHaveLength(5);
    expect(errs.join(' ')).toMatch(/KP PENGERUSI: 11/);
  });

  it('rubricForYear: own year, else latest earlier (unconfirmed), else default; legacy rows are never confirmed', () => {
    const r25 = { ...cloneRubric(), memberMarks: 1 };
    const r24 = { ...cloneRubric(), memberMarks: 0 };
    const rows = [{ year: 2024, rubric: r24, confirmedAt: 'x' }, { year: 2025, rubric: r25, confirmedAt: 'y' }];
    expect(rubricForYear(rows, 2025)).toMatchObject({ source: 'tahun', confirmed: true, legacy: false, rubric: { memberMarks: 1 } });
    expect(rubricForYear(rows, 2027)).toMatchObject({ source: 'tahun-lepas', fromYear: 2025, confirmed: false, rubric: { memberMarks: 1 } });
    expect(rubricForYear(rows, 2023)).toMatchObject({ source: 'lalai', confirmed: false });

    const legacy = [{ year: 2026, rubric: r25, confirmedAt: 'z', legacy: true }];
    expect(rubricForYear(legacy, 2026)).toMatchObject({ source: 'tahun', confirmed: false, legacy: true, rubric: { memberMarks: 2 } });
    expect(rubricForYear(legacy, 2027)).toMatchObject({ source: 'lalai', legacy: false });
  });
});

describe('PAJSK element marks', () => {
  const r = cloneRubric();
  it('Jadual 3 (KP/SP) and Jadual 4–6 (PBB, by rank); ahli biasa 2, ahli aktif 4', () => {
    expect(positionMarks(r, 'KP', ' pengerusi ')).toBe(10);
    expect(positionMarks(r, 'SP', 'Naib Kapten')).toBe(8);
    expect(positionMarks(r, 'KP', 'Bendahari')).toBe(8);
    expect(positionMarks(r, 'SP', 'AJK')).toBe(6);
    expect(positionMarks(r, 'PBB', 'Sarjan')).toBe(7);
    expect(positionMarks(r, 'PBB', 'Bendahari')).toBe(7);
    expect(positionMarks(r, 'PBB', 'Lans  Koperal')).toBe(5);
    expect(positionMarks(r, 'PBB', 'Ahli Jawatankuasa')).toBe(5);
    expect(positionMarks(r, 'KP', 'AHLI')).toBe(2);
    expect(positionMarks(r, 'KP', 'AHLI', true)).toBe(4);
    expect(positionMarks(r, 'KP', 'PENGERUSI', true)).toBe(10);
    expect(isOfficeHolder(r, 'KP', 'setiausaha')).toBe(true);
    expect(isOfficeHolder(r, 'KP', 'Ahli')).toBe(false);
  });
  it('Jadual 10A: 3.33 per meeting, 40 from the twelfth', () => {
    expect([0, 1, 2, 6, 11, 12, 15].map((n) => attendanceMarks(r, n))).toEqual([0, 3.33, 6.66, 19.98, 36.63, 40, 40]);
  });
  it('grade bands: lower bound inclusive', () => {
    expect(gradeFor(r, 80)).toBe('A');
    expect(gradeFor(r, 79.99)).toBe('B');
    expect(gradeFor(r, 19.9)).toBe('E');
  });
});

describe('computePajsk', () => {
  it('scores a full student: best two components averaged, converted to 100, plus ekstra kurikulum', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-pbb', 'Ketua'), mem('ali', 'u-kp', 'Setiausaha'), mem('ali', 'u-sp'), mem('ali', 'u-rs', 'KETUA')],
      attendance: [
        { studentId: 'ali', component: 'PBB', present: 12, total: 12 },
        { studentId: 'ali', component: 'KP', present: 6, total: 12 },
        { studentId: 'ali', component: 'SP', present: 13, total: 14 },
      ],
      programs: [
        program({ id: 'daerah', level: 'daerah', unitId: 'u-sp', participantIds: ['ali'],
          achievements: [{ placement: 'naib_johan', kind: 'individu', studentIds: ['ali'] }] }),
        // Higher level but only as a supporter (jenis III): 6 < daerah jenis I 11.
        program({ id: 'negeri', level: 'negeri', component: 'SP', participantIds: ['ali'], involvement: { ali: 3 } }),
      ],
      assessments: [
        assess({ studentId: 'ali', component: 'PBB', komitmen: 9, sumbangan: 8 }),
        assess({ studentId: 'ali', component: 'SP', komitmen: 7, sumbangan: 99, aktif: true }),
      ],
      extras: [{ studentId: 'ali', year: 2026, element: 'perkhidmatan', marks: 7, note: 'Pengawas' }],
    })).get('ali')!;

    // PBB: KETUA 10 + no OPR 0 + 9 + 8 + 40 + 0 = 67
    expect(res.components.PBB!.marks).toEqual({ jawatan: 10, peringkat: 0, komitmen: 9, sumbangan: 8, kehadiran: 40, pencapaian: 0 });
    expect(res.components.PBB!.total).toBe(67);
    // KP: SETIAUSAHA 8 + 6 × 3.33 = 27.98 (not assessed yet → gap reported)
    expect(res.components.KP!.total).toBe(27.98);
    // SP: ahli aktif 4 + daerah I 11 + 7 + 10 (capped) + 40 + naib johan daerah 10 = 82
    expect(res.components.SP!.marks).toEqual({ jawatan: 4, peringkat: 11, komitmen: 7, sumbangan: 10, kehadiran: 40, pencapaian: 10 });
    expect(res.components.SP!.evidence.involvement).toMatchObject({ level: 'daerah', type: 1 });
    expect(res.components.SP!.evidence.achievement).toMatchObject({ placement: 'naib_johan', level: 'daerah' });

    expect(res.counted).toEqual(['SP', 'PBB']);
    expect(res.average).toBe(74.5);
    expect(res.converted).toBe(67.73); // 74.5 / 110 × 100
    expect(res.extra).toBe(7);
    expect(res.extraElement).toBe('perkhidmatan');
    expect(res.final).toBe(74.73);
    expect(res.grade).toBe('B');
    expect(res.gaps).toEqual(['KP: komitmen/sumbangan belum dinilai']);
    expect(Object.keys(res.components)).not.toContain('RS');
  });

  it('KPM section 7 conversion: 77 → 70.00, 88 → 80.00 (grade A)', () => {
    const r = cloneRubric();
    r.bestOf = 1;
    const run = (present: number, komitmen: number) => computePajsk(input({
      rubric: r,
      memberships: [mem('ali', 'u-kp', 'PENGERUSI')],
      attendance: [{ studentId: 'ali', component: 'KP', present, total: 12 }],
      programs: [program({ id: 'n', level: 'negeri', component: 'KP', participantIds: ['ali'] })],
      assessments: [assess({ studentId: 'ali', component: 'KP', komitmen, sumbangan: 10 })],
    })).get('ali')!;
    // 10 + 14 + k + 10 + 40 + 0
    expect(run(12, 3)).toMatchObject({ average: 77, converted: 70, final: 70, grade: 'B' });
    expect(run(12, 10).average).toBe(84);
    const top = cloneRubric();
    top.bestOf = 1;
    top.involvement.negeri[0] = 18;
    const res = computePajsk(input({
      rubric: top,
      memberships: [mem('ali', 'u-kp', 'PENGERUSI')],
      attendance: [{ studentId: 'ali', component: 'KP', present: 12, total: 12 }],
      programs: [program({ id: 'n', level: 'negeri', component: 'KP', participantIds: ['ali'] })],
      assessments: [assess({ studentId: 'ali', component: 'KP', komitmen: 10, sumbangan: 10 })],
    })).get('ali')!;
    expect(res).toMatchObject({ average: 88, converted: 80, grade: 'A' });
  });

  it('a single component still divides by bestOf; few meetings are reported as a gap', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-kp')],
      attendance: [{ studentId: 'ali', component: 'KP', present: 10, total: 10 }],
    })).get('ali')!;
    expect(res.components.KP!.total).toBe(2 + 33.3);
    expect(res.average).toBe(17.65);
    expect(res.gaps).toContain('Tiada penglibatan PBB');
    expect(res.gaps).toContain('KP: 10 perjumpaan direkod (markah penuh pada 12)');
  });

  it('no PAJSK involvement is TL (ekstra alone does not count); an OPR alone creates a component', () => {
    const out = computePajsk(input({
      studentIds: ['ali', 'bob'],
      memberships: [mem('ali', 'u-rs')],
      programs: [program({ id: 'p', level: 'zon', component: 'KP', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['bob'] }] })],
      extras: [{ studentId: 'ali', year: 2026, element: 'nilam', marks: 5, note: '' }],
    }));
    expect(out.get('ali')).toMatchObject({ grade: 'TL', final: 0, extra: 0, counted: [] });
    const bob = out.get('bob')!;
    expect(bob.components.KP!.marks).toMatchObject({ jawatan: 0, peringkat: 11, pencapaian: 11, kehadiran: 0 });
    expect(bob).toMatchObject({ average: 11, converted: 10, grade: 'E' });
  });

  it('school-level OPR gives no penglibatan marks but its placements count', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-sp')],
      programs: [program({ id: 's', level: 'sekolah', component: 'SP', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['ali'] }] })],
    })).get('ali')!;
    expect(res.components.SP!.marks).toMatchObject({ peringkat: 0, pencapaian: 8 });
  });

  it('best achievement and best penglibatan win across programmes; programmes without a component are ignored', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-sp')],
      programs: [
        program({ id: 'a', level: 'kebangsaan', component: 'SP', achievements: [{ placement: 'kelima', kind: 'individu', studentIds: ['ali'] }] }),
        program({ id: 'b', level: 'zon', component: 'SP', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['ali'] }] }),
        program({ id: 'c', level: 'antarabangsa', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['ali'] }] }),
        // An achiever listed as committee is still scored as a participant.
        program({ id: 'd', level: 'negeri', component: 'SP', participantIds: ['ali'], involvement: { ali: 2 },
          achievements: [{ placement: 'penyertaan', kind: 'individu', studentIds: ['ali'] }] }),
      ],
    })).get('ali')!;
    expect(res.components.SP!.marks.pencapaian).toBe(13); // kebangsaan kelima 13 beats zon johan 11
    expect(res.components.SP!.marks.peringkat).toBe(17);
  });

  it('final is capped at 100 and ekstra is capped at its maximum', () => {
    const r = cloneRubric();
    r.bestOf = 1;
    const res = computePajsk(input({
      rubric: r,
      memberships: [mem('ali', 'u-kp', 'PENGERUSI')],
      attendance: [{ studentId: 'ali', component: 'KP', present: 12, total: 12 }],
      programs: [program({ id: 'x', level: 'antarabangsa', component: 'KP', participantIds: ['ali'],
        achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['ali'] }] })],
      assessments: [assess({ studentId: 'ali', component: 'KP', komitmen: 10, sumbangan: 10 })],
      extras: [{ studentId: 'ali', year: 2026, element: 'anugerah_khas', marks: 15, note: '' }],
    })).get('ali')!;
    expect(res).toMatchObject({ average: 110, converted: 100, extra: 10, final: 100, grade: 'A' });
  });

  it('respects a school-edited rubric', () => {
    const r = cloneRubric();
    r.memberMarks = 0;
    r.bestOf = 3;
    r.max.kehadiran = 50;
    r.attendance = { perMeeting: 5, fullAt: 10 };
    const res = computePajsk(input({
      rubric: r,
      memberships: [mem('ali', 'u-kp')],
      attendance: [{ studentId: 'ali', component: 'KP', present: 5, total: 10 }],
    })).get('ali')!;
    expect(res.components.KP!.marks.jawatan).toBe(0);
    expect(res.components.KP!.marks.kehadiran).toBe(25);
    expect(res.average).toBe(8.33);
    expect(res.final).toBe(6.94); // 8.33 / 120 × 100
  });

  it('grade distribution lists every band in order with TL last', () => {
    const out = computePajsk(input({ studentIds: ['ali', 'bob'], memberships: [mem('bob', 'u-kp')] }));
    expect(gradeDistribution(DEFAULT_PAJSK_RUBRIC, out.values())).toEqual([
      { grade: 'A', count: 0 }, { grade: 'B', count: 0 }, { grade: 'C', count: 0 }, { grade: 'D', count: 0 },
      { grade: 'E', count: 1 }, { grade: 'TL', count: 1 },
    ]);
  });
});
