import { describe, expect, it } from 'vitest';
import { buildProgressReport, compareSnapshots, snapshotOf, type PajskSnapshotRow } from './pajskProgress';
import type { PajskResult } from './pajsk';
import type { Membership, Unit } from './types';

const ORDER = ['A', 'B', 'C', 'D', 'E'];
const unit = (id: string, component: Unit['component'], name: string): Unit =>
  ({ id, component, name, maxMembers: 0, registrationOpen: true, active: true });
const mem = (studentId: string, unitId: string, component: Membership['component']): Membership =>
  ({ id: `${studentId}-${unitId}`, year: 2027, studentId, unitId, component, position: 'Ahli', positionRank: 99 });

const students = ['ali', 'bob', 'cik', 'dan', 'eva', 'fay'].map((id, i) => ({ id, name: id.toUpperCase(), className: i < 3 ? '4 B' : '4 A' }));
const units = [unit('rb', 'KP', 'ROBOTIK'), unit('bs', 'SP', 'BOLA SEPAK'), unit('rm', 'RS', 'RUMAH MERAH')];
const memberships = [
  mem('ali', 'rb', 'KP'), mem('bob', 'rb', 'KP'), mem('cik', 'bs', 'SP'), mem('dan', 'bs', 'SP'), mem('eva', 'bs', 'SP'),
  mem('ali', 'rm', 'RS'), mem('fay', 'rb', 'KP'),
];
const snapshots: PajskSnapshotRow[] = [
  // listed out of order on purpose
  { month: '2027-04', data: { grades: { ali: [57, 'C'], bob: [58, 'C'], cik: [41, 'C'], dan: [62, 'B'], eva: [30, 'D'] }, near: ['bob', 'ali'] } },
  { month: '2027-03', data: { grades: { ali: [55, 'C'], bob: [50, 'C'], cik: [40, 'C'], dan: [61, 'B'] }, near: ['ali'] } },
];
// now: ali C→B (listed), bob C→B (listed in April at C), cik stays, dan B→C (down), eva D→C (joined in April, not listed), fay new
const current = { grades: { ali: [61, 'B'], bob: [62, 'B'], cik: [44, 'C'], dan: [59, 'C'], eva: [41, 'C'], fay: [70, 'B'] }, near: [] } as never;

describe('PAJSK progress', () => {
  it('snapshotOf leaves out TL', () => {
    const r = (studentId: string, final: number, grade: string) => ({ studentId, final, grade }) as PajskResult;
    expect(snapshotOf([r('a', 61, 'B'), r('b', 0, 'TL')], ['a'])).toEqual({ grades: { a: [61, 'B'] }, near: ['a'] });
  });

  it('compareSnapshots counts up / down / from the list and the average change', () => {
    const [april, march] = snapshots as [PajskSnapshotRow, PajskSnapshotRow];
    expect(compareSnapshots(ORDER, '2027-03', march.data, april.data)).toEqual(
      { since: '2027-03', improved: 0, from_list: 0, down: 0, avg_delta: 3 });
    expect(compareSnapshots(ORDER, '2027-04', april.data, current)).toEqual(
      { since: '2027-04', improved: 3, from_list: 2, down: 1, avg_delta: 3.8 });
  });

  it('year report: each student from their first snapshot to today', () => {
    const rep = buildProgressReport({ gradeOrder: ORDER, snapshots, current, students, units, memberships, meetings: [
      { unitId: 'rb' }, { unitId: 'rb' }, { unitId: 'bs' }, { unitId: 'bs' }, { unitId: 'bs' },
    ] })!;
    expect(rep.from).toBe('2027-03');
    expect(rep.months.map((m) => m.month)).toEqual(['2027-03', '2027-04', 'sekarang']);
    expect(rep.start).toMatchObject({ graded: 4, grades: { C: 3, B: 1 }, goodShare: 25, average: 51.5, near: 1 });
    expect(rep.now).toMatchObject({ graded: 6, grades: { B: 3, C: 3 }, goodShare: 50 });
    expect(rep.compared).toBe(5);   // fay has no earlier snapshot
    expect(rep.improved).toBe(3);   // ali, bob, eva
    expect(rep.listed).toBe(2);     // ali (March), bob (April, still C)
    expect(rep.down).toBe(1);       // dan
    expect(rep.avgDelta).toBe(6.2); // (6 + 12 + 4 - 2 + 11) / 5
    expect(rep.students.map((x) => [x.name, x.from[1], x.to[1], x.listed])).toEqual([
      ['EVA', 'D', 'C', false], ['ALI', 'C', 'B', true], ['BOB', 'C', 'B', true],
    ]);
    // Most active first: meetings are the unit's own doing; grades are the student's whole year.
    expect(rep.units).toEqual([
      { unitId: 'bs', name: 'BOLA SEPAK', component: 'SP', compared: 3, improved: 1, avgDelta: 4.33, meetings: 3 },
      { unitId: 'rb', name: 'ROBOTIK', component: 'KP', compared: 2, improved: 2, avgDelta: 9, meetings: 2 },
    ]);
  });

  it('a list after the student already moved up does not count as "from the list"', () => {
    const snaps: PajskSnapshotRow[] = [
      { month: '2027-03', data: { grades: { ali: [55, 'C'] }, near: [] } },
      { month: '2027-05', data: { grades: { ali: [76, 'B'] }, near: ['ali'] } },   // listed for B→A
    ];
    const rep = buildProgressReport({ gradeOrder: ORDER, snapshots: snaps, current: { grades: { ali: [77, 'B'] }, near: [] },
      students, units, memberships, meetings: [] })!;
    expect(rep.improved).toBe(1);
    expect(rep.listed).toBe(0);
  });

  it('no snapshot yet: no report; departed students are not counted', () => {
    expect(buildProgressReport({ gradeOrder: ORDER, snapshots: [], current, students, units, memberships, meetings: [] })).toBeNull();
    const rep = buildProgressReport({ gradeOrder: ORDER, snapshots, current, students: students.filter((x) => x.id !== 'ali'),
      units, memberships, meetings: [] })!;
    expect(rep.compared).toBe(4);
    expect(rep.students.some((x) => x.id === 'ali')).toBe(false);
  });
});
