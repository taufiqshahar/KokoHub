import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { repo, type AuthUser } from './data';
import type { MySchool } from './domain/types';
import { SchoolProvider, useSchool } from './state';
import { match, useRoute } from './lib/router';
import { Layout } from './ui/Layout';
import { Button, Empty, Spinner, errMsg } from './ui/kit';
import { Login } from './pages/Login';
import { ConfirmSignIn } from './pages/ConfirmSignIn';
import { Onboarding } from './pages/Onboarding';
import { Dashboard } from './pages/Dashboard';
import { MeetingForm } from './pages/MeetingForm';
import { MeetingList } from './pages/MeetingList';
import { ProgramForm } from './pages/ProgramForm';
import { ProgramList } from './pages/ProgramList';
import { UnitProfile } from './pages/UnitProfile';
import { StudentsTeachers } from './pages/StudentsTeachers';
import { ImportStudents } from './pages/ImportStudents';
import { StudentProfile } from './pages/StudentProfile';
import { Settings } from './pages/Settings';
import { Billing, PaymentReturn } from './pages/Billing';
import { PlatformConsole } from './pages/PlatformConsole';
import { InvoicePrint } from './print/InvoicePrint';
import { resetPlatformAdminCache } from './lib/usePlatformAdmin';
import { subscriptionStatus } from './domain/billing';
import { MeetingPrint } from './print/MeetingPrint';
import { ProgramPrint } from './print/ProgramPrint';
import { AttendanceSheetPrint } from './print/AttendanceSheetPrint';
import { StudentPrint } from './print/StudentPrint';
import { AnnualReportPrint } from './print/AnnualReportPrint';
import { MembershipCardPrint } from './print/MembershipCardPrint';
import { AnnualReports } from './pages/AnnualReports';
import { Certificates } from './pages/Certificates';
import { VerifyCertificate } from './pages/VerifyCertificate';
import { CertificatePrint } from './print/CertificatePrint';
import { Pajsk } from './pages/Pajsk';
import { PajskSlipPrint } from './print/PajskSlipPrint';
import { PajskProgressPrint } from './print/PajskProgressPrint';

const ACTIVE_KEY = 'kokohub-active-school';

export function App() {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const [authError, setAuthError] = useState<string | null>(null);
  const { path, query } = useRoute();
  const loadUser = useCallback(() => {
    setAuthError(null);
    // The sign-in service may be unreachable (offline, outage): say so, never spin forever.
    repo.currentUser().then(setUser, (e: unknown) => setAuthError(errMsg(e)));
  }, []);
  useEffect(() => {
    loadUser();
    return repo.onAuthChange((u) => { resetPlatformAdminCache(); setUser(u); });
  }, [loadUser]);
  // Public: certificate verification works for anyone who scans the QR, signed in or not.
  const verify = match('/sahkan/:token', path);
  if (verify) return <VerifyCertificate token={verify.token!} />;
  // A sign-in e-mail's link: confirm with one click before using it (see ConfirmSignIn).
  if (path === '/masuk') return <ConfirmSignIn pautan={query.get('pautan')} />;
  if (user === undefined && authError) {
    return (
      <div className="auth-panel" style={{ minHeight: '100vh' }}>
        <Empty icon="alert" title="Tidak dapat menyemak log masuk">{authError}</Empty>
        <Button onClick={loadUser} icon="refresh">Cuba lagi</Button>
      </div>
    );
  }
  if (user === undefined) return <Spinner />;
  if (!user) return <Login />;

  // Routes that need a signed-in user but no school: the operator may belong to none.
  if (path === '/platform') return <PlatformConsole />;
  const inv = match('/cetak/invois/:id', path);
  if (inv) {
    const kind = query.get('jenis') === 'sebut-harga' ? 'sebut-harga' : 'invois';
    return <InvoicePrint key={`${inv.id}-${kind}`} id={inv.id!} kind={kind} from={query.get('dari')} />;
  }
  return <SchoolGate key={user.id} user={user} />;
}

function SchoolGate({ user }: { user: AuthUser }) {
  const [list, setList] = useState<MySchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY));

  const load = useCallback(async () => {
    try {
      setError(null);
      setList(await repo.mySchools());
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (error) {
    return (
      <div className="auth-panel" style={{ minHeight: '100vh' }}>
        <Empty icon="alert" title="Gagal memuatkan sekolah">{error}</Empty>
        <Button onClick={() => void load()} icon="refresh">Cuba lagi</Button>
      </div>
    );
  }
  if (!list) return <Spinner />;
  if (list.length === 0) return <Onboarding user={user} onCreated={load} />;

  const active = list.find((s) => s.school.id === activeId) ?? list[0]!;
  if (list.length > 1 && !list.some((s) => s.school.id === activeId)) {
    return (
      <div className="auth-panel" style={{ minHeight: '100vh' }}>
        <div className="auth-box">
          <h2>Pilih sekolah</h2>
          {list.map((s) => (
            <button key={s.school.id} className="persona" onClick={() => { localStorage.setItem(ACTIVE_KEY, s.school.id); setActiveId(s.school.id); }}>
              <div><strong>{s.school.name}</strong><small>{s.school.code ?? ''}</small></div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <SchoolProvider key={`${active.school.id}`} my={active} onSchoolChange={load}>
      <Routes email={user.email} />
    </SchoolProvider>
  );
}

function Routes({ email }: { email: string }) {
  const { path, query } = useRoute();
  const { data, error, reload, school, isStaff } = useSchool();
  // New reports/OPRs are refused by the database once expired; say so before anyone types a long form.
  const locked = subscriptionStatus(school).state === 'expired';
  const lockedPage = (
    <Empty icon="shield" title="Langganan sekolah telah tamat">
      Laporan dan OPR baharu tidak boleh dihantar sehingga langganan diperbaharui. Rekod sedia ada masih boleh dilihat, disunting dan dicetak.{' '}
      {isStaff ? <a href="#/langganan">Perbaharui langganan</a> : 'Sila maklumkan Setiausaha Kokurikulum.'}
    </Empty>
  );

  // Print views render without the app chrome.
  const printRoutes: Array<[string, (p: Record<string, string>) => ReactElement]> = [
    ['/laporan/:id/cetak', (p) => <MeetingPrint id={p.id!} />],
    ['/laporan/:id/kehadiran', (p) => <AttendanceSheetPrint id={p.id!} />],
    ['/opr/:id/cetak', (p) => <ProgramPrint id={p.id!} />],
    ['/profil-murid/:id/cetak', (p) => <StudentPrint id={p.id!} />],
  ];
  const needsData = !data; // background reloads keep the current page mounted (no lost state)

  // Query-driven print views (one unit or all; cards by class, unit or student).
  if (path === '/laporan-tahunan/cetak') return needsData ? <Spinner /> : <AnnualReportPrint unit={query.get('unit') ?? 'semua'} />;
  if (path === '/kad-keahlian/cetak') return needsData ? <Spinner /> : <MembershipCardPrint query={query} />;
  if (path === '/pajsk/cetak') return needsData ? <Spinner /> : <PajskSlipPrint query={query} />;
  if (path === '/pajsk/kemajuan') return needsData ? <Spinner /> : <PajskProgressPrint />;
  const certPrint = match('/opr/:id/sijil/cetak', path);
  if (certPrint) return needsData ? <Spinner /> : <CertificatePrint programId={certPrint.id!} certId={query.get('id') ?? undefined} />;

  for (const [pattern, render] of printRoutes) {
    const params = match(pattern, path);
    if (params) return needsData ? <Spinner /> : render(params);
  }

  let page: ReactElement;
  let params: Record<string, string> | null;
  if (error && !data) {
    page = <Empty icon="alert" title="Gagal memuatkan data">{error} <Button variant="secondary" onClick={() => void reload()}>Cuba lagi</Button></Empty>;
  } else if (needsData) page = <Spinner />;
  else if (path === '/') page = <Dashboard />;
  else if (locked && (path === '/laporan/baru' || path === '/opr/baru')) page = lockedPage;
  else if (path === '/laporan/baru') page = <MeetingForm key="new" unitId={query.get('unit') ?? undefined} />;
  else if ((params = match('/laporan/:id/edit', path))) page = <MeetingForm key={params.id} id={params.id} />;
  else if (path === '/laporan') page = <MeetingList />;
  else if (path === '/opr/baru') page = <ProgramForm key="new" />;
  else if ((params = match('/opr/:id/edit', path))) page = <ProgramForm key={params.id} id={params.id} />;
  else if (path === '/opr') page = <ProgramList />;
  else if ((params = match('/opr/:id/sijil', path))) page = <Certificates key={params.id} programId={params.id!} />;
  else if (path === '/unit') page = <UnitProfile unitId={query.get('id') ?? undefined} initialTab={query.get('tab') ?? undefined} />;
  else if (path === '/laporan-tahunan') page = <AnnualReports />;
  else if (path === '/pajsk') page = <Pajsk initialTab={query.get('tab') ?? undefined} />;
  else if (path === '/murid') page = <StudentsTeachers />;
  else if (path === '/import') page = <ImportStudents />;
  else if (path === '/profil-murid') page = <StudentProfile id={query.get('id') ?? undefined} />;
  else if (path === '/tetapan') page = <Settings />;
  else if (path === '/langganan') page = <Billing />;
  else if ((params = match('/langganan/bayar/:id', path))) page = <PaymentReturn key={params.id} id={params.id!} gatewaySaysPaid={query.get('billplz[paid]')} />;
  else page = <Empty icon="alert" title="Halaman tidak dijumpai"><a href="#/">Kembali ke Dashboard</a></Empty>;

  return <Layout path={path} email={email}>{page}</Layout>;
}
