import { describe, expect, it } from 'vitest';
import { cloneRubric, computePajsk, type PajskAssessment, type PajskExtra } from './pajsk';
import { buildSppbRows, formatIc, SPPB_HEADER } from './sppb';
import type { Membership, Program, StudentAttendanceSummary, Unit } from './types';

const units: Unit[] = [
  { id: 'u-pbb', component: 'PBB', name: 'PENGAKAP', maxMembers: 0, registrationOpen: true, active: true },
  { id: 'u-kp', component: 'KP', name: 'KELAB ROBOTIK', maxMembers: 0, registrationOpen: true, active: true },
  { id: 'u-sp', component: 'SP', name: 'CATUR', maxMembers: 0, registrationOpen: true, active: true },
];
const mem = (studentId: string, unitId: string, position = 'Ahli'): Membership => ({
  id: `${studentId}-${unitId}`, year: 2026, studentId, unitId,
  component: units.find((u) => u.id === unitId)!.component, position, positionRank: 99,
});
const att = (studentId: string, component: 'PBB' | 'KP' | 'SP', present: number, total = 14): StudentAttendanceSummary =>
  ({ studentId, component, present, total });
const assess = (studentId: string, component: 'PBB' | 'KP' | 'SP', a: Partial<PajskAssessment> = {}): PajskAssessment =>
  ({ studentId, year: 2026, component, komitmen: 8, sumbangan: 10, aktif: false, note: '', ...a });

const students = [
  { id: 'siti', name: 'SITI AMINAH', className: '4 BESTARI', icNo: '100305111234' },
  { id: 'ali', name: 'ALI BIN ABU', className: '4 BESTARI' },
  { id: 'chong', name: 'CHONG MEI LING', className: '10 AMANAH' },
  { id: 'tl', name: 'TIADA PENGLIBATAN', className: '4 BESTARI' },
];
const robotik: Program = {
  id: 'p1', year: 2026, type: 'pertandingan', name: 'ROBOTIK ZON', level: 'zon', startDate: '2026-05-09', venue: 'X',
  preparedByName: 'Y', photos: [], component: 'KP', unitId: 'u-kp', participantIds: ['siti', 'ali'], involvement: { ali: 2 },
  teacherIds: [], achievements: [{ placement: 'johan', kind: 'berkumpulan', category: '', event: 'ROBOT', studentIds: ['siti'] }],
  createdAt: '2026-05-09',
};
const extras: PajskExtra[] = [{ studentId: 'siti', year: 2026, element: 'perkhidmatan', marks: 7, note: 'Pengawas sekolah' }];

const rubric = cloneRubric();
const results = computePajsk({
  rubric, studentIds: students.map((s) => s.id), units,
  memberships: [mem('siti', 'u-kp', 'pengerusi'), mem('siti', 'u-pbb'), mem('ali', 'u-kp'), mem('ali', 'u-sp'), mem('chong', 'u-sp')],
  attendance: [att('siti', 'KP', 13), att('siti', 'PBB', 12), att('ali', 'KP', 9), att('ali', 'SP', 8, 9), att('chong', 'SP', 14)],
  programs: [robotik],
  assessments: [assess('siti', 'KP'), assess('siti', 'PBB', { aktif: true }), assess('ali', 'KP'), assess('chong', 'SP', { komitmen: undefined })],
  extras,
});
const base = { rubric, results, students, units, extras };
const col = (name: (typeof SPPB_HEADER)[number]) => SPPB_HEADER.indexOf(name);

describe('SPPB export', () => {
  const rows = buildSppbRows(base);

  it('one row per student × SPPB tab, sorted by class (numeric) then name, tabs in SPPB order', () => {
    expect(rows.every((r) => r.length === SPPB_HEADER.length)).toBe(true);
    expect(rows.map((r) => `${r[col('Nama murid')]}|${r[col('Tab SPPB')]}`)).toEqual([
      'ALI BIN ABU|Kelab dan Persatuan', 'ALI BIN ABU|Sukan dan Permainan',
      'SITI AMINAH|Kelab dan Persatuan', 'SITI AMINAH|Badan Beruniform', 'SITI AMINAH|Ekstra Kurikulum',
      'TIADA PENGLIBATAN|',
      'CHONG MEI LING|Sukan dan Permainan',
    ]);
  });

  it('carries the SPPB choices (position, level, jenis, placement) beside the marks', () => {
    const kp = rows.find((r) => r[col('Nama murid')] === 'SITI AMINAH' && r[col('Tab SPPB')] === 'Kelab dan Persatuan')!;
    expect(kp[col('No. KP / MyKid')]).toBe('100305-11-1234');
    expect(kp[col('Unit / elemen')]).toBe('KELAB ROBOTIK');
    expect(kp[col('Jawatan')]).toBe('PENGERUSI');
    expect(kp[col('Markah jawatan')]).toBe(10);
    expect([kp[col('Pelibatan: peringkat')], kp[col('Pelibatan: jenis')], kp[col('Markah pelibatan')]]).toEqual(['Zon', 'I', 11]);
    expect([kp[col('Pencapaian')], kp[col('Markah pencapaian')]]).toEqual(['Johan · Zon', 11]);
    expect([kp[col('Kehadiran (kali)')], kp[col('Markah kehadiran')]]).toEqual([13, 40]);
    expect(kp[col('Jumlah')]).toBe(10 + 11 + 8 + 10 + 40 + 11);
    expect(kp[col('Bukti')]).toBe('Pelibatan: ROBOTIK ZON · Pencapaian: ROBOTIK ZON');
    expect(kp[col('Semakan')]).toBe('Sedia');

    const ali = rows.find((r) => r[col('Nama murid')] === 'ALI BIN ABU' && r[col('Tab SPPB')] === 'Kelab dan Persatuan')!;
    expect([ali[col('Jawatan')], ali[col('Pelibatan: jenis')], ali[col('Markah pelibatan')]]).toEqual(['Ahli berdaftar', 'II', 8]);
    const pbb = rows.find((r) => r[col('Nama murid')] === 'SITI AMINAH' && r[col('Tab SPPB')] === 'Badan Beruniform')!;
    expect([pbb[col('Jawatan')], pbb[col('Markah jawatan')], pbb[col('Pelibatan: peringkat')]]).toEqual(['Ahli aktif', 4, '']);
  });

  it('leaves unassessed teacher fields blank and says what to check', () => {
    const sp = rows.find((r) => r[col('Nama murid')] === 'ALI BIN ABU' && r[col('Tab SPPB')] === 'Sukan dan Permainan')!;
    expect([sp[col('Komitmen')], sp[col('Khidmat sumbangan')]]).toEqual(['', '']);
    expect(sp[col('Semakan')]).toBe('Semak: komitmen/sumbangan belum dinilai; 9 perjumpaan direkod (markah penuh pada 12)');
    const chong = rows.find((r) => r[col('Nama murid')] === 'CHONG MEI LING')!;
    expect([chong[col('Komitmen')], chong[col('Khidmat sumbangan')]]).toEqual(['', 10]);
  });

  it('ekstra kurikulum and TL rows', () => {
    const ex = rows.find((r) => r[col('Tab SPPB')] === 'Ekstra Kurikulum')!;
    expect([ex[col('Unit / elemen')], ex[col('Jumlah')], ex[col('Bukti')]]).toEqual(['Perkhidmatan (Ketua Murid, Pengawas, PRS…)', 7, 'Pengawas sekolah']);
    const tl = rows.find((r) => r[col('Nama murid')] === 'TIADA PENGLIBATAN')!;
    expect(tl[col('Semakan')]).toMatch(/^Tidak laksana \(TL\)/);
  });

  it('filters by class, or by unit for an advisor (no ekstra or TL rows)', () => {
    expect(new Set(buildSppbRows({ ...base, className: '10 AMANAH' }).map((r) => r[col('Nama murid')]))).toEqual(new Set(['CHONG MEI LING']));
    const kp = buildSppbRows({ ...base, unitId: 'u-kp' });
    expect(kp.map((r) => `${r[col('Nama murid')]}|${r[col('Tab SPPB')]}`)).toEqual(['ALI BIN ABU|Kelab dan Persatuan', 'SITI AMINAH|Kelab dan Persatuan']);
  });

  it('formats IC numbers as text-safe 6-2-4, leaves others as given', () => {
    expect(formatIc('100305111234')).toBe('100305-11-1234');
    expect(formatIc('100305-11-1234')).toBe('100305-11-1234');
    expect(formatIc(' A1234567 ')).toBe('A1234567');
    expect(formatIc(undefined)).toBe('');
  });
});
