// Export for keying PAJSK scores into KPM's SPPB (Sistem Pengurusan Pentaksiran
// Bersepadu, Modul PAJSK).
//
// SPPB has no bulk import: teachers key in each student's form by hand. The form
// has one tab per activity type (Kelab dan Persatuan, Badan Beruniform, Sukan dan
// Permainan, Ekstra Kurikulum) and, per tab, the fields Jawatan, Pelibatan,
// Komitmen, Khidmat sumbangan, Kehadiran and Pencapaian. So this export has one
// row per student per tab, in that order, carrying both the choice to make in
// SPPB (position, level, jenis, placement) and the marks KokoHub expects, so the
// teacher can type it in and cross-check what SPPB computes.
//
// Pure: the page passes in the computed results and the snapshot it already has.

import type { Unit } from './types';
import { PLACEMENT_LABEL, PROGRAM_LEVEL_LABEL } from './constants';
import {
  isOfficeHolder, PAJSK_EXTRA_LABEL, type PajskComponent, type PajskExtra, type PajskResult, type PajskRubric,
} from './pajsk';

export const SPPB_TABS: ReadonlyArray<{ component: PajskComponent; label: string }> = [
  { component: 'KP', label: 'Kelab dan Persatuan' },
  { component: 'PBB', label: 'Badan Beruniform' },
  { component: 'SP', label: 'Sukan dan Permainan' },
];
export const SPPB_EXTRA_TAB = 'Ekstra Kurikulum';

export const SPPB_HEADER = [
  'Kelas', 'Nama murid', 'No. KP / MyKid', 'Tab SPPB', 'Unit / elemen',
  'Jawatan', 'Markah jawatan',
  'Pelibatan: peringkat', 'Pelibatan: jenis', 'Markah pelibatan',
  'Komitmen', 'Khidmat sumbangan',
  'Kehadiran (kali)', 'Markah kehadiran',
  'Pencapaian', 'Markah pencapaian',
  'Jumlah', 'Bukti', 'Semakan',
] as const;

export type SppbCell = string | number;

export interface SppbStudent { id: string; name: string; className: string; icNo?: string }

export interface SppbInput {
  rubric: PajskRubric;
  results: ReadonlyMap<string, PajskResult>;
  students: readonly SppbStudent[];
  units: readonly Unit[];
  extras?: readonly PajskExtra[];
  /** Only students in this class. */
  className?: string;
  /** Only rows scored from this unit (an advisor keying in their own unit); no ekstra rows. */
  unitId?: string;
}

const ROMAN = ['', 'I', 'II', 'III'] as const;

/** 120305111234 → 120305-11-1234: the usual written form, which spreadsheets keep as text. */
export function formatIc(ic: string | undefined): string {
  const d = (ic ?? '').replace(/\D/g, '');
  return d.length === 12 ? `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}` : (ic ?? '').trim();
}

/** Rows in SPPB order: class, name, then the tabs as SPPB shows them. */
export function buildSppbRows(input: SppbInput): SppbCell[][] {
  const { rubric: r, results, units, unitId, className } = input;
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const extraOf = new Map((input.extras ?? []).map((e) => [e.studentId, e]));
  const students = input.students
    .filter((s) => results.has(s.id) && (!className || s.className === className))
    .sort((a, b) => a.className.localeCompare(b.className, 'ms', { numeric: true }) || a.name.localeCompare(b.name, 'ms'));

  const rows: SppbCell[][] = [];
  for (const s of students) {
    const res = results.get(s.id)!;
    const who: SppbCell[] = [s.className, s.name, formatIc(s.icNo)];
    let any = false;

    for (const { component: c, label } of SPPB_TABS) {
      const x = res.components[c];
      if (!x || (unitId && x.evidence.unitId !== unitId)) continue;
      any = true;
      const ev = x.evidence;
      const position = !ev.unitId ? ''
        : isOfficeHolder(r, c, ev.position) ? ev.position.trim().toUpperCase()
        : ev.aktif ? 'Ahli aktif' : 'Ahli berdaftar';
      const evidence = [
        ev.involvement && `Pelibatan: ${ev.involvement.programName}`,
        ev.achievement && `Pencapaian: ${ev.achievement.programName}`,
      ].filter(Boolean).join(' · ');
      const prefix = `${c}: `;
      const gaps = res.gaps.filter((g) => g.startsWith(prefix)).map((g) => g.slice(prefix.length));
      rows.push([
        ...who, label, ev.unitId ? unitName.get(ev.unitId) ?? '' : '',
        position, x.marks.jawatan,
        ev.involvement ? PROGRAM_LEVEL_LABEL[ev.involvement.level] : '',
        ev.involvement ? ROMAN[ev.involvement.type] : '',
        x.marks.peringkat,
        ev.assessed.komitmen ? x.marks.komitmen : '',
        ev.assessed.sumbangan ? x.marks.sumbangan : '',
        ev.present, x.marks.kehadiran,
        ev.achievement ? `${PLACEMENT_LABEL[ev.achievement.placement]} · ${PROGRAM_LEVEL_LABEL[ev.achievement.level]}` : '',
        x.marks.pencapaian,
        x.total, evidence,
        gaps.length ? `Semak: ${gaps.join('; ')}` : 'Sedia',
      ]);
    }

    if (unitId) continue;
    const ex = extraOf.get(s.id);
    if (ex && res.extra > 0) {
      any = true;
      rows.push([
        ...who, SPPB_EXTRA_TAB, PAJSK_EXTRA_LABEL[ex.element],
        '', '', '', '', '', '', '', '', '', '', '',
        res.extra, ex.note, 'Sedia',
      ]);
    }
    if (!any) {
      rows.push([...who, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Tidak laksana (TL): tiada penglibatan PAJSK']);
    }
  }
  return rows;
}
