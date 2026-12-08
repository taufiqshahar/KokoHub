// In-browser sandbox implementing the same Repo contract and the same
// permission rules as the database RLS, so a demo behaves like production.
import type {
  Component, ImportRow, Meeting, MeetingInput, MeetingSummary, Membership, MySchool, Program, ProgramInput,
  Role, School, Student, StudentAttendanceSummary, Teacher, Unit,
} from '../domain/types';
import {
  AppError, type AttendanceDetail, type AuthUser, type CreateSchoolInput, type DemoPersona, type ImageKind,
  type Member, type PajskAssessmentInput, type PajskExtraInput, type PlatformInvoice, type Repo, type StudentInput, type TeacherInput, type UnitInput,
} from './repo';
import { buildDemoDB, DEMO_DB_VERSION, DEMO_PLANS, DEMO_SELLER, DEMO_USERS, type DemoDB } from './seed';
import {
  coverageFor, hasProFeatures, subscriptionStatus, validateBillTo, type BillingPlan, type BillToInput, type Invoice,
  type PaymentMethod, type PlatformNotification, type PlatformSettings,
} from '../domain/billing';
import { validateReview, type UnitReview, type UnitReviewInput } from '../domain/annual';
import type { PajskSnapshotRow } from '../domain/pajskProgress';
import { demoSnapshots } from './demoSnapshots';
import { isCertificateToken, pendingCertificates, type Certificate, type PublicCertificate } from '../domain/certificates';
import {
  isCurrentRubric, PAJSK_COMPONENTS, PAJSK_EXTRA_ELEMENTS, parseRubric, validateRubric,
  type PajskAssessment, type PajskExtra, type PajskRubric, type PajskRubricRow,
} from '../domain/pajsk';

const KEY = 'kokohub-demo-v1';
const USER_KEY = 'kokohub-demo-user';
const uuid = () => crypto.randomUUID();
const clone = <T,>(v: T): T => structuredClone(v);
const deny = () => new AppError('Anda tiada kebenaran untuk tindakan ini.', '42501');

export class DemoRepo implements Repo {
  readonly mode = 'demo' as const;
  private db: DemoDB;
  private listeners = new Set<(u: AuthUser | null) => void>();

  constructor() {
    this.db = this.load();
  }

  private load(): DemoDB {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoDB;
        if (parsed.version === DEMO_DB_VERSION) return parsed;
      }
    } catch { /* corrupted — reseed */ }
    const fresh = buildDemoDB();
    this.persist(fresh);
    return fresh;
  }

  private persist(db = this.db) {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch {
      throw new AppError('Storan demo pelayar penuh. Tetapkan semula demo di Tetapan.', 'quota');
    }
  }

  private mutate<T>(fn: (db: DemoDB) => T): T {
    const draft = clone(this.db);
    const out = fn(draft);
    this.persist(draft); // throws before commit if storage is full
    this.db = draft;
    return out;
  }

  private async tick() {
    await new Promise((r) => setTimeout(r, 60)); // keep async semantics & loading states honest
  }

  // ---- auth --------------------------------------------------------------
  private userId(): string | null {
    return sessionStorage.getItem(USER_KEY);
  }

  private role(): Role | null {
    return this.db.members.find((m) => m.userId === this.userId())?.role ?? null;
  }

  private isStaff() {
    const r = this.role();
    return r === 'admin' || r === 'pk';
  }

  private myTeacherId() {
    return this.db.members.find((m) => m.userId === this.userId())?.teacherId;
  }

  private canManageUnit(unitId: string) {
    if (this.isStaff()) return true;
    const tid = this.myTeacherId();
    return !!tid && this.db.advisors.some((a) => a.unitId === unitId && a.teacherId === tid);
  }

  private requireStaff() {
    if (!this.isStaff()) throw deny();
  }

  /** Mirrors the KH402 trigger: no NEW reports/OPRs once the subscription is past grace. */
  private requireSubscription() {
    if (subscriptionStatus(this.db.school).state === 'expired') {
      throw new AppError('Langganan sekolah telah tamat. Rekod sedia ada masih boleh dilihat dan dieksport; sila perbaharui langganan untuk menghantar laporan baharu.', 'subscription');
    }
  }

  async currentUser(): Promise<AuthUser | null> {
    const id = this.userId();
    if (!id) return null;
    const u = Object.values(DEMO_USERS).find((x) => x.id === id);
    return u ? { ...u } : null;
  }

  onAuthChange(cb: (u: AuthUser | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private async emit() {
    const u = await this.currentUser();
    this.listeners.forEach((cb) => cb(u));
  }

  async signInWithEmail(): Promise<void> {
    throw new AppError('Mod demo: pilih peranan untuk mencuba sistem.');
  }

  async signInWithGoogle(): Promise<void> {
    throw new AppError('Mod demo: pilih peranan untuk mencuba sistem.');
  }

  async signInDemo(persona: DemoPersona): Promise<void> {
    sessionStorage.setItem(USER_KEY, DEMO_USERS[persona].id);
    await this.emit();
  }

  async resetDemo(): Promise<void> {
    this.db = buildDemoDB();
    this.persist();
  }

  async signOut(): Promise<void> {
    sessionStorage.removeItem(USER_KEY);
    await this.emit();
  }

  // ---- tenancy -----------------------------------------------------------
  async mySchools(): Promise<MySchool[]> {
    await this.tick();
    const m = this.db.members.find((x) => x.userId === this.userId());
    return m ? [{ school: clone(this.db.school), role: m.role, teacherId: m.teacherId }] : [];
  }

  async createSchool(_i: CreateSchoolInput): Promise<string> {
    throw new AppError('Mod demo menggunakan sekolah contoh. Daftar akaun untuk sekolah sebenar.');
  }

  async updateSchool(_id: string, patch: Partial<School>): Promise<void> {
    if (this.role() !== 'admin') throw deny();
    this.mutate((db) => { Object.assign(db.school, patch); });
  }

  async listMembers(): Promise<Member[]> {
    return clone(this.db.members);
  }

  async setMemberRole(_s: string, userId: string, role: Role): Promise<void> {
    if (this.role() !== 'admin') throw deny();
    this.mutate((db) => {
      const m = db.members.find((x) => x.userId === userId);
      if (!m) throw new AppError('Ahli tidak dijumpai.');
      if (m.role === 'admin' && role !== 'admin' && db.members.filter((x) => x.role === 'admin').length === 1) {
        throw new AppError('Sekolah mesti mempunyai sekurang-kurangnya seorang pentadbir.');
      }
      m.role = role;
    });
  }

  // ---- reference data ----------------------------------------------------
  async listTeachers(): Promise<Teacher[]> {
    await this.tick();
    return clone(this.db.teachers).sort((a, b) => a.name.localeCompare(b.name));
  }

  async saveTeacher(_s: string, t: TeacherInput): Promise<string> {
    this.requireStaff();
    return this.mutate((db) => {
      const email = t.email?.toLowerCase();
      if (email && db.teachers.some((x) => x.id !== t.id && x.email?.toLowerCase() === email)) {
        throw new AppError('E-mel ini sudah digunakan oleh guru lain.', '23505');
      }
      if (t.id) {
        const x = db.teachers.find((y) => y.id === t.id);
        if (!x) throw new AppError('Guru tidak dijumpai.');
        Object.assign(x, { ...t, email });
        return x.id;
      }
      const nt: Teacher = { ...t, email, id: uuid() };
      db.teachers.push(nt);
      return nt.id;
    });
  }

  async listUnits(): Promise<Unit[]> {
    await this.tick();
    return clone(this.db.units);
  }

  async saveUnit(_s: string, u: UnitInput): Promise<string> {
    this.requireStaff();
    return this.mutate((db) => {
      const dup = db.units.find((x) => x.id !== u.id && x.component === u.component && x.name.toUpperCase() === u.name.toUpperCase());
      if (dup) throw new AppError('Unit dengan nama ini sudah wujud.', '23505');
      if (u.id) {
        const x = db.units.find((y) => y.id === u.id);
        if (!x) throw new AppError('Unit tidak dijumpai.');
        Object.assign(x, u);
        return x.id;
      }
      const nu: Unit = { ...u, id: uuid() };
      db.units.push(nu);
      return nu.id;
    });
  }

  async listAdvisors(_s: string, year: number) {
    return clone(this.db.advisors.filter((a) => a.year === year));
  }

  async setUnitAdvisors(_s: string, unitId: string, year: number, teacherIds: string[]): Promise<void> {
    this.requireStaff();
    this.mutate((db) => {
      db.advisors = db.advisors.filter((a) => !(a.unitId === unitId && a.year === year));
      teacherIds.forEach((teacherId) => db.advisors.push({ unitId, teacherId, year }));
    });
  }

  // ---- students ----------------------------------------------------------
  async listStudents(_s: string, opts: { withIdentity: boolean }): Promise<Student[]> {
    await this.tick();
    const withIc = opts.withIdentity && this.isStaff(); // mirror RLS: teachers never get IC numbers
    return this.db.students.map((s) => ({ ...s, icNo: withIc ? s.icNo : undefined }));
  }

  async saveStudent(_s: string, s: StudentInput): Promise<string> {
    this.requireStaff();
    return this.mutate((db) => {
      if (s.icNo && db.students.some((x) => x.id !== s.id && x.icNo === s.icNo)) {
        throw new AppError('No. KP ini sudah didaftarkan untuk murid lain.', '23505');
      }
      if (s.id) {
        const x = db.students.find((y) => y.id === s.id);
        if (!x) throw new AppError('Murid tidak dijumpai.');
        Object.assign(x, s);
        return x.id;
      }
      const ns: Student = { ...s, id: uuid() };
      db.students.push(ns);
      return ns.id;
    });
  }

  async listMemberships(_s: string, year: number): Promise<Membership[]> {
    return clone(this.db.memberships.filter((m) => m.year === year));
  }

  async setMembership(_s: string, year: number, studentId: string, component: Component, unitId: string | null) {
    if (!(this.isStaff() || (unitId && this.canManageUnit(unitId)))) throw deny();
    this.mutate((db) => {
      db.memberships = db.memberships.filter((m) => !(m.studentId === studentId && m.year === year && m.component === component));
      if (unitId) db.memberships.push({ id: uuid(), year, studentId, unitId, component, position: 'Ahli', positionRank: 99 });
    });
  }

  async setPosition(membershipId: string, position: string, rank: number): Promise<void> {
    const m = this.db.memberships.find((x) => x.id === membershipId);
    if (!m) throw new AppError('Keahlian tidak dijumpai.');
    if (!this.canManageUnit(m.unitId)) throw deny();
    this.mutate((db) => {
      const x = db.memberships.find((y) => y.id === membershipId)!;
      x.position = position;
      x.positionRank = rank;
    });
  }

  async importStudents(_s: string, year: number, rows: ImportRow[]) {
    this.requireStaff();
    await this.tick();
    return this.mutate((db) => {
      const res = { inserted: 0, updated: 0, memberships: 0, unitsCreated: 0 };
      for (const r of rows) {
        let s = (r.icNo && db.students.find((x) => x.icNo === r.icNo))
          || db.students.find((x) => x.name === r.name && x.className === r.className);
        if (s) {
          Object.assign(s, { name: r.name, className: r.className, grade: r.grade, gender: r.gender ?? s.gender, status: 'aktif' });
          if (r.icNo) s.icNo = r.icNo;
          res.updated++;
        } else {
          s = { id: uuid(), name: r.name, className: r.className, grade: r.grade, gender: r.gender, status: 'aktif', icNo: r.icNo };
          db.students.push(s);
          res.inserted++;
        }
        for (const c of ['PBB', 'KP', 'SP', 'RS'] as const) {
          const uname = r.units[c];
          if (!uname) continue;
          let u = db.units.find((x) => x.component === c && x.name.toUpperCase() === uname);
          if (!u) {
            u = { id: uuid(), component: c, name: uname, maxMembers: 0, registrationOpen: true, active: true };
            db.units.push(u);
            res.unitsCreated++;
          }
          const sid = s.id;
          const existing = db.memberships.find((m) => m.studentId === sid && m.year === year && m.component === c);
          if (existing) {
            if (existing.unitId !== u.id) Object.assign(existing, { unitId: u.id, position: 'Ahli', positionRank: 99 });
          } else {
            db.memberships.push({ id: uuid(), year, studentId: sid, unitId: u.id, component: c, position: 'Ahli', positionRank: 99 });
          }
          res.memberships++;
        }
      }
      return res;
    });
  }

  // ---- meetings ----------------------------------------------------------
  async listMeetingSummaries(_s: string, year: number): Promise<MeetingSummary[]> {
    await this.tick();
    return this.db.meetings
      .filter((m) => m.year === year)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((m) => ({
        id: m.id, year: m.year, unitId: m.unitId, meetingNo: m.meetingNo, date: m.date, status: m.status,
        objective: m.objective, preparedByName: m.preparedByName, photos: m.photos,
        present: m.attendance.filter((a) => a.present).length, total: m.attendance.length,
      }));
  }

  async listStudentAttendance(_s: string, year: number): Promise<StudentAttendanceSummary[]> {
    const unitComp = new Map(this.db.units.map((u) => [u.id, u.component]));
    const acc = new Map<string, StudentAttendanceSummary>();
    for (const m of this.db.meetings) {
      if (m.year !== year) continue;
      const component = unitComp.get(m.unitId)!;
      for (const a of m.attendance) {
        const k = `${a.studentId}|${component}`;
        const row = acc.get(k) ?? { studentId: a.studentId, component, present: 0, total: 0 };
        row.total++;
        if (a.present) row.present++;
        acc.set(k, row);
      }
    }
    return [...acc.values()];
  }

  async studentAttendanceDetail(studentId: string, year: number): Promise<AttendanceDetail[]> {
    const unitComp = new Map(this.db.units.map((u) => [u.id, u.component]));
    return this.db.meetings
      .filter((m) => m.year === year)
      .flatMap((m) => {
        const a = m.attendance.find((x) => x.studentId === studentId);
        return a ? [{
          meetingId: m.id, unitId: m.unitId, component: unitComp.get(m.unitId)!, meetingNo: m.meetingNo,
          date: m.date, objective: m.objective, present: a.present,
        }] : [];
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async getMeeting(id: string): Promise<Meeting> {
    await this.tick();
    const m = this.db.meetings.find((x) => x.id === id);
    if (!m) throw new AppError('Laporan tidak dijumpai.', 'P0002');
    return clone(m);
  }

  async saveMeeting(_s: string, input: MeetingInput): Promise<string> {
    if (!this.canManageUnit(input.unitId)) throw deny();
    if (!input.id) this.requireSubscription();
    await this.tick();
    return this.mutate((db) => {
      const dup = db.meetings.find((x) => x.id !== input.id && x.unitId === input.unitId && x.year === input.year && x.meetingNo === input.meetingNo);
      if (dup) throw new AppError('Nombor perjumpaan ini sudah digunakan bagi unit ini.', '23505');
      const clean = { ...input, activities: input.activities.map((a) => a.trim()).filter(Boolean) };
      const now = new Date().toISOString();
      if (input.id) {
        const i = db.meetings.findIndex((x) => x.id === input.id);
        if (i === -1) throw new AppError('Laporan tidak dijumpai.', 'P0002');
        const prev = db.meetings[i]!;
        if (!this.canManageUnit(prev.unitId)) throw deny();
        db.meetings[i] = { ...prev, ...clean, id: prev.id, updatedAt: now };
        return prev.id;
      }
      const m: Meeting = { ...clean, id: uuid(), createdAt: now, updatedAt: now };
      db.meetings.push(m);
      return m.id;
    });
  }

  async deleteMeeting(id: string): Promise<void> {
    const m = this.db.meetings.find((x) => x.id === id);
    if (!m) return;
    if (!(this.isStaff() || (m.status === 'draf' && this.canManageUnit(m.unitId)))) throw deny();
    this.mutate((db) => { db.meetings = db.meetings.filter((x) => x.id !== id); });
  }

  // ---- certificates (mirrors issue_certificates / revoke / verify) ---------------
  async listCertificates(_s: string, programId: string): Promise<Certificate[]> {
    await this.tick();
    return clone((this.db.certificates ?? []).filter((c) => c.programId === programId));
  }

  async issueCertificates(programId: string): Promise<number> {
    const p = this.db.programs.find((x) => x.id === programId);
    if (!p) throw new AppError('Program tidak dijumpai.', 'P0002');
    const tid = this.myTeacherId();
    if (!this.isStaff() && !(tid && p.teacherIds.includes(tid))) throw new AppError('Anda tiada kebenaran untuk menjana sijil program ini.', '42501');
    const pending = pendingCertificates(p, (this.db.certificates ?? []).filter((c) => c.programId === programId));
    if (pending.length) this.requireSubscription();
    await this.tick();
    const students = new Map(this.db.students.map((s) => [s.id, s]));
    const achievement = (studentId: string, key: string) =>
      p.achievements.find((a) => a.studentIds.includes(studentId) && `A:${a.placement}|${a.category ?? ''}|${a.event ?? ''}` === key);
    return this.mutate((db) => {
      const list = (db.certificates ??= []);
      let seq = list.filter((c) => c.serial.startsWith(`SJL-${p.year}-`)).length;
      const ordered = [...pending].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'pencapaian' ? -1 : 1));
      for (const x of ordered) {
        const st = students.get(x.studentId);
        if (!st) continue;
        const a = x.kind === 'pencapaian' ? achievement(x.studentId, x.subjectKey) : undefined;
        seq += 1;
        list.push({
          id: uuid(), programId, studentId: st.id, kind: x.kind, serial: `SJL-${p.year}-${String(seq).padStart(4, '0')}`,
          token: (uuid() + uuid()).replace(/-/g, '').slice(0, 32), schoolName: db.school.name, studentName: st.name,
          className: st.className, programName: p.name, programLevel: p.level, placement: a?.placement, category: a?.category,
          event: a?.event, startDate: p.startDate, endDate: p.endDate, venue: p.venue, issuedAt: new Date().toISOString(),
        });
      }
      return ordered.length;
    });
  }

  async revokeCertificate(id: string, reason: string): Promise<void> {
    const c = (this.db.certificates ?? []).find((x) => x.id === id && !x.revokedAt);
    if (!c || !this.isStaff()) throw new AppError('Sijil tidak dijumpai atau anda tiada kebenaran.', '42501');
    if (reason.trim().length < 3) throw new AppError('Nyatakan sebab pembatalan.', '22023');
    await this.tick();
    this.mutate((db) => {
      const x = db.certificates!.find((y) => y.id === id)!;
      x.revokedAt = new Date().toISOString();
      x.revokedReason = reason.trim().slice(0, 200);
    });
  }

  async verifyCertificate(token: string): Promise<PublicCertificate | null> {
    await this.tick();
    const c = isCertificateToken(token) ? (this.db.certificates ?? []).find((x) => x.token === token) : undefined;
    if (!c) return null;
    const { id: _i, programId: _p, studentId: _s, token: _t, revokedReason: _r, ...pub } = clone(c);
    return { ...pub, revoked: !!c.revokedAt };
  }

  // ---- PAJSK (mirrors save_pajsk_rubric / save_pajsk_assessments) -------------
  async listPajskRubrics(): Promise<PajskRubricRow[]> {
    await this.tick();
    return clone(this.db.pajskRubrics ?? []).map((r) => ({ ...r, rubric: parseRubric(r.rubric), legacy: !isCurrentRubric(r.rubric) }));
  }

  async savePajskRubric(_s: string, year: number, rubric: PajskRubric, confirm: boolean): Promise<void> {
    if (!this.isStaff()) throw new AppError('Hanya PK atau Setiausaha Kokurikulum boleh menukar rubrik PAJSK.', '42501');
    const errs = validateRubric(rubric);
    if (errs.length) throw new AppError(errs[0]!, '22023');
    if (confirm && !hasProFeatures(this.db.school)) {
      throw new AppError('Pengesahan rubrik PAJSK tersedia dalam Pelan Pro. Rubrik disimpan sebagai draf.', 'KH403');
    }
    await this.tick();
    const now = new Date().toISOString();
    this.mutate((db) => {
      const row: PajskRubricRow = { year, rubric: clone(rubric), confirmedAt: confirm ? now : undefined, updatedAt: now };
      db.pajskRubrics = [...(db.pajskRubrics ?? []).filter((r) => r.year !== year), row];
    });
  }

  async listPajskAssessments(_s: string, year: number): Promise<PajskAssessment[]> {
    await this.tick();
    return clone((this.db.pajskAssessments ?? []).filter((a) => a.year === year));
  }

  async savePajskAssessments(_s: string, year: number, rows: PajskAssessmentInput[]): Promise<number> {
    if (!this.role()) throw deny();
    const staff = this.isStaff();
    const existing = this.db.pajskAssessments ?? [];
    const same = (a: { studentId: string; component: string }, b: { studentId: string; component: string }) =>
      a.studentId === b.studentId && a.component === b.component;
    // Validate the whole batch first: all-or-nothing like the RPC.
    for (const r of rows) {
      if (!PAJSK_COMPONENTS.includes(r.component)) throw new AppError('Komponen PAJSK tidak sah.', '23514');
      if (!this.db.students.some((s) => s.id === r.studentId)) throw new AppError('Murid tidak dijumpai di sekolah ini.', '23503');
      for (const v of [r.komitmen, r.sumbangan]) {
        if (v !== undefined && !(Number.isInteger(v) && v >= 0 && v <= 20)) throw new AppError('Markah di luar julat.', '23514');
      }
      if (r.note.trim().length > 300) throw new AppError('Catatan terlalu panjang (maks. 300 aksara).', '23514');
      if (!staff) {
        const m = this.db.memberships.find((x) => x.studentId === r.studentId && x.year === year && x.component === r.component);
        if (!m || !this.canManageUnit(m.unitId)) throw new AppError('Anda hanya boleh menilai ahli unit yang anda nasihati.', '42501');
      }
      if (!existing.some((a) => a.year === year && same(a, r))) this.requireSubscription();
    }
    await this.tick();
    this.mutate((db) => {
      const list = (db.pajskAssessments ??= []);
      for (const r of rows) {
        const row: PajskAssessment = { ...r, aktif: !!r.aktif, year, note: r.note.trim() };
        const i = list.findIndex((a) => a.year === year && same(a, r));
        if (i >= 0) list[i] = row; else list.push(row);
      }
    });
    return rows.length;
  }

  async listPajskExtras(_s: string, year: number): Promise<PajskExtra[]> {
    await this.tick();
    return clone((this.db.pajskExtras ?? []).filter((e) => e.year === year));
  }

  async savePajskExtras(_s: string, year: number, rows: PajskExtraInput[]): Promise<number> {
    if (!this.isStaff()) throw new AppError('Hanya PK atau Setiausaha Kokurikulum boleh merekod ekstra kurikulum.', '42501');
    const existing = this.db.pajskExtras ?? [];
    for (const r of rows) {
      if (!this.db.students.some((s) => s.id === r.studentId)) throw new AppError('Murid tidak dijumpai di sekolah ini.', '23503');
      if (r.element === null) continue;
      if (!PAJSK_EXTRA_ELEMENTS.includes(r.element)) throw new AppError('Elemen ekstra kurikulum tidak sah.', '23514');
      if (!(Number.isInteger(r.marks) && r.marks >= 0 && r.marks <= 20)) throw new AppError('Markah di luar julat.', '23514');
      if (r.note.trim().length > 300) throw new AppError('Catatan terlalu panjang (maks. 300 aksara).', '23514');
      if (!existing.some((e) => e.year === year && e.studentId === r.studentId)) this.requireSubscription();
    }
    await this.tick();
    this.mutate((db) => {
      let list = (db.pajskExtras ??= []);
      for (const r of rows) {
        list = list.filter((e) => !(e.year === year && e.studentId === r.studentId));
        if (r.element) list.push({ studentId: r.studentId, year, element: r.element, marks: r.marks, note: r.note.trim() });
      }
      db.pajskExtras = list;
    });
    return rows.length;
  }

  async listPajskSnapshots(_s: string, year: number): Promise<PajskSnapshotRow[]> {
    if (!this.isStaff()) throw new AppError('Hanya PK atau Setiausaha Kokurikulum boleh melihat laporan kemajuan PAJSK.', '42501');
    await this.tick();
    return demoSnapshots(this.db, year);
  }

  // ---- year-end -------------------------------------------------------------
  async listUnitReviews(_s: string, year: number): Promise<UnitReview[]> {
    await this.tick();
    return clone((this.db.reviews ?? []).filter((r) => r.year === year));
  }

  /** Mirrors save_unit_review: advisor/staff only, only staff verify, verified is frozen for advisors. */
  async saveUnitReview(_s: string, input: UnitReviewInput): Promise<string> {
    if (!this.canManageUnit(input.unitId)) throw new AppError('Anda tiada kebenaran untuk unit ini.', '42501');
    const staff = this.isStaff();
    if (input.status === 'disahkan' && !staff) throw new AppError('Hanya PK atau Setiausaha Kokurikulum boleh mengesahkan laporan tahunan.', '42501');
    const invalid = validateReview(input);
    if (invalid) throw new AppError(invalid, '22023');
    const prev = (this.db.reviews ?? []).find((r) => r.unitId === input.unitId && r.year === input.year);
    if (prev?.status === 'disahkan' && !staff) throw new AppError('Laporan tahunan ini telah disahkan. Minta PK membukanya semula untuk dipinda.', '42501');
    if (!prev) this.requireSubscription();
    await this.tick();
    const now = new Date().toISOString();
    const row: UnitReview = {
      ...input,
      strengths: input.strengths.trim(), challenges: input.challenges.trim(), plans: input.plans.trim(),
      id: prev?.id ?? uuid(),
      verifiedAt: input.status === 'disahkan' ? (prev?.status === 'disahkan' ? prev.verifiedAt : now) : undefined,
      updatedAt: now,
    };
    this.mutate((db) => { db.reviews = [...(db.reviews ?? []).filter((r) => r.id !== row.id), row]; });
    return row.id;
  }

  // ---- programmes --------------------------------------------------------
  async listPrograms(_s: string, year: number): Promise<Program[]> {
    await this.tick();
    return clone(this.db.programs.filter((p) => p.year === year)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  }

  async saveProgram(_s: string, input: ProgramInput): Promise<string> {
    if (!this.role()) throw deny();
    if (!input.id) this.requireSubscription();
    await this.tick();
    return this.mutate((db) => {
      const achievers = input.achievements.flatMap((a) => a.studentIds);
      const participantIds = [...new Set([...input.participantIds, ...achievers])];
      // Mirrors save_program: only jenis II/III of listed participants is kept; placed students are jenis I.
      const placed = new Set(achievers);
      const involvement = Object.fromEntries(Object.entries(input.involvement ?? {})
        .filter(([sid, v]) => (v === 2 || v === 3) && participantIds.includes(sid) && !placed.has(sid)));
      input = { ...input, involvement: Object.keys(involvement).length ? involvement : undefined };
      if (input.id) {
        const i = db.programs.findIndex((x) => x.id === input.id);
        if (i === -1) throw new AppError('OPR tidak dijumpai.', 'P0002');
        db.programs[i] = { ...db.programs[i]!, ...input, participantIds, id: input.id };
        return input.id;
      }
      const p: Program = { ...input, participantIds, id: uuid(), createdAt: new Date().toISOString() };
      db.programs.push(p);
      return p.id;
    });
  }

  async deleteProgram(id: string): Promise<void> {
    this.requireStaff();
    this.mutate((db) => { db.programs = db.programs.filter((x) => x.id !== id); });
  }

  // ---- media -------------------------------------------------------------
  async uploadImage(_s: string, _k: ImageKind, blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new AppError('Gagal membaca gambar.'));
      fr.readAsDataURL(blob);
    });
  }

  async imageUrl(path: string): Promise<string> {
    return path;
  }

  async promoteYear(_s: string, newYear: number) {
    if (this.role() !== 'admin') throw deny();
    return this.mutate((db) => {
      if (newYear !== db.school.currentYear + 1) throw new AppError(`Tahun baharu mesti ${db.school.currentYear + 1}.`);
      const oldYear = db.school.currentYear;
      let graduated = 0;
      let promoted = 0;
      for (const s of db.students) {
        if (s.status !== 'aktif') continue;
        if (s.grade >= 5) { s.status = 'tamat'; graduated++; } else { s.grade++; promoted++; }
      }
      const active = new Set(db.students.filter((s) => s.status === 'aktif').map((s) => s.id));
      db.memberships.filter((m) => m.year === oldYear && m.component === 'RS' && active.has(m.studentId))
        .forEach((m) => db.memberships.push({ ...m, id: uuid(), year: newYear, position: 'Ahli', positionRank: 99 }));
      db.advisors.filter((a) => a.year === oldYear).forEach((a) => db.advisors.push({ ...a, year: newYear }));
      db.school.currentYear = newYear;
      return { promoted, graduated };
    });
  }

  // ---- billing -----------------------------------------------------------
  private isOperator() {
    return new URLSearchParams(window.location.search).has('operator');
  }

  private findInvoice(db: DemoDB, id: string): Invoice {
    const inv = db.invoices.find((i) => i.id === id);
    const visible = inv && (this.isOperator() || (this.isStaff() && inv.schoolId === db.school.id));
    if (!inv || !visible) throw new AppError('Invois tidak dijumpai.', 'P0002');
    return inv;
  }

  /** Mirrors app.apply_invoice_payment (idempotent, extends from max(now, expiry)). */
  private applyPayment(db: DemoDB, inv: Invoice, reference: string, paidAt?: string) {
    if (inv.status === 'paid') return;
    const cov = coverageFor(db.school.planExpiresAt, inv.periodMonths);
    Object.assign(inv, {
      status: 'paid', paidAt: paidAt ?? new Date().toISOString(), paymentReference: reference,
      coverageStart: cov.start, coverageEnd: cov.end,
    });
    db.school.plan = inv.tier as typeof db.school.plan;
    db.school.planExpiresAt = cov.end;
    // Mirrors the receipt trigger; the demo never sends real e-mail.
    (db.notifications ??= []).push({
      id: uuid(), schoolName: db.school.name, kind: 'payment_receipt',
      recipients: [inv.billToEmail], status: 'skipped', attempts: 0,
      lastError: 'Mod demo: e-mel tidak dihantar', createdAt: new Date().toISOString(),
    });
  }

  async listPlans(): Promise<BillingPlan[]> {
    await this.tick();
    return clone(DEMO_PLANS);
  }

  async listInvoices(_s: string): Promise<Invoice[]> {
    this.requireStaff();
    await this.tick();
    return clone(this.db.invoices).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  async getInvoice(id: string): Promise<Invoice> {
    await this.tick();
    return clone(this.findInvoice(this.db, id));
  }

  async createInvoice(_s: string, planCode: string, method: PaymentMethod, b: BillToInput): Promise<Invoice> {
    if (this.role() !== 'admin') throw new AppError('Hanya pentadbir sekolah boleh mengeluarkan invois.', '42501');
    const plan = DEMO_PLANS.find((p) => p.code === planCode);
    if (!plan) throw new AppError('Pelan tidak sah.', '22023');
    const err = Object.values(validateBillTo(b))[0];
    if (err) throw new AppError(err, '23514');
    await this.tick();
    return this.mutate((db) => {
      if (db.invoices.filter((i) => i.status === 'open').length >= 5) {
        throw new AppError('Terdapat terlalu banyak invois belum dibayar. Batalkan invois lama dahulu.', '23514');
      }
      const now = new Date();
      const tax = Math.round(plan.priceCents * plan.taxRate);
      const inv: Invoice = {
        id: uuid(), number: `KH-${now.getFullYear()}-${String(++db.invoiceSeq).padStart(6, '0')}`,
        schoolId: db.school.id, planCode: plan.code, tier: plan.tier, periodMonths: plan.periodMonths,
        description: `Langganan KokoHub — ${plan.name}`, subtotalCents: plan.priceCents, taxCents: tax,
        totalCents: plan.priceCents + tax, currency: 'MYR', method, status: 'open',
        billToName: b.name.trim().toUpperCase(), billToEmail: b.email.trim().toLowerCase(),
        billToAddress: b.address?.trim() || undefined, buyerReference: b.reference?.trim() || undefined,
        issuedAt: now.toISOString(),
        dueAt: new Date(now.getTime() + (method === 'manual' ? 30 : 7) * 86_400_000).toISOString(),
      };
      db.invoices.push(inv);
      return clone(inv);
    });
  }

  async setInvoiceReference(id: string, reference: string): Promise<void> {
    if (this.role() !== 'admin') throw deny();
    await this.tick();
    this.mutate((db) => {
      const inv = this.findInvoice(db, id);
      if (inv.status !== 'open') throw new AppError('Invois tidak dijumpai atau tidak boleh diubah.', 'P0002');
      inv.buyerReference = reference.trim() || undefined;
    });
  }

  async voidInvoice(id: string): Promise<void> {
    if (this.role() !== 'admin') throw deny();
    await this.tick();
    this.mutate((db) => {
      const inv = this.findInvoice(db, id);
      if (inv.status !== 'open') throw new AppError('Invois tidak dijumpai atau sudah dibayar.', 'P0002');
      inv.status = 'void';
    });
  }

  /** Demo: no gateway — the payment is simulated instantly (no money moves). */
  async startCheckout(invoiceId: string): Promise<string> {
    if (this.role() !== 'admin') throw new AppError('Invois tidak dijumpai.', 'P0002');
    await this.tick();
    this.mutate((db) => {
      const inv = this.findInvoice(db, invoiceId);
      if (inv.status !== 'open') throw new AppError('Invois ini tidak lagi terbuka untuk bayaran.', '22023');
      if (inv.method !== 'online') throw new AppError('Invois ini untuk bayaran manual (LO / pindahan bank).', '22023');
      this.applyPayment(db, inv, `DEMO-FPX-${inv.number.slice(-6)}`);
    });
    return `${window.location.pathname}${window.location.search}#/langganan/bayar/${invoiceId}`;
  }

  async platformSettings(): Promise<PlatformSettings> {
    return { ...DEMO_SELLER };
  }

  async isPlatformAdmin(): Promise<boolean> {
    return this.isOperator();
  }

  async platformInvoices(): Promise<PlatformInvoice[]> {
    if (!this.isOperator()) throw deny();
    await this.tick();
    return this.db.invoices.map((i) => ({ ...clone(i), schoolName: this.db.school.name }))
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  async platformMarkPaid(invoiceId: string, reference: string, paidAt?: string): Promise<void> {
    if (!this.isOperator()) throw new AppError('Hanya operator platform.', '42501');
    if (reference.trim().length < 3) throw new AppError('Rujukan bayaran (cth. no. transaksi bank) diperlukan.', '22023');
    await this.tick();
    this.mutate((db) => this.applyPayment(db, this.findInvoice(db, invoiceId), reference.trim(), paidAt));
  }

  async platformNotifications(): Promise<PlatformNotification[]> {
    if (!this.isOperator()) throw deny();
    await this.tick();
    return clone(this.db.notifications ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
