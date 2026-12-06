// Year-end documents: Laporan Tahunan Unit and Kad Keahlian.
// Pure functions over the school snapshot — the print views only lay them out.

import { COMPONENTS, PLACEMENT_LABEL, PROGRAM_LEVELS } from './constants';
import { ratio, type Ratio } from './stats';
import type {
  Component, Gender, MeetingSummary, Membership, Placement, Program, ProgramLevel, ReportStatus, Student,
  StudentAttendanceSummary, Unit,
} from './types';

// ---- advisor's written review -------------------------------------------------
export const REVIEW_MAX = 1200;
export const REVIEW_MIN_TO_SUBMIT = 10;

export interface UnitReviewInput {
  unitId: string;
  year: number;
  strengths: string;
  challenges: string;
  plans: string;
  status: ReportStatus;
}

export interface UnitReview extends UnitReviewInput {
  id: string;
  verifiedAt?: string;
  updatedAt: string;
}

/** Mirrors save_unit_review's checks so the form can explain before the server refuses. */
export function validateReview(r: Pick<UnitReviewInput, 'strengths' | 'challenges' | 'plans' | 'status'>): string | null {
  const parts = [r.strengths, r.challenges, r.plans];
  if (parts.some((p) => p.length > REVIEW_MAX)) return `Setiap ulasan maksimum ${REVIEW_MAX} aksara.`;
  if (r.status !== 'draf' && parts.every((p) => p.trim().length < REVIEW_MIN_TO_SUBMIT)) {
    return `Isi sekurang-kurangnya satu ulasan (min. ${REVIEW_MIN_TO_SUBMIT} aksara) sebelum menghantar.`;
  }
  return null;
}

// ---- annual report --------------------------------------------------------------
export interface ReportMember {
  student: Student;
  membership: Membership;
  attendance: Ratio;
}

export interface GradeRow {
  grade: number;
  L: number;
  P: number;
  total: number;
}

export interface ProgramLine {
  program: Program;
  /** e.g. ["JOHAN (Bawah 15 Lelaki)", "NAIB JOHAN"]; empty when the unit only took part. */
  results: string[];
}

export interface AnnualReport {
  unit: Unit;
  year: number;
  members: ReportMember[];
  officers: ReportMember[];
  byGrade: GradeRow[];
  gender: Record<Gender | 'unknown', number>;
  meetings: MeetingSummary[];
  draftMeetings: number;
  attendance: Ratio;
  /** Members by attendance: ≥ 80%, threshold–80%, below threshold, no session recorded. */
  bands: { high: number; mid: number; low: number; none: number };
  lowMembers: ReportMember[];
  programs: ProgramLine[];
  achievementCount: number;
  /** Highest level at which the unit won a placement (not mere participation). */
  bestLevel?: ProgramLevel;
  firstDate?: string;
  lastDate?: string;
}

export interface ReportSource {
  students: readonly Student[];
  memberships: readonly Membership[];
  meetings: readonly MeetingSummary[];
  attendance: readonly StudentAttendanceSummary[];
  programs: readonly Program[];
}

const HIGH_BAND = 80;

export function buildAnnualReport(unit: Unit, year: number, src: ReportSource, lowThreshold: number): AnnualReport {
  const studentById = new Map(src.students.map((s) => [s.id, s]));
  // A student has one unit per component per year, so the component summary is this unit's attendance.
  const att = new Map(
    src.attendance.filter((a) => a.component === unit.component).map((a) => [a.studentId, ratio(a.present, a.total)]),
  );
  const members = src.memberships
    .filter((m) => m.unitId === unit.id && m.year === year)
    .flatMap((membership) => {
      const student = studentById.get(membership.studentId);
      return student ? [{ student, membership, attendance: att.get(student.id) ?? ratio(0, 0) }] : [];
    })
    .sort((a, b) => a.membership.positionRank - b.membership.positionRank || a.student.name.localeCompare(b.student.name));

  const grades = new Map<number, GradeRow>();
  const gender = { L: 0, P: 0, unknown: 0 };
  for (const { student } of members) {
    const g = grades.get(student.grade) ?? { grade: student.grade, L: 0, P: 0, total: 0 };
    if (student.gender) g[student.gender] += 1;
    g.total += 1;
    grades.set(student.grade, g);
    gender[student.gender ?? 'unknown'] += 1;
  }

  const meetings = src.meetings
    .filter((m) => m.unitId === unit.id && m.year === year)
    .sort((a, b) => a.meetingNo - b.meetingNo || a.date.localeCompare(b.date));
  const dates = meetings.map((m) => m.date).sort();

  const bands = { high: 0, mid: 0, low: 0, none: 0 };
  for (const m of members) {
    const pct = m.attendance.pct;
    if (pct === null) bands.none += 1;
    else if (pct >= HIGH_BAND) bands.high += 1;
    else if (pct >= lowThreshold) bands.mid += 1;
    else bands.low += 1;
  }

  const programs = src.programs
    .filter((p) => p.unitId === unit.id && p.year === year)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((program) => ({
      program,
      results: program.achievements
        .filter((a) => a.placement !== 'penyertaan')
        .sort((a, b) => placementOrder(a.placement) - placementOrder(b.placement))
        .map((a) => `${PLACEMENT_LABEL[a.placement].toUpperCase()}${a.event || a.category ? ` (${[a.category, a.event].filter(Boolean).join(' · ')})` : ''}`),
    }));
  const won = programs.filter((p) => p.results.length > 0).map((p) => p.program.level);

  return {
    unit,
    year,
    members,
    officers: members.filter((m) => m.membership.positionRank < 99),
    byGrade: [...grades.values()].sort((a, b) => a.grade - b.grade),
    gender,
    meetings,
    draftMeetings: meetings.filter((m) => m.status === 'draf').length,
    attendance: ratio(meetings.reduce((s, m) => s + m.present, 0), meetings.reduce((s, m) => s + m.total, 0)),
    bands,
    lowMembers: members
      .filter((m) => m.attendance.pct !== null && m.attendance.pct < lowThreshold)
      .sort((a, b) => (a.attendance.pct ?? 0) - (b.attendance.pct ?? 0)),
    programs,
    achievementCount: programs.reduce((s, p) => s + p.results.length, 0),
    bestLevel: won.length ? PROGRAM_LEVELS[Math.max(...won.map((l) => PROGRAM_LEVELS.indexOf(l)))] : undefined,
    firstDate: dates[0],
    lastDate: dates[dates.length - 1],
  };
}

function placementOrder(p: Placement): number {
  return ['johan', 'naib_johan', 'ketiga', 'keempat', 'kelima', 'penyertaan'].indexOf(p);
}

// ---- readiness checklist ----------------------------------------------------------
export type CheckLevel = 'ok' | 'warn' | 'todo';

export interface ReadinessItem {
  key: 'meetings' | 'advisors' | 'officers' | 'review' | 'verified';
  label: string;
  level: CheckLevel;
  note: string;
}

export interface Readiness {
  items: ReadinessItem[];
  done: number;
  total: number;
  /** Ready to print and file: every item ok. */
  complete: boolean;
}

/** What is still missing before the unit's annual report can be signed off. */
export function annualReadiness(report: AnnualReport, advisorCount: number, review?: Pick<UnitReview, 'status'>): Readiness {
  const r = report;
  const items: ReadinessItem[] = [
    r.meetings.length === 0
      ? { key: 'meetings', label: 'Laporan perjumpaan', level: 'todo', note: 'Belum ada laporan perjumpaan tahun ini.' }
      : r.draftMeetings > 0
        ? { key: 'meetings', label: 'Laporan perjumpaan', level: 'warn', note: `${r.draftMeetings} daripada ${r.meetings.length} laporan masih draf.` }
        : { key: 'meetings', label: 'Laporan perjumpaan', level: 'ok', note: `${r.meetings.length} laporan dihantar.` },
    advisorCount > 0
      ? { key: 'advisors', label: 'Guru penasihat', level: 'ok', note: `${advisorCount} guru ditetapkan.` }
      : { key: 'advisors', label: 'Guru penasihat', level: 'todo', note: 'Belum ditetapkan oleh Setiausaha.' },
    r.officers.length > 0
      ? { key: 'officers', label: 'Ahli jawatankuasa', level: 'ok', note: `${r.officers.length} jawatan ditetapkan.` }
      : { key: 'officers', label: 'Ahli jawatankuasa', level: r.members.length ? 'todo' : 'warn', note: r.members.length ? 'Tetapkan jawatan dalam tab Ahli.' : 'Unit tiada ahli.' },
    !review
      ? { key: 'review', label: 'Ulasan guru penasihat', level: 'todo', note: 'Belum diisi.' }
      : review.status === 'draf'
        ? { key: 'review', label: 'Ulasan guru penasihat', level: 'warn', note: 'Disimpan sebagai draf — belum dihantar.' }
        : { key: 'review', label: 'Ulasan guru penasihat', level: 'ok', note: 'Dihantar.' },
    review?.status === 'disahkan'
      ? { key: 'verified', label: 'Pengesahan PK', level: 'ok', note: 'Disahkan.' }
      : { key: 'verified', label: 'Pengesahan PK', level: 'todo', note: review?.status === 'dihantar' ? 'Menunggu pengesahan PK.' : 'Selepas ulasan dihantar.' },
  ];
  const done = items.filter((i) => i.level === 'ok').length;
  return { items, done, total: items.length, complete: done === items.length };
}

// ---- membership cards ---------------------------------------------------------------
export interface CardLine {
  component: Component;
  unitName?: string;
  position?: string;
}

export interface MembershipCard {
  student: Student;
  lines: CardLine[];
}

export type CardFilter = { kelas: string } | { unit: string } | { murid: string };

export const CARDS_PER_PAGE = 10;

/** One card per active student (all four components), sorted by class then name. */
export function membershipCards(
  filter: CardFilter,
  students: readonly Student[],
  memberships: readonly Membership[],
  units: readonly Unit[],
  year: number,
): MembershipCard[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const yearMs = memberships.filter((m) => m.year === year);
  const byStudent = new Map<string, Membership[]>();
  for (const m of yearMs) byStudent.set(m.studentId, [...(byStudent.get(m.studentId) ?? []), m]);

  let pick: (s: Student) => boolean;
  if ('kelas' in filter) pick = (s) => s.className === filter.kelas;
  else if ('unit' in filter) {
    const ids = new Set(yearMs.filter((m) => m.unitId === filter.unit).map((m) => m.studentId));
    pick = (s) => ids.has(s.id);
  } else pick = (s) => s.id === filter.murid;

  return students
    .filter((s) => s.status === 'aktif' && pick(s))
    .sort((a, b) => a.className.localeCompare(b.className, 'ms', { numeric: true }) || a.name.localeCompare(b.name))
    .map((student) => {
      const ms = byStudent.get(student.id) ?? [];
      return {
        student,
        lines: COMPONENTS.map((component) => {
          const m = ms.find((x) => x.component === component);
          return m ? { component, unitName: unitName.get(m.unitId), position: m.position } : { component };
        }),
      };
    });
}

export function paginate<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function parseCardFilter(q: URLSearchParams): CardFilter | null {
  const kelas = q.get('kelas');
  const unit = q.get('unit');
  const murid = q.get('murid');
  if (kelas) return { kelas };
  if (unit) return { unit };
  if (murid) return { murid };
  return null;
}
