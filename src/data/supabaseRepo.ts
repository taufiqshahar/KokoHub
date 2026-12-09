import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  Component, ImportRow, Meeting, MeetingInput, MeetingSummary, Membership, MySchool, Program,
  ProgramInput, Role, School, Student, StudentAttendanceSummary, Teacher, Unit, UnitAdvisor,
} from '../domain/types';
import type { BillingPlan, BillToInput, Invoice, PaymentMethod, PlatformNotification, PlatformSettings } from '../domain/billing';
import type { UnitReview, UnitReviewInput } from '../domain/annual';
import type { PajskSnapshotRow } from '../domain/pajskProgress';
import { isCertificateToken, type Certificate, type PublicCertificate } from '../domain/certificates';
import {
  isCurrentRubric, parseRubric, type PajskAssessment, type PajskComponent, type PajskExtra, type PajskRubric, type PajskRubricRow,
} from '../domain/pajsk';
import {
  AppError, type PajskAssessmentInput, type PajskExtraInput, type PlatformInvoice, toAppError, type AttendanceDetail, type AuthUser, type CreateSchoolInput, type ImageKind, type Member,
  type Repo, type StudentInput, type TeacherInput, type UnitInput,
} from './repo';
import { createMediaClient, type MediaClient } from './mediaClient';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const BUCKET = 'school-media';
const und = <T,>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);
const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : undefined);

async function run<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw toAppError(error);
  return data;
}

// ---- row mappers ---------------------------------------------------------
const toSchool = (r: Row): School => ({
  id: r.id, name: r.name, code: und(r.code), level: r.level, address: und(r.address), state: und(r.state),
  currentYear: r.current_year, systemName: r.system_name, logoPath: und(r.logo_path),
  lowAttendanceThreshold: r.low_attendance_threshold, plan: r.plan, planExpiresAt: und(r.plan_expires_at),
  principalName: und(r.principal_name), cocoHeadName: und(r.coco_head_name),
  pajskDigest: r.pajsk_digest !== false, pajskDigestAdvisors: r.pajsk_digest_advisors !== false,
});
// Shared by the staff list (table row) and public verification (RPC JSON): same column names.
const toPublicCertificate = (r: Row) => ({
  kind: r.kind, serial: r.serial, schoolName: r.school_name, studentName: r.student_name, className: r.class_name,
  programName: r.program_name, programLevel: r.program_level, placement: und(r.placement), category: und(r.category),
  event: und(r.event), startDate: r.start_date, endDate: und(r.end_date), venue: r.venue, issuedAt: r.issued_at,
});
const toTeacher = (r: Row): Teacher => ({
  id: r.id, name: r.name, email: und(r.email), phone: und(r.phone), title: und(r.title),
  userId: und(r.user_id), active: r.active,
});
const toUnit = (r: Row): Unit => ({
  id: r.id, component: r.component, name: r.name, maxMembers: r.max_members,
  registrationOpen: r.registration_open, active: r.active,
});
const toStudent = (r: Row): Student => ({
  id: r.id, name: r.name, gender: und(r.gender), grade: r.grade, className: r.class_name, status: r.status,
  photoPath: und(r.photo_path), icNo: und(r.student_identities?.ic_no),
});
const toMembership = (r: Row): Membership => ({
  id: r.id, year: r.year, studentId: r.student_id, unitId: r.unit_id, component: r.component,
  position: r.position, positionRank: r.position_rank,
});
const toSummary = (r: Row): MeetingSummary => ({
  id: r.id, year: r.year, unitId: r.unit_id, meetingNo: r.meeting_no, date: r.date, status: r.status,
  objective: r.objective, preparedByName: r.prepared_by_name, photos: r.photos ?? [],
  present: Number(r.present), total: Number(r.total),
});

const toPlan = (r: Row): BillingPlan => ({
  code: r.code, tier: r.tier, name: r.name, description: und(r.description), periodMonths: r.period_months,
  priceCents: r.price_cents, taxRate: Number(r.tax_rate),
});
const toInvoice = (r: Row): Invoice => ({
  id: r.id, number: r.number, schoolId: r.school_id, planCode: r.plan_code, tier: r.tier,
  periodMonths: r.period_months, description: r.description, subtotalCents: r.subtotal_cents,
  taxCents: r.tax_cents, totalCents: r.total_cents, currency: r.currency, method: r.method, status: r.status,
  billToName: r.bill_to_name, billToAddress: und(r.bill_to_address), billToEmail: r.bill_to_email,
  buyerReference: und(r.buyer_reference), issuedAt: r.issued_at, dueAt: r.due_at, paidAt: und(r.paid_at),
  paymentReference: und(r.payment_reference), coverageStart: und(r.coverage_start),
  coverageEnd: und(r.coverage_end), providerUrl: und(r.provider_url),
});
const INVOICE_COLS = 'id, number, school_id, plan_code, tier, period_months, description, subtotal_cents, tax_cents, '
  + 'total_cents, currency, method, status, bill_to_name, bill_to_address, bill_to_email, buyer_reference, issued_at, '
  + 'due_at, paid_at, payment_reference, coverage_start, coverage_end, provider_url';

const meetingPayload = (m: MeetingInput) => ({
  id: m.id ?? null, unit_id: m.unitId, year: m.year, meeting_no: m.meetingNo, date: m.date,
  start_time: m.startTime ?? '', end_time: m.endTime ?? '', venue: m.venue ?? '',
  civic_element: m.civicElement ?? '', kbat_element: m.kbatElement ?? '', pikebm: m.pikebm ?? '',
  objective: m.objective, activities: m.activities, reflection: m.reflection,
  prepared_by_name: m.preparedByName, prepared_by_title: m.preparedByTitle,
  verified_by_name: m.verifiedByName ?? '', verified_by_title: m.verifiedByTitle ?? '',
  photos: m.photos, status: m.status, teacher_ids: m.teacherIds,
  attendance: m.attendance.map((a) => ({ student_id: a.studentId, present: a.present })),
});

/** Only non-default jenis penglibatan is kept, so most programmes carry an empty map. */
function involvementMap(rows: Row[]): Record<string, 1 | 2 | 3> | undefined {
  const out: Record<string, 1 | 2 | 3> = {};
  for (const x of rows) if (x.involvement === 2 || x.involvement === 3) out[x.student_id] = x.involvement;
  return Object.keys(out).length ? out : undefined;
}

const programPayload = (schoolId: string, p: ProgramInput) => ({
  id: p.id ?? null, school_id: schoolId, year: p.year, type: p.type, name: p.name, level: p.level,
  pajsk_tier: p.pajskTier ?? '', start_date: p.startDate, end_date: p.endDate ?? '',
  start_time: p.startTime ?? '', end_time: p.endTime ?? '', venue: p.venue, organizer: p.organizer ?? '',
  component: p.component ?? '', unit_id: p.unitId ?? '', summary: p.summary ?? '',
  prepared_by_name: p.preparedByName, prepared_by_title: p.preparedByTitle ?? '', photos: p.photos,
  participant_ids: p.participantIds, involvement: p.involvement ?? {}, teacher_ids: p.teacherIds,
  achievements: p.achievements.map((a) => ({
    placement: a.placement, kind: a.kind, category: a.category ?? '', event: a.event ?? '', student_ids: a.studentIds,
  })),
});

export class SupabaseRepo implements Repo {
  readonly mode = 'supabase' as const;
  private readonly db: SupabaseClient;
  private readonly urlCache = new Map<string, { url: string; exp: number }>();

  private readonly media?: MediaClient;

  /** With mediaUrl, photos go through the kokohub-media Worker (R2); otherwise Supabase Storage. */
  constructor(url: string, anonKey: string, mediaUrl?: string) {
    this.db = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
    if (mediaUrl) {
      this.media = createMediaClient(mediaUrl, async () => (await this.db.auth.getSession()).data.session?.access_token ?? null);
    }
  }

  // ---- auth --------------------------------------------------------------
  async currentUser(): Promise<AuthUser | null> {
    const { data } = await this.db.auth.getSession();
    const u = data.session?.user;
    return u ? { id: u.id, email: u.email ?? '' } : null;
  }

  onAuthChange(cb: (user: AuthUser | null) => void): () => void {
    const { data } = this.db.auth.onAuthStateChange((_e, session) => {
      const u = session?.user;
      cb(u ? { id: u.id, email: u.email ?? '' } : null);
    });
    return () => data.subscription.unsubscribe();
  }

  async signInWithEmail(email: string): Promise<void> {
    const { error } = await this.db.auth.signInWithOtp({
      email, options: { emailRedirectTo: window.location.origin + window.location.pathname },
    });
    if (error) throw toAppError(error);
  }

  async signInWithGoogle(): Promise<void> {
    const { error } = await this.db.auth.signInWithOAuth({
      provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (error) throw toAppError(error);
  }

  async signOut(): Promise<void> {
    await this.db.auth.signOut();
  }

  // ---- tenancy -----------------------------------------------------------
  async mySchools(): Promise<MySchool[]> {
    await run(this.db.rpc('accept_invites')); // link pending invitations first
    const user = await this.currentUser();
    if (!user) return [];
    const rows = await run(
      this.db.from('school_members').select('role, teacher_id, schools(*)').eq('user_id', user.id),
    );
    return (rows as Row[]).map((r) => ({ school: toSchool(r.schools), role: r.role, teacherId: und(r.teacher_id) }));
  }

  async createSchool(i: CreateSchoolInput): Promise<string> {
    return run(this.db.rpc('create_school', {
      p_name: i.name, p_level: i.level, p_year: i.year, p_admin_name: i.adminName,
      p_code: i.code ?? null, p_address: i.address ?? null, p_state: i.state ?? null,
    })) as Promise<string>;
  }

  async updateSchool(id: string, p: Partial<School>): Promise<void> {
    const row: Row = {};
    if (p.name !== undefined) row.name = p.name;
    if (p.code !== undefined) row.code = p.code || null;
    if (p.address !== undefined) row.address = p.address;
    if (p.state !== undefined) row.state = p.state;
    if (p.systemName !== undefined) row.system_name = p.systemName;
    if (p.logoPath !== undefined) row.logo_path = p.logoPath;
    if (p.lowAttendanceThreshold !== undefined) row.low_attendance_threshold = p.lowAttendanceThreshold;
    if (p.principalName !== undefined) row.principal_name = p.principalName.trim() || null;
    if (p.cocoHeadName !== undefined) row.coco_head_name = p.cocoHeadName.trim() || null;
    if (p.pajskDigest !== undefined) row.pajsk_digest = p.pajskDigest;
    if (p.pajskDigestAdvisors !== undefined) row.pajsk_digest_advisors = p.pajskDigestAdvisors;
    await run(this.db.from('schools').update(row).eq('id', id));
  }

  async listMembers(schoolId: string): Promise<Member[]> {
    const rows = await run(this.db.from('school_members').select('user_id, role, teacher_id').eq('school_id', schoolId));
    return (rows as Row[]).map((r) => ({ userId: r.user_id, role: r.role, teacherId: und(r.teacher_id) }));
  }

  async setMemberRole(schoolId: string, userId: string, role: Role): Promise<void> {
    await run(this.db.from('school_members').update({ role }).eq('school_id', schoolId).eq('user_id', userId));
  }

  // ---- reference data ----------------------------------------------------
  async listTeachers(schoolId: string): Promise<Teacher[]> {
    const rows = await run(this.db.from('teachers').select('*').eq('school_id', schoolId).order('name'));
    return (rows as Row[]).map(toTeacher);
  }

  async saveTeacher(schoolId: string, t: TeacherInput): Promise<string> {
    const row = {
      school_id: schoolId, name: t.name, email: t.email || null, phone: t.phone || null,
      title: t.title || null, active: t.active,
    };
    const q = t.id
      ? this.db.from('teachers').update(row).eq('id', t.id).select('id').single()
      : this.db.from('teachers').insert(row).select('id').single();
    return ((await run(q)) as Row).id;
  }

  async listUnits(schoolId: string): Promise<Unit[]> {
    const rows = await run(this.db.from('units').select('*').eq('school_id', schoolId).order('component').order('name'));
    return (rows as Row[]).map(toUnit);
  }

  async saveUnit(schoolId: string, u: UnitInput): Promise<string> {
    const row = {
      school_id: schoolId, component: u.component, name: u.name, max_members: u.maxMembers,
      registration_open: u.registrationOpen, active: u.active,
    };
    const q = u.id
      ? this.db.from('units').update(row).eq('id', u.id).select('id').single()
      : this.db.from('units').insert(row).select('id').single();
    return ((await run(q)) as Row).id;
  }

  async listAdvisors(schoolId: string, year: number): Promise<UnitAdvisor[]> {
    const rows = await run(this.db.from('unit_advisors').select('*').eq('school_id', schoolId).eq('year', year));
    return (rows as Row[]).map((r) => ({ unitId: r.unit_id, teacherId: r.teacher_id, year: r.year }));
  }

  async setUnitAdvisors(schoolId: string, unitId: string, year: number, teacherIds: string[]): Promise<void> {
    await run(this.db.from('unit_advisors').delete().eq('unit_id', unitId).eq('year', year));
    if (teacherIds.length) {
      await run(this.db.from('unit_advisors').insert(
        teacherIds.map((teacher_id) => ({ school_id: schoolId, unit_id: unitId, teacher_id, year })),
      ));
    }
  }

  // ---- students ----------------------------------------------------------
  async listStudents(schoolId: string, opts: { withIdentity: boolean }): Promise<Student[]> {
    const select = opts.withIdentity ? '*, student_identities(ic_no)' : '*';
    const out: Student[] = [];
    // PostgREST caps rows per request; page through large schools.
    for (let from = 0; ; from += 1000) {
      const rows = (await run(
        this.db.from('students').select(select).eq('school_id', schoolId).order('class_name').order('name').range(from, from + 999),
      )) as unknown as Row[];
      out.push(...rows.map(toStudent));
      if (rows.length < 1000) break;
    }
    return out;
  }

  async saveStudent(schoolId: string, s: StudentInput): Promise<string> {
    const row = {
      school_id: schoolId, name: s.name, gender: s.gender ?? null, grade: s.grade,
      class_name: s.className, status: s.status, photo_path: s.photoPath ?? null,
    };
    const q = s.id
      ? this.db.from('students').update(row).eq('id', s.id).select('id').single()
      : this.db.from('students').insert(row).select('id').single();
    const id = ((await run(q)) as Row).id as string;
    if (s.icNo !== undefined) {
      if (s.icNo) {
        await run(this.db.from('student_identities').upsert({ student_id: id, school_id: schoolId, ic_no: s.icNo }));
      } else {
        await run(this.db.from('student_identities').delete().eq('student_id', id));
      }
    }
    return id;
  }

  async listMemberships(schoolId: string, year: number): Promise<Membership[]> {
    const out: Membership[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = (await run(
        this.db.from('memberships').select('*').eq('school_id', schoolId).eq('year', year).range(from, from + 999),
      )) as Row[];
      out.push(...rows.map(toMembership));
      if (rows.length < 1000) break;
    }
    return out;
  }

  async setMembership(schoolId: string, year: number, studentId: string, component: Component, unitId: string | null): Promise<void> {
    if (!unitId) {
      await run(this.db.from('memberships').delete().eq('student_id', studentId).eq('year', year).eq('component', component));
      return;
    }
    await run(this.db.from('memberships').upsert(
      { school_id: schoolId, year, student_id: studentId, unit_id: unitId, component, position: 'Ahli', position_rank: 99 },
      { onConflict: 'student_id,year,component' },
    ));
  }

  async setPosition(membershipId: string, position: string, rank: number): Promise<void> {
    await run(this.db.from('memberships').update({ position, position_rank: rank }).eq('id', membershipId));
  }

  async importStudents(schoolId: string, year: number, rows: ImportRow[]) {
    const payload = rows.map((r) => ({
      name: r.name, ic_no: r.icNo ?? '', gender: r.gender ?? '', grade: r.grade, class_name: r.className, units: r.units,
    }));
    const res = (await run(this.db.rpc('import_students', { p_school: schoolId, p_year: year, p_rows: payload }))) as Row;
    return { inserted: res.inserted, updated: res.updated, memberships: res.memberships, unitsCreated: res.units_created };
  }

  // ---- meetings ----------------------------------------------------------
  async listMeetingSummaries(schoolId: string, year: number): Promise<MeetingSummary[]> {
    const rows = await run(
      this.db.from('meeting_summary').select('*').eq('school_id', schoolId).eq('year', year).order('date', { ascending: false }),
    );
    return (rows as Row[]).map(toSummary);
  }

  async listStudentAttendance(schoolId: string, year: number): Promise<StudentAttendanceSummary[]> {
    const out: StudentAttendanceSummary[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = (await run(
        this.db.from('student_attendance_summary').select('*').eq('school_id', schoolId).eq('year', year).range(from, from + 999),
      )) as Row[];
      out.push(...rows.map((r) => ({ studentId: r.student_id, component: r.component, present: Number(r.present), total: Number(r.total) })));
      if (rows.length < 1000) break;
    }
    return out;
  }

  async studentAttendanceDetail(studentId: string, year: number): Promise<AttendanceDetail[]> {
    const rows = await run(
      this.db.from('attendance')
        .select('present, meetings!inner(id, unit_id, meeting_no, date, objective, year, units(component))')
        .eq('student_id', studentId).eq('meetings.year', year),
    );
    return (rows as Row[])
      .map((r) => ({
        meetingId: r.meetings.id, unitId: r.meetings.unit_id, component: r.meetings.units.component,
        meetingNo: r.meetings.meeting_no, date: r.meetings.date, objective: r.meetings.objective, present: r.present,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async getMeeting(id: string): Promise<Meeting> {
    const r = (await run(
      this.db.from('meetings').select('*, attendance(student_id, present), meeting_teachers(teacher_id)').eq('id', id).single(),
    )) as Row;
    return {
      id: r.id, year: r.year, unitId: r.unit_id, meetingNo: r.meeting_no, date: r.date,
      startTime: hhmm(r.start_time), endTime: hhmm(r.end_time), venue: und(r.venue),
      civicElement: und(r.civic_element), kbatElement: und(r.kbat_element), pikebm: und(r.pikebm),
      objective: r.objective, activities: r.activities ?? [], reflection: r.reflection,
      preparedByName: r.prepared_by_name, preparedByTitle: r.prepared_by_title,
      verifiedByName: und(r.verified_by_name), verifiedByTitle: und(r.verified_by_title),
      photos: r.photos ?? [], status: r.status,
      teacherIds: (r.meeting_teachers as Row[]).map((t) => t.teacher_id),
      attendance: (r.attendance as Row[]).map((a) => ({ studentId: a.student_id, present: a.present })),
      createdAt: r.created_at, updatedAt: r.updated_at,
    };
  }

  async saveMeeting(_schoolId: string, m: MeetingInput): Promise<string> {
    return (await run(this.db.rpc('save_meeting', { p: meetingPayload(m) }))) as string;
  }

  async deleteMeeting(id: string): Promise<void> {
    const rows = (await run(this.db.from('meetings').delete().eq('id', id).select('id'))) as Row[];
    if (rows.length === 0) throw toAppError({ code: '42501', message: 'row-level security' });
  }

  // ---- certificates ---------------------------------------------------------
  async listCertificates(schoolId: string, programId: string): Promise<Certificate[]> {
    const rows = await run(this.db.from('certificates').select('*').eq('school_id', schoolId).eq('program_id', programId).order('seq'));
    return (rows as Row[]).map((r) => ({ ...toPublicCertificate(r), id: r.id, programId: und(r.program_id), studentId: und(r.student_id),
      token: r.token, revokedAt: und(r.revoked_at), revokedReason: und(r.revoked_reason) }));
  }

  async issueCertificates(programId: string): Promise<number> {
    return (await run(this.db.rpc('issue_certificates', { p_program: programId }))) as number;
  }

  async revokeCertificate(id: string, reason: string): Promise<void> {
    await run(this.db.rpc('revoke_certificate', { p_id: id, p_reason: reason }));
  }

  async verifyCertificate(token: string): Promise<PublicCertificate | null> {
    if (!isCertificateToken(token)) return null;
    const r = (await run(this.db.rpc('verify_certificate', { p_token: token }))) as Row | null;
    return r ? { ...toPublicCertificate(r), revoked: !!r.revoked, revokedAt: und(r.revoked_at) } : null;
  }

  // ---- PAJSK ------------------------------------------------------------------
  async listPajskRubrics(schoolId: string): Promise<PajskRubricRow[]> {
    const rows = await run(this.db.from('pajsk_rubrics').select('year, rubric, confirmed_at, updated_at').eq('school_id', schoolId));
    return (rows as Row[]).map((r) => ({
      year: r.year, rubric: parseRubric(r.rubric), confirmedAt: und(r.confirmed_at), updatedAt: r.updated_at,
      legacy: !isCurrentRubric(r.rubric),
    }));
  }

  async savePajskRubric(schoolId: string, year: number, rubric: PajskRubric, confirm: boolean): Promise<void> {
    await run(this.db.rpc('save_pajsk_rubric', { p_school: schoolId, p_year: year, p_rubric: rubric, p_confirm: confirm }));
  }

  async listPajskAssessments(schoolId: string, year: number): Promise<PajskAssessment[]> {
    const out: PajskAssessment[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = (await run(this.db.from('pajsk_assessments')
        .select('student_id, year, component, komitmen, sumbangan, aktif, note')
        .eq('school_id', schoolId).eq('year', year).order('id').range(from, from + 999))) as Row[];
      out.push(...rows.map((r) => ({
        studentId: r.student_id, year: r.year, component: r.component as PajskComponent,
        komitmen: r.komitmen ?? undefined, sumbangan: r.sumbangan ?? undefined, aktif: !!r.aktif, note: r.note,
      })));
      if (rows.length < 1000) return out;
    }
  }

  async savePajskAssessments(schoolId: string, year: number, rows: PajskAssessmentInput[]): Promise<number> {
    return (await run(this.db.rpc('save_pajsk_assessments', {
      p_school: schoolId, p_year: year,
      p_rows: rows.map((r) => ({
        student_id: r.studentId, component: r.component, komitmen: r.komitmen ?? null, sumbangan: r.sumbangan ?? null,
        aktif: r.aktif, note: r.note,
      })),
    }))) as number;
  }

  async listPajskExtras(schoolId: string, year: number): Promise<PajskExtra[]> {
    const out: PajskExtra[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = (await run(this.db.from('pajsk_extras')
        .select('student_id, year, element, marks, note')
        .eq('school_id', schoolId).eq('year', year).order('id').range(from, from + 999))) as Row[];
      out.push(...rows.map((r) => ({ studentId: r.student_id, year: r.year, element: r.element, marks: r.marks, note: r.note })));
      if (rows.length < 1000) return out;
    }
  }

  async savePajskExtras(schoolId: string, year: number, rows: PajskExtraInput[]): Promise<number> {
    return (await run(this.db.rpc('save_pajsk_extras', {
      p_school: schoolId, p_year: year,
      p_rows: rows.map((r) => ({ student_id: r.studentId, element: r.element, marks: r.marks, note: r.note })),
    }))) as number;
  }

  async listPajskSnapshots(schoolId: string, year: number): Promise<PajskSnapshotRow[]> {
    const rows = (await run(this.db.rpc('pajsk_progress_snapshots', { p_school: schoolId, p_year: year }))) as PajskSnapshotRow[] | null;
    return Array.isArray(rows) ? rows : [];
  }

  // ---- year-end -------------------------------------------------------------
  async listUnitReviews(schoolId: string, year: number): Promise<UnitReview[]> {
    const rows = await run(this.db.from('unit_annual_reviews')
      .select('id, unit_id, year, strengths, challenges, plans, status, verified_at, updated_at')
      .eq('school_id', schoolId).eq('year', year));
    return (rows as Row[]).map((r) => ({
      id: r.id, unitId: r.unit_id, year: r.year, strengths: r.strengths, challenges: r.challenges, plans: r.plans,
      status: r.status, verifiedAt: und(r.verified_at), updatedAt: r.updated_at,
    }));
  }

  async saveUnitReview(_schoolId: string, r: UnitReviewInput): Promise<string> {
    return (await run(this.db.rpc('save_unit_review', {
      p_unit: r.unitId, p_year: r.year, p_strengths: r.strengths, p_challenges: r.challenges, p_plans: r.plans, p_status: r.status,
    }))) as string;
  }

  // ---- programmes --------------------------------------------------------
  async listPrograms(schoolId: string, year: number): Promise<Program[]> {
    const rows = await run(
      this.db.from('programs')
        .select('*, program_participants(student_id, involvement), program_teachers(teacher_id), achievements(*, achievement_students(student_id))')
        .eq('school_id', schoolId).eq('year', year).order('start_date', { ascending: false }),
    );
    return (rows as Row[]).map((r) => ({
      id: r.id, year: r.year, type: r.type, name: r.name, level: r.level, pajskTier: und(r.pajsk_tier),
      startDate: r.start_date, endDate: und(r.end_date), startTime: hhmm(r.start_time), endTime: hhmm(r.end_time),
      venue: r.venue, organizer: und(r.organizer), component: und(r.component), unitId: und(r.unit_id),
      summary: und(r.summary), preparedByName: r.prepared_by_name, preparedByTitle: und(r.prepared_by_title),
      photos: r.photos ?? [], createdAt: r.created_at,
      participantIds: (r.program_participants as Row[]).map((x) => x.student_id),
      involvement: involvementMap(r.program_participants as Row[]),
      teacherIds: (r.program_teachers as Row[]).map((x) => x.teacher_id),
      achievements: (r.achievements as Row[])
        .sort((a, b) => a.sort - b.sort)
        .map((a) => ({
          placement: a.placement, kind: a.kind, category: und(a.category), event: und(a.event),
          studentIds: (a.achievement_students as Row[]).map((x) => x.student_id),
        })),
    }));
  }

  async saveProgram(schoolId: string, p: ProgramInput): Promise<string> {
    return (await run(this.db.rpc('save_program', { p: programPayload(schoolId, p) }))) as string;
  }

  async deleteProgram(id: string): Promise<void> {
    const rows = (await run(this.db.from('programs').delete().eq('id', id).select('id'))) as Row[];
    if (rows.length === 0) throw toAppError({ code: '42501', message: 'row-level security' });
  }

  // ---- media -------------------------------------------------------------
  async uploadImage(schoolId: string, kind: ImageKind, blob: Blob): Promise<string> {
    if (this.media) return this.media.upload(schoolId, kind, blob);
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${schoolId}/${kind}/${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`;
    const { error } = await this.db.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) throw toAppError(error);
    return path;
  }

  async imageUrl(path: string): Promise<string> {
    if (path.startsWith('data:') || path.startsWith('blob:') || path.startsWith('http')) return path;
    if (this.media) return this.media.url(path);
    const hit = this.urlCache.get(path);
    if (hit && hit.exp > Date.now()) return hit.url;
    const { data, error } = await this.db.storage.from(BUCKET).createSignedUrl(path, 3600);
    if (error || !data) throw toAppError(error);
    this.urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
    return data.signedUrl;
  }

  async promoteYear(schoolId: string, newYear: number) {
    const r = (await run(this.db.rpc('promote_year', { p_school: schoolId, p_new_year: newYear }))) as Row;
    return { promoted: r.promoted, graduated: r.graduated };
  }

  // ---- billing -----------------------------------------------------------
  async listPlans(): Promise<BillingPlan[]> {
    const rows = await run(this.db.from('billing_plans').select('*').eq('active', true).order('sort'));
    return (rows as Row[]).map(toPlan);
  }

  async listInvoices(schoolId: string): Promise<Invoice[]> {
    const rows = await run(this.db.from('billing_invoices').select(INVOICE_COLS).eq('school_id', schoolId)
      .order('issued_at', { ascending: false }));
    return (rows as Row[]).map(toInvoice);
  }

  async getInvoice(id: string): Promise<Invoice> {
    const row = await run(this.db.from('billing_invoices').select(INVOICE_COLS).eq('id', id).maybeSingle());
    if (!row) throw new AppError('Invois tidak dijumpai.', 'P0002');
    return toInvoice(row as Row);
  }

  async createInvoice(schoolId: string, planCode: string, method: PaymentMethod, b: BillToInput): Promise<Invoice> {
    const row = await run(this.db.rpc('billing_create_invoice', {
      p_school: schoolId, p_plan: planCode, p_method: method,
      p_bill_to: { name: b.name, email: b.email, address: b.address ?? '', reference: b.reference ?? '' },
    }));
    return toInvoice(row as Row);
  }

  async setInvoiceReference(id: string, reference: string): Promise<void> {
    await run(this.db.rpc('billing_set_reference', { p_invoice: id, p_reference: reference }));
  }

  async voidInvoice(id: string): Promise<void> {
    await run(this.db.rpc('billing_void_invoice', { p_invoice: id }));
  }

  async startCheckout(invoiceId: string): Promise<string> {
    const { data, error } = await this.db.functions.invoke<{ url?: string }>('billing-checkout', { body: { invoice_id: invoiceId } });
    if (error) {
      // FunctionsHttpError carries the Response; surface our Malay message from it.
      const ctx = (error as { context?: Response }).context;
      const body = ctx ? ((await ctx.json().catch(() => null)) as { error?: string } | null) : null;
      throw new AppError(body?.error ?? 'Gerbang pembayaran tidak dapat dihubungi. Cuba sebentar lagi.', 'checkout');
    }
    if (!data?.url || !/^https:\/\//.test(data.url)) throw new AppError('Pautan pembayaran tidak sah.', 'checkout');
    return data.url;
  }

  async platformSettings(): Promise<PlatformSettings> {
    const r = (await run(this.db.from('platform_settings').select('*').maybeSingle())) as Row | null;
    return {
      sellerName: r?.seller_name ?? 'KokoHub', sellerRegNo: und(r?.seller_reg_no), sellerAddress: und(r?.seller_address),
      sellerEmail: und(r?.seller_email), sellerPhone: und(r?.seller_phone), bankName: und(r?.bank_name),
      bankAccountName: und(r?.bank_account_name), bankAccountNo: und(r?.bank_account_no), invoiceNote: und(r?.invoice_note),
    };
  }

  // ---- platform operator -------------------------------------------------
  async isPlatformAdmin(): Promise<boolean> {
    const user = await this.currentUser();
    if (!user) return false;
    const rows = await run(this.db.from('platform_admins').select('user_id').eq('user_id', user.id));
    return (rows as Row[]).length > 0;
  }

  async platformInvoices(): Promise<PlatformInvoice[]> {
    const rows = await run(this.db.from('billing_invoices').select(`${INVOICE_COLS}, schools(name)`)
      .order('issued_at', { ascending: false }).limit(1000));
    return (rows as Row[]).map((r) => ({ ...toInvoice(r), schoolName: r.schools?.name ?? '—' }));
  }

  async platformMarkPaid(invoiceId: string, reference: string, paidAt?: string): Promise<void> {
    await run(this.db.rpc('platform_mark_paid', { p_invoice: invoiceId, p_reference: reference, p_paid_at: paidAt ?? null }));
  }

  async platformNotifications(): Promise<PlatformNotification[]> {
    const rows = await run(this.db.from('billing_notifications')
      .select('id, kind, recipients, status, attempts, last_error, created_at, sent_at, schools(name)')
      .order('created_at', { ascending: false }).limit(300));
    return (rows as Row[]).map((r) => ({
      id: r.id, schoolName: r.schools?.name ?? '—', kind: r.kind, recipients: r.recipients ?? [], status: r.status,
      attempts: r.attempts, lastError: und(r.last_error), createdAt: r.created_at, sentAt: und(r.sent_at),
    }));
  }
}
