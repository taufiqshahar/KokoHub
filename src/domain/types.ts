// Domain model — framework- and storage-agnostic. Adapters map to/from these.

export type Component = 'PBB' | 'KP' | 'SP' | 'RS';
export type SchoolLevel = 'rendah' | 'menengah';
export type Role = 'admin' | 'pk' | 'teacher';
export type StudentStatus = 'aktif' | 'pindah' | 'tamat';
export type ReportStatus = 'draf' | 'dihantar' | 'disahkan';
export type ProgramType = 'kejohanan' | 'pertandingan' | 'program' | 'lain';
export type ProgramLevel = 'sekolah' | 'zon' | 'daerah' | 'bahagian' | 'negeri' | 'kebangsaan' | 'antarabangsa';
export type Placement = 'johan' | 'naib_johan' | 'ketiga' | 'keempat' | 'kelima' | 'penyertaan';
export type TeamKind = 'individu' | 'berkumpulan';
export type Gender = 'L' | 'P';

export interface School {
  id: string;
  name: string;
  code?: string;
  level: SchoolLevel;
  address?: string;
  state?: string;
  currentYear: number;
  systemName: string;
  logoPath?: string;
  lowAttendanceThreshold: number;
  /** Printed on certificates and sign-off blocks. */
  principalName?: string;
  cocoHeadName?: string;
  /** Monthly PAJSK digest e-mail to admin + PK (on unless switched off). */
  pajskDigest: boolean;
  /** Pro: each guru penasihat gets their own units' list (on unless switched off). */
  pajskDigestAdvisors: boolean;
  plan: 'trial' | 'basic' | 'pro' | 'ppd';
  planExpiresAt?: string;
}

export interface MySchool {
  school: School;
  role: Role;
  teacherId?: string;
}

export interface Teacher {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  title?: string;
  userId?: string;
  active: boolean;
}

export interface Unit {
  id: string;
  component: Component;
  name: string;
  maxMembers: number;
  registrationOpen: boolean;
  active: boolean;
}

export interface UnitAdvisor {
  unitId: string;
  teacherId: string;
  year: number;
}

export interface Student {
  id: string;
  name: string;
  gender?: Gender;
  grade: number;
  className: string;
  status: StudentStatus;
  /** Only populated for staff (admin/pk). Never shown to teachers. */
  icNo?: string;
  photoPath?: string;
}

export interface Membership {
  id: string;
  year: number;
  studentId: string;
  unitId: string;
  component: Component;
  position: string;
  positionRank: number;
}

export interface AttendanceMark {
  studentId: string;
  present: boolean;
}

export interface MeetingInput {
  id?: string;
  year: number;
  unitId: string;
  meetingNo: number;
  date: string; // yyyy-mm-dd
  startTime?: string; // HH:mm
  endTime?: string;
  venue?: string;
  civicElement?: string;
  kbatElement?: string;
  pikebm?: string;
  objective: string;
  activities: string[];
  reflection: string;
  preparedByName: string;
  preparedByTitle: string;
  verifiedByName?: string;
  verifiedByTitle?: string;
  photos: string[];
  status: ReportStatus;
  teacherIds: string[];
  attendance: AttendanceMark[];
}

export interface Meeting extends MeetingInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

/** Lightweight read model for lists and dashboards. */
export interface MeetingSummary {
  id: string;
  year: number;
  unitId: string;
  meetingNo: number;
  date: string;
  status: ReportStatus;
  objective: string;
  preparedByName: string;
  photos: string[];
  present: number;
  total: number;
}

export interface StudentAttendanceSummary {
  studentId: string;
  component: Component;
  present: number;
  total: number;
}

export interface AchievementInput {
  placement: Placement;
  kind: TeamKind;
  category?: string;
  event?: string;
  studentIds: string[];
}

export interface ProgramInput {
  id?: string;
  year: number;
  type: ProgramType;
  name: string;
  level: ProgramLevel;
  pajskTier?: number;
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  venue: string;
  organizer?: string;
  component?: Component;
  unitId?: string;
  summary?: string;
  preparedByName: string;
  preparedByTitle?: string;
  photos: string[];
  participantIds: string[];
  /** PAJSK jenis penglibatan per participant (1 peserta, 2 AJK/teknikal/persembahan, 3 penyokong); absent = 1. */
  involvement?: Record<string, 1 | 2 | 3>;
  teacherIds: string[];
  achievements: AchievementInput[];
}

export interface Program extends ProgramInput {
  id: string;
  createdAt: string;
}

export interface ImportRow {
  name: string;
  icNo?: string;
  gender?: Gender;
  grade: number;
  className: string;
  units: Partial<Record<Component, string>>;
}

export interface ImportResult {
  inserted: number;
  updated: number;
  memberships: number;
  unitsCreated: number;
}
