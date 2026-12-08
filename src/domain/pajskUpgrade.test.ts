import { describe, expect, it } from 'vitest';
import { cloneRubric, computePajsk, type PajskAssessment } from './pajsk';
import { describeLever, gradeUpgrades, upgradeCounts } from './pajskUpgrade';
import type { Membership, Program, StudentAttendanceSummary, Unit } from './types';

const units: Unit[] = [
  { id: 'u-kp', component: 'KP', name: 'KELAB ROBOTIK', maxMembers: 0, registrationOpen: true, active: true },
  { id: 'u-sp', component: 'SP', name: 'CATUR', maxMembers: 0, registrationOpen: true, active: true },
];
const mem = (studentId: string, unitId: 'u-kp' | 'u-sp', position = 'Ahli'): Membership => ({
  id: `${studentId}-${unitId}`, year: 2026, studentId, unitId, component: unitId === 'u-kp' ? 'KP' : 'SP', position, positionRank: 99,
});
const att = (studentId: string, component: 'KP' | 'SP', present: number): StudentAttendanceSummary => ({ studentId, component, present, total: 14 });
const assess = (studentId: string, component: 'KP' | 'SP', komitmen?: number, sumbangan?: number, aktif = false): PajskAssessment =>
  ({ studentId, year: 2026, component, komitmen, sumbangan, aktif, note: '' });
const zon: Program = {
  id: 'p', year: 2026, type: 'kejohanan', name: 'ZON', level: 'zon', startDate: '2026-04-01', venue: 'X', preparedByName: 'Y', photos: [],
  component: 'SP', unitId: 'u-sp', participantIds: ['siti', 'eja'], involvement: { siti: 2, eja: 2 }, teacherIds: [], achievements: [], createdAt: '2026-04-01',
};
const people = ['ali', 'siti', 'amir', 'dina', 'eja', 'tl'];
const rubric = cloneRubric();
const results = computePajsk({
  rubric, studentIds: people, units, programs: [zon],
  memberships: people.filter((p) => p !== 'tl').flatMap((p) => [mem(p, 'u-kp'), mem(p, 'u-sp')]),
  attendance: [
    att('ali', 'KP', 12), att('ali', 'SP', 12), att('siti', 'KP', 12), att('siti', 'SP', 12), att('amir', 'KP', 10), att('amir', 'SP', 12),
    att('dina', 'KP', 12), att('dina', 'SP', 12), att('eja', 'KP', 9), att('eja', 'SP', 12),
  ],
  assessments: [
    assess('ali', 'KP', 8, 8), assess('ali', 'SP', 8, 8),
    assess('siti', 'KP', 10, 8), assess('siti', 'SP', 10, 10),
    assess('amir', 'SP', 10, 10),
    assess('eja', 'KP', 10, 10, true), assess('eja', 'SP', 10, 10, true),
  ],
});
const hints = gradeUpgrades(rubric, results.values(), { nearGap: 10 });
const of = (id: string) => hints.find((h) => h.studentId === id);

describe('Peluang naik gred', () => {
  it('ali (C, 52.73): 8 ekstra marks are enough; a daerah programme or aktif alone is not', () => {
    const h = of('ali')!;
    expect([h.final, h.grade, h.next, h.target, h.gap]).toEqual([52.73, 'C', 'B', 60, 7.27]);
    const by = Object.fromEntries(h.levers.map((l) => [l.kind, l]));
    expect(by.penglibatan).toMatchObject({ level: 'zon', enough: false, final: 57.73 });
    expect(by.ekstra).toMatchObject({ need: 8, enough: true, final: 60.73 });
    expect(by.aktif).toMatchObject({ components: ['KP', 'SP'], enough: false, final: 54.55 });
    expect(h.levers[0]).toMatchObject({ kind: 'ekstra', enough: true });
  });

  it('penglibatan suggestions stop at daerah unless a higher level is allowed', () => {
    const lv = (o?: Parameters<typeof gradeUpgrades>[2]) => gradeUpgrades(rubric, results.values(), { nearGap: 10, ...o })
      .find((h) => h.studentId === 'ali')!.levers.find((l) => l.kind === 'penglibatan');
    expect(lv()).toMatchObject({ level: 'zon', enough: false });
    expect(lv({ maxLevel: 'antarabangsa' })).toMatchObject({ level: 'kebangsaan', enough: true });
  });

  it('siti (59.09): ahli aktif in both units, zon penglibatan, or 1 ekstra mark each reach B', () => {
    const h = of('siti')!;
    expect([h.final, h.gap]).toEqual([59.09, 0.91]);
    const by = Object.fromEntries(h.levers.map((l) => [l.kind, l]));
    expect(by.aktif).toMatchObject({ enough: true, final: 60.91 });
    expect(by.penglibatan).toMatchObject({ enough: true, level: 'zon' });
    expect(by.ekstra).toMatchObject({ enough: true, need: 1 });
  });

  it('dina (D, 38.18): completing the assessment needs only 4 marks', () => {
    const h = of('dina')!;
    expect([h.grade, h.next, h.gap]).toEqual(['D', 'C', 1.82]);
    expect(h.levers.find((l) => l.kind === 'penilaian')).toMatchObject({ need: 4, enough: true });
  });

  it('eja: two more meetings in KP are enough', () => {
    expect(of('eja')!.levers.find((l) => l.kind === 'kehadiran')).toMatchObject({ components: ['KP'], need: 2, enough: true });
  });

  it('lists only students within nearGap (default 5) of the next grade, never TL', () => {
    const near = gradeUpgrades(rubric, results.values()).map((h) => h.studentId);
    expect(near).toEqual(expect.arrayContaining(['siti', 'dina']));
    expect(near).not.toContain('ali'); // 7.27 away: eight ekstra marks is not a small step
    expect(of('amir')).toBeUndefined(); // 15.77 away
    expect(gradeUpgrades(rubric, results.values(), { nearGap: 20 }).some((h) => h.studentId === 'amir')).toBe(true);
    expect(gradeUpgrades(rubric, results.values(), { nearGap: 100 }).some((h) => h.studentId === 'tl')).toBe(false);
  });

  it('every suggested final matches a real recomputation (same arithmetic as the engine)', () => {
    const ekstra = of('ali')!.levers.find((l) => l.kind === 'ekstra')!;
    const real = computePajsk({
      rubric, studentIds: ['ali'], units, programs: [],
      memberships: [mem('ali', 'u-kp'), mem('ali', 'u-sp')], attendance: [att('ali', 'KP', 12), att('ali', 'SP', 12)],
      assessments: [assess('ali', 'KP', 8, 8), assess('ali', 'SP', 8, 8)],
      extras: [{ studentId: 'ali', year: 2026, element: 'nilam', marks: ekstra.need!, note: '' }],
    }).get('ali')!;
    expect(real.final).toBe(ekstra.final);
    expect(real.grade).toBe('B');
  });

  it('sorted closest first; counts per sufficient action', () => {
    expect(hints.map((h) => h.gap)).toEqual([...hints.map((h) => h.gap)].sort((a, b) => a - b));
    const c = upgradeCounts(hints);
    expect(c.ekstra).toBeGreaterThanOrEqual(3);
    expect(c.aktif).toBeGreaterThanOrEqual(2);
  });

  it('describes each action in one actionable line', () => {
    const unit = (c: string) => (c === 'KP' ? 'KELAB ROBOTIK' : 'CATUR');
    const lines = Object.fromEntries(hints.flatMap((h) => h.levers).map((l) => [l.kind, describeLever(l, unit)]));
    expect(lines.aktif).toBe('Tanda ahli aktif (KELAB ROBOTIK, CATUR)');
    expect(lines.kehadiran).toBe('Hadir 2 perjumpaan lagi (KELAB ROBOTIK)');
    expect(lines.penglibatan).toMatch(/^Sertai 1 program peringkat zon sebagai peserta \((KELAB ROBOTIK|CATUR)\)$/);
    expect(lines.ekstra).toMatch(/^Ekstra kurikulum \d+ markah$/);
    expect(lines.penilaian).toMatch(/^Nilai komitmen \+ sumbangan, sekurang-kurangnya \d+ markah \((KELAB ROBOTIK|CATUR)\)$/);
  });
});
