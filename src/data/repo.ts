// Repository port. UI depends only on this interface; adapters implement it:
//  - PostgrestRepo: production, multi-tenant, RLS-enforced (any PostgREST: Supabase today)
//  - DemoRepo: in-browser sandbox for trials / sales demos (no sign-up)

import type {
  Component, ImportResult, ImportRow, Meeting, MeetingInput, MeetingSummary, Membership, MySchool,
  Program, ProgramInput, Role, School, SchoolLevel, Student, StudentAttendanceSummary, Teacher, Unit,
  UnitAdvisor,
} from '../domain/types';
import type { UnitReview, UnitReviewInput } from '../domain/annual';
import type { Certificate, PublicCertificate } from '../domain/certificates';
import type { PajskAssessment, PajskExtra, PajskExtraElement, PajskRubric, PajskRubricRow } from '../domain/pajsk';
import type { PajskSnapshotRow } from '../domain/pajskProgress';
import type { BillingPlan, BillToInput, Invoice, PaymentMethod, PlatformNotification, PlatformSettings } from '../domain/billing';

export interface AuthUser {
  id: string;
  email: string;
}

export interface CreateSchoolInput {
  name: string;
  level: SchoolLevel;
  year: number;
  adminName: string;
  code?: string;
  address?: string;
  state?: string;
}

export interface Member {
  userId: string;
  role: Role;
  teacherId?: string;
}

export interface AttendanceDetail {
  meetingId: string;
  unitId: string;
  component: Component;
  meetingNo: number;
  date: string;
  objective: string;
  present: boolean;
}

export type TeacherInput = Omit<Teacher, 'id' | 'userId'> & { id?: string };
export type UnitInput = Omit<Unit, 'id'> & { id?: string };
export type StudentInput = Omit<Student, 'id'> & { id?: string };
export type ImageKind = 'meetings' | 'programs' | 'students' | 'logo';
export type DemoPersona = 'admin' | 'teacher';
export type PlatformInvoice = Invoice & { schoolName: string };
export type PajskAssessmentInput = Omit<PajskAssessment, 'year'>;
/** element null = remove the student's ekstra kurikulum entry. */
export type PajskExtraInput = { studentId: string; element: PajskExtraElement | null; marks: number; note: string };

export interface Repo {
  readonly mode: 'demo' | 'live';

  // --- auth
  currentUser(): Promise<AuthUser | null>;
  onAuthChange(cb: (user: AuthUser | null) => void): () => void;
  signInWithEmail(email: string): Promise<void>;
  signInWithGoogle(): Promise<void>;
  signInDemo?(persona: DemoPersona): Promise<void>;
  resetDemo?(): Promise<void>;
  signOut(): Promise<void>;

  // --- tenancy
  mySchools(): Promise<MySchool[]>;
  createSchool(input: CreateSchoolInput): Promise<string>;
  updateSchool(id: string, patch: Partial<Omit<School, 'id' | 'plan' | 'planExpiresAt'>>): Promise<void>;
  listMembers(schoolId: string): Promise<Member[]>;
  setMemberRole(schoolId: string, userId: string, role: Role): Promise<void>;

  // --- reference data
  listTeachers(schoolId: string): Promise<Teacher[]>;
  saveTeacher(schoolId: string, t: TeacherInput): Promise<string>;
  listUnits(schoolId: string): Promise<Unit[]>;
  saveUnit(schoolId: string, u: UnitInput): Promise<string>;
  listAdvisors(schoolId: string, year: number): Promise<UnitAdvisor[]>;
  setUnitAdvisors(schoolId: string, unitId: string, year: number, teacherIds: string[]): Promise<void>;

  // --- students
  listStudents(schoolId: string, opts: { withIdentity: boolean }): Promise<Student[]>;
  saveStudent(schoolId: string, s: StudentInput): Promise<string>;
  listMemberships(schoolId: string, year: number): Promise<Membership[]>;
  setMembership(schoolId: string, year: number, studentId: string, component: Component, unitId: string | null): Promise<void>;
  setPosition(membershipId: string, position: string, rank: number): Promise<void>;
  importStudents(schoolId: string, year: number, rows: ImportRow[]): Promise<ImportResult>;

  // --- meetings
  listMeetingSummaries(schoolId: string, year: number): Promise<MeetingSummary[]>;
  listStudentAttendance(schoolId: string, year: number): Promise<StudentAttendanceSummary[]>;
  studentAttendanceDetail(studentId: string, year: number): Promise<AttendanceDetail[]>;
  getMeeting(id: string): Promise<Meeting>;
  saveMeeting(schoolId: string, m: MeetingInput): Promise<string>;
  deleteMeeting(id: string): Promise<void>;

  // --- programmes (OPR)
  listPrograms(schoolId: string, year: number): Promise<Program[]>;
  saveProgram(schoolId: string, p: ProgramInput): Promise<string>;
  deleteProgram(id: string): Promise<void>;

  // --- year-end (Laporan Tahunan Unit)
  listUnitReviews(schoolId: string, year: number): Promise<UnitReview[]>;
  /** Upsert; advisors draft/submit, only staff verify (enforced server-side). */
  saveUnitReview(schoolId: string, r: UnitReviewInput): Promise<string>;

  // --- certificates (sijil)
  listCertificates(schoolId: string, programId: string): Promise<Certificate[]>;
  /** Idempotent; returns how many new certificates were issued. */
  issueCertificates(programId: string): Promise<number>;
  revokeCertificate(id: string, reason: string): Promise<void>;
  /** Public — works without signing in (QR scan). Null when unknown. */
  verifyCertificate(token: string): Promise<PublicCertificate | null>;

  // --- PAJSK (scores are computed client-side from records + these two inputs)
  listPajskRubrics(schoolId: string): Promise<PajskRubricRow[]>;
  /** Staff only. Saving without confirm clears any earlier confirmation. */
  savePajskRubric(schoolId: string, year: number, rubric: PajskRubric, confirm: boolean): Promise<void>;
  listPajskAssessments(schoolId: string, year: number): Promise<PajskAssessment[]>;
  /** All-or-nothing batch; advisors may only assess members of units they advise. */
  savePajskAssessments(schoolId: string, year: number, rows: PajskAssessmentInput[]): Promise<number>;
  listPajskExtras(schoolId: string, year: number): Promise<PajskExtra[]>;
  /** Staff only, all-or-nothing. A row with element null removes the student's entry. */
  savePajskExtras(schoolId: string, year: number, rows: PajskExtraInput[]): Promise<number>;
  /** Staff only: the monthly snapshots stored by the digest e-mail (Laporan Kemajuan). */
  listPajskSnapshots(schoolId: string, year: number): Promise<PajskSnapshotRow[]>;

  // --- media
  uploadImage(schoolId: string, kind: ImageKind, blob: Blob): Promise<string>;
  imageUrl(path: string): Promise<string>;

  // --- lifecycle
  promoteYear(schoolId: string, newYear: number): Promise<{ promoted: number; graduated: number }>;

  // --- billing (school admin; prices and activation are server-side)
  listPlans(): Promise<BillingPlan[]>;
  listInvoices(schoolId: string): Promise<Invoice[]>;
  getInvoice(id: string): Promise<Invoice>;
  createInvoice(schoolId: string, planCode: string, method: PaymentMethod, billTo: BillToInput): Promise<Invoice>;
  setInvoiceReference(id: string, reference: string): Promise<void>;
  voidInvoice(id: string): Promise<void>;
  /** Returns the payment page URL to redirect the browser to. */
  startCheckout(invoiceId: string): Promise<string>;
  platformSettings(): Promise<PlatformSettings>;

  // --- platform operator (SaaS owner)
  isPlatformAdmin(): Promise<boolean>;
  platformInvoices(): Promise<PlatformInvoice[]>;
  platformMarkPaid(invoiceId: string, reference: string, paidAt?: string): Promise<void>;
  /** Recent billing e-mails (reminders, receipts) and their delivery status. */
  platformNotifications(): Promise<PlatformNotification[]>;
}

/** Error with a user-facing Malay message. */
export class AppError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = 'AppError';
  }
}

/** Maps PostgREST / Postgres error codes to messages a teacher understands. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const e = err as { code?: string; message?: string; details?: string } | null;
  const code = e?.code;
  const msg = e?.message ?? String(err);
  if (code === '23505') {
    if (msg.includes('meeting_no')) return new AppError('Nombor perjumpaan ini sudah digunakan bagi unit ini.', code);
    if (msg.includes('ic_no')) return new AppError('No. KP ini sudah didaftarkan untuk murid lain.', code);
    return new AppError('Rekod yang sama sudah wujud.', code);
  }
  if (code === '42501') return new AppError(msg.includes('row-level security') ? 'Anda tiada kebenaran untuk tindakan ini.' : msg, code);
  if (code === '23503') return new AppError('Data rujukan tidak sah atau telah dipadam.', code);
  if (code === 'KH402') return new AppError(msg, 'subscription');
  // Raw constraint errors from Postgres are English and name internal columns; our own
  // RAISE ... USING errcode = 'check_violation' messages are already Malay and pass through.
  if (code === '23514' && /violates check constraint/.test(msg)) {
    return new AppError('Sesetengah maklumat tidak sah, terlalu pendek atau terlalu panjang. Semak borang dan cuba lagi.', code);
  }
  if (code === '23502') return new AppError('Sila lengkapkan semua maklumat wajib.', code);
  if (code === '22001') return new AppError('Teks yang dimasukkan terlalu panjang.', code);
  if (code === '23514' || code === '22023' || code === 'P0001' || code === 'P0002') return new AppError(msg, code);
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return new AppError('Tiada sambungan internet. Cuba lagi.', 'network');
  return new AppError(msg || 'Ralat tidak dijangka.', code);
}
