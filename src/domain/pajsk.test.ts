import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAJSK_RUBRIC, attendanceMarks, cloneRubric, componentMax, computePajsk, gradeDistribution, gradeFor,
  parseRubric, positionMarks, rubricForYear, validateRubric, type PajskInput,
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

function input(over: Partial<PajskInput> = {}): PajskInput {
  return {
    rubric: cloneRubric(), studentIds: ['ali'], units, memberships: [], attendance: [], programs: [], assessments: [], ...over,
  };
}

describe('PAJSK rubric', () => {
  it('default follows the KPM structure: 6 elements totalling 110, best 2 of 3, A–E bands', () => {
    expect(componentMax(DEFAULT_PAJSK_RUBRIC)).toBe(110);
    expect(DEFAULT_PAJSK_RUBRIC.bestOf).toBe(2);
    expect(DEFAULT_PAJSK_RUBRIC.grades.map((g) => `${g.grade}${g.min}`)).toEqual(['A80', 'B60', 'C40', 'D20', 'E0']);
    expect(validateRubric(DEFAULT_PAJSK_RUBRIC)).toEqual([]);
  });

  it('parseRubric never throws and repairs bad stored JSON', () => {
    expect(parseRubric(null)).toEqual(cloneRubric());
    const r = parseRubric({
      max: { jawatan: '12', kehadiran: -5, pencapaian: 1e9 },
      positions: [{ name: ' ketua ', marks: 9.6 }, { name: 'KETUA', marks: 1 }, { name: '', marks: 3 }, 'junk'],
      levels: { negeri: 'abc' },
      bestOf: 9,
      grades: [{ grade: 'b', min: 50 }, { grade: 'a', min: 75 }, { grade: 'z', min: 'x' }, { grade: 'c', min: 0 }],
    });
    expect(r.max.jawatan).toBe(12);
    expect(r.max.kehadiran).toBe(0);
    expect(r.max.pencapaian).toBe(100);
    expect(r.positions).toEqual([{ name: 'KETUA', marks: 10 }]);
    expect(r.levels.negeri).toBe(DEFAULT_PAJSK_RUBRIC.levels.negeri);
    expect(r.bestOf).toBe(3);
    expect(r.grades.map((g) => g.grade)).toEqual(['A', 'B', 'C']);
  });

  it('validateRubric reports values above an element maximum', () => {
    const r = cloneRubric();
    r.positions[0]!.marks = 11;
    r.achievements.negeri.johan = 25;
    r.grades = [{ grade: 'A', min: 50 }];
    const errs = validateRubric(r);
    expect(errs).toHaveLength(3);
    expect(errs.join(' ')).toMatch(/PENGERUSI.*11/);
  });

  it('rubricForYear: own year, else latest earlier (unconfirmed), else default', () => {
    const r25 = { ...cloneRubric(), memberMarks: 1 };
    const r24 = { ...cloneRubric(), memberMarks: 2 };
    const rows = [{ year: 2024, rubric: r24, confirmedAt: 'x' }, { year: 2025, rubric: r25, confirmedAt: 'y' }];
    expect(rubricForYear(rows, 2025)).toMatchObject({ source: 'tahun', confirmed: true, rubric: { memberMarks: 1 } });
    expect(rubricForYear(rows, 2027)).toMatchObject({ source: 'tahun-lepas', fromYear: 2025, confirmed: false, rubric: { memberMarks: 1 } });
    expect(rubricForYear(rows, 2023)).toMatchObject({ source: 'lalai', confirmed: false });
  });
});

describe('PAJSK element marks', () => {
  const r = cloneRubric();
  it('position: case-insensitive table lookup, else ordinary member marks', () => {
    expect(positionMarks(r, ' pengerusi ')).toBe(10);
    expect(positionMarks(r, 'AHLI')).toBe(3);
    expect(positionMarks(r, 'Jurugambar')).toBe(3);
  });
  it('attendance: proportional to the maximum, safe with no meetings or bad counts', () => {
    expect(attendanceMarks(r, 10, 10)).toBe(40);
    expect(attendanceMarks(r, 9, 12)).toBe(30);
    expect(attendanceMarks(r, 0, 0)).toBe(0);
    expect(attendanceMarks(r, 15, 10)).toBe(40);
  });
  it('grade bands: lower bound inclusive', () => {
    expect(gradeFor(r, 80)).toBe('A');
    expect(gradeFor(r, 79.99)).toBe('B');
    expect(gradeFor(r, 0)).toBe('E');
  });
});

describe('computePajsk', () => {
  it('scores a full student: best two components averaged, converted to 100', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-pbb', 'Ketua'), mem('ali', 'u-kp', 'Setiausaha'), mem('ali', 'u-sp'), mem('ali', 'u-rs', 'KETUA')],
      attendance: [
        { studentId: 'ali', component: 'PBB', present: 10, total: 10 },
        { studentId: 'ali', component: 'KP', present: 6, total: 12 },
        { studentId: 'ali', component: 'SP', present: 12, total: 12 },
      ],
      programs: [
        program({ id: 'daerah', level: 'daerah', unitId: 'u-sp', participantIds: ['ali'],
          achievements: [{ placement: 'naib_johan', kind: 'individu', studentIds: ['ali'] }] }),
        program({ id: 'negeri', level: 'negeri', component: 'SP', participantIds: ['ali'] }),
      ],
      assessments: [
        { studentId: 'ali', year: 2026, component: 'PBB', komitmen: 9, sumbangan: 8, note: '' },
        { studentId: 'ali', year: 2026, component: 'SP', komitmen: 7, sumbangan: 99, note: '' },
      ],
    })).get('ali')!;

    // PBB: jawatan 10 + sekolah 6 + 9 + 8 + 40 + 0 = 73
    expect(res.components.PBB!.marks).toEqual({ jawatan: 10, peringkat: 6, komitmen: 9, sumbangan: 8, kehadiran: 40, pencapaian: 0 });
    expect(res.components.PBB!.total).toBe(73);
    // KP: 8 + 6 + 0 + 0 + 20 + 0 = 34 (not assessed yet → gap reported)
    expect(res.components.KP!.total).toBe(34);
    // SP: ahli 3 + negeri 14 (highest level wins) + 7 + 10 (capped) + 40 + naib johan daerah 9 = 83
    expect(res.components.SP!.marks.peringkat).toBe(14);
    expect(res.components.SP!.marks.sumbangan).toBe(10);
    expect(res.components.SP!.marks.pencapaian).toBe(9);
    expect(res.components.SP!.total).toBe(83);
    expect(res.components.SP!.evidence.achievement).toMatchObject({ placement: 'naib_johan', level: 'daerah' });

    expect(res.counted).toEqual(['SP', 'PBB']);
    expect(res.average).toBe(78);
    expect(res.final).toBe(70.91); // 78 / 110 × 100
    expect(res.grade).toBe('B');
    expect(res.gaps).toEqual(['KP: komitmen/sumbangan belum dinilai']);
    expect(Object.keys(res.components)).not.toContain('RS');
  });

  it('a single component still divides by bestOf (joining less is not rewarded)', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-kp')],
      attendance: [{ studentId: 'ali', component: 'KP', present: 10, total: 10 }],
    })).get('ali')!;
    expect(res.components.KP!.total).toBe(3 + 6 + 40);
    expect(res.average).toBe(24.5);
    expect(res.gaps).toContain('Tiada penglibatan PBB');
  });

  it('a student with no PAJSK involvement is TL; an OPR alone creates a component', () => {
    const out = computePajsk(input({
      studentIds: ['ali', 'bob'],
      memberships: [mem('ali', 'u-rs')],
      programs: [program({ id: 'p', level: 'zon', component: 'KP', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['bob'] }] })],
    }));
    expect(out.get('ali')).toMatchObject({ grade: 'TL', final: 0, counted: [] });
    const bob = out.get('bob')!;
    expect(bob.components.KP!.marks).toMatchObject({ jawatan: 0, peringkat: 8, pencapaian: 8, kehadiran: 0 });
    expect(bob.grade).toBe('E');
  });

  it('best achievement wins across programmes; programmes without a component are ignored', () => {
    const res = computePajsk(input({
      memberships: [mem('ali', 'u-sp')],
      programs: [
        program({ id: 'a', level: 'kebangsaan', component: 'SP', achievements: [{ placement: 'kelima', kind: 'individu', studentIds: ['ali'] }] }),
        program({ id: 'b', level: 'zon', component: 'SP', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['ali'] }] }),
        program({ id: 'c', level: 'antarabangsa', achievements: [{ placement: 'johan', kind: 'individu', studentIds: ['ali'] }] }),
      ],
    })).get('ali')!;
    expect(res.components.SP!.marks.pencapaian).toBe(13); // kebangsaan 17 − 4 beats zon johan 8
    expect(res.components.SP!.marks.peringkat).toBe(17);
  });

  it('respects a school-edited rubric', () => {
    const r = cloneRubric();
    r.memberMarks = 0;
    r.bestOf = 3;
    r.max.kehadiran = 50;
    const res = computePajsk(input({
      rubric: r,
      memberships: [mem('ali', 'u-kp')],
      attendance: [{ studentId: 'ali', component: 'KP', present: 5, total: 10 }],
    })).get('ali')!;
    expect(res.components.KP!.marks.jawatan).toBe(0);
    expect(res.components.KP!.marks.kehadiran).toBe(25);
    expect(res.average).toBe(round(31 / 3));
    expect(res.final).toBe(round((round(31 / 3) / 120) * 100));
  });

  it('grade distribution lists every band in order with TL last', () => {
    const out = computePajsk(input({ studentIds: ['ali', 'bob'], memberships: [mem('bob', 'u-kp')] }));
    expect(gradeDistribution(DEFAULT_PAJSK_RUBRIC, out.values())).toEqual([
      { grade: 'A', count: 0 }, { grade: 'B', count: 0 }, { grade: 'C', count: 0 }, { grade: 'D', count: 0 },
      { grade: 'E', count: 1 }, { grade: 'TL', count: 1 },
    ]);
  });
});

function round(n: number) { return Math.round(n * 100) / 100; }
