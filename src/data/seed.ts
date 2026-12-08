// Deterministic, fictional demo dataset. All names and the school are invented.
import type {
  Component, Meeting, Membership, Placement, Program, School, Student, Teacher, Unit, UnitAdvisor,
} from '../domain/types';
import { positionRank } from '../domain/constants';
import type { BillingPlan, Invoice, PlatformNotification, PlatformSettings } from '../domain/billing';
import type { UnitReview } from '../domain/annual';
import type { Certificate } from '../domain/certificates';
import type { PajskAssessment, PajskComponent, PajskExtra, PajskRubricRow } from '../domain/pajsk';

export const DEMO_DB_VERSION = 4;

/** Same catalogue as the billing migration seed. */
export const DEMO_PLANS: BillingPlan[] = [
  { code: 'sekolah-1y', tier: 'basic', name: 'Sekolah · 1 tahun', description: 'Semua modul teras untuk seluruh sekolah, pengguna tanpa had.', periodMonths: 12, priceCents: 24900, taxRate: 0 },
  { code: 'sekolah-3y', tier: 'basic', name: 'Sekolah · 3 tahun', description: 'Bayar sekali untuk 3 tahun — jimat RM148 berbanding bayaran tahunan.', periodMonths: 36, priceCents: 59900, taxRate: 0 },
  { code: 'pro-1y', tier: 'pro', name: 'Pro · 1 tahun', description: 'Semua modul teras + markah PAJSK rasmi: rubrik KPM disahkan dan slip tanpa tanda DRAF.', periodMonths: 12, priceCents: 44900, taxRate: 0 },
  { code: 'pro-3y', tier: 'pro', name: 'Pro · 3 tahun', description: 'Pelan Pro untuk 3 tahun — jimat RM248 berbanding bayaran tahunan.', periodMonths: 36, priceCents: 109900, taxRate: 0 },
];

export const DEMO_SELLER: PlatformSettings = {
  sellerName: 'KokoHub (contoh penjual)',
  sellerAddress: 'Alamat syarikat anda dipaparkan di sini',
  sellerEmail: 'bil@contoh.kokohub.my',
  bankName: 'Nama Bank',
  bankAccountName: 'Nama Akaun Syarikat',
  bankAccountNo: '0000 0000 0000',
  invoiceNote: 'Mod demo — dokumen ini contoh sahaja dan bukan invois sah.',
};

export interface DemoDB {
  version: number;
  school: School;
  members: Array<{ userId: string; role: 'admin' | 'pk' | 'teacher'; teacherId?: string }>;
  teachers: Teacher[];
  units: Unit[];
  advisors: UnitAdvisor[];
  students: Student[];
  memberships: Membership[];
  meetings: Meeting[];
  programs: Program[];
  invoices: Invoice[];
  invoiceSeq: number;
  /** Optional so demo data saved before this field existed still loads. */
  notifications?: PlatformNotification[];
  reviews?: UnitReview[];
  certificates?: Certificate[];
  pajskRubrics?: PajskRubricRow[];
  pajskAssessments?: PajskAssessment[];
  pajskExtras?: PajskExtra[];
}

export const DEMO_USERS = {
  admin: { id: 'demo-admin', email: 'setiausaha@demo.kokohub.my' },
  teacher: { id: 'demo-teacher', email: 'guru@demo.kokohub.my' },
} as const;

// Mulberry32 — tiny seeded PRNG so the demo looks the same for everyone.
function prng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Simple SVG illustration (no external assets, no copyrighted imagery). */
export function demoPhoto(caption: string, hue: number): string {
  const people = Array.from({ length: 9 }, (_, i) => {
    const x = 50 + i * 78;
    const c = `hsl(${(hue + i * 40) % 360} 65% 45%)`;
    return `<circle cx="${x}" cy="300" r="16" fill="#f1c9a5"/><rect x="${x - 15}" y="318" width="30" height="80" rx="8" fill="${c}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 80%)"/><stop offset="1" stop-color="hsl(${hue} 60% 95%)"/></linearGradient></defs>
<rect width="800" height="600" fill="url(#s)"/><circle cx="680" cy="110" r="46" fill="#fff" opacity=".85"/>
<rect y="390" width="800" height="210" fill="hsl(${(hue + 100) % 360} 45% 42%)"/>${people}
<rect y="530" width="800" height="70" fill="rgba(15,23,42,.72)"/>
<text x="24" y="575" font-family="system-ui,sans-serif" font-size="30" font-weight="700" fill="#fff">${caption.replace(/[<&>]/g, '')}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const MALE = ['MUHAMMAD AMIRUL', 'AHMAD DANIAL', 'ADAM HARRIS', 'AQIL HAKIMI', 'IMRAN HAKIM', 'HAZIQ SYAFIQ', 'ZAFRAN IQBAL', 'NAUFAL AIMAN', 'RAYYAN FARHAN', 'IRFAN HAMZAH', 'LUQMAN HADI', 'FARIS IKHWAN'];
const FEMALE = ['NUR AISYAH', 'HANA SOFEA', 'AINA SOFIA', 'ALYA BALQIS', 'QISTINA AMANI', 'ZARA QAISARA', 'NURUL IMAN', 'SITI KHADIJAH', 'DAMIA HUMAIRA', 'AUNI SAFIYYAH'];
const FATHER = ['ROSLAN', 'ZAKARIA', 'IBRAHIM', 'YUSOF', 'RAHMAN', 'KAMAL', 'AZIZ', 'HASSAN', 'OTHMAN', 'MOHD NOOR'];
const CHINESE = ['TAN WEI JIE', 'LIM XIN YI', 'WONG KAI XUAN', 'CHONG MEI LING', 'LEE JUN HAO'];
const INDIAN = ['ARJUN A/L MOHAN', 'KAVITHA A/P RAJU', 'RAJESH A/L KUMAR', 'PRIYA A/P SURESH'];

const UNIT_NAMES: Record<Component, string[]> = {
  PBB: ['PENGAKAP', 'PUTERI ISLAM', 'KADET REMAJA SEKOLAH', 'BULAN SABIT MERAH', 'KADET POLIS'],
  KP: ['KELAB ROBOTIK', 'PERSATUAN BAHASA MELAYU', 'KELAB SAINS DAN MATEMATIK', 'PERSATUAN BAHASA INGGERIS', 'KELAB KEBUDAYAAN', 'KELAB PENCINTA ALAM'],
  SP: ['BOLA SEPAK', 'BOLA JARING', 'CATUR', 'BADMINTON', 'OLAHRAGA'],
  RS: ['RUMAH MERAH', 'RUMAH BIRU', 'RUMAH HIJAU', 'RUMAH KUNING'],
};

const ACTIVITIES: Record<Component, Array<{ obj: string; acts: string[] }>> = {
  PBB: [
    { obj: 'Latihan Kawad Asas', acts: ['Taklimat keselamatan', 'Kawad kaki: sedia, senang diri, hormat', 'Latihan berkumpulan mengikut regu'] },
    { obj: 'Latihan Ikatan dan Simpulan Asas', acts: ['Pengenalan jenis ikatan', 'Latihan simpul buku dan simpul manuk', 'Pertandingan mini antara regu'] },
  ],
  KP: [
    { obj: 'Mesyuarat Agung & Pemilihan AJK', acts: ['Ucapan guru penasihat', 'Pemilihan AJK sesi baharu', 'Perancangan aktiviti tahunan'] },
    { obj: 'Bengkel Projek Berkumpulan', acts: ['Pembahagian kumpulan', 'Sumbang saran idea projek', 'Pembentangan ringkas'] },
  ],
  SP: [
    { obj: 'Latihan Kemahiran Asas', acts: ['Memanaskan badan', 'Latih tubi kemahiran asas', 'Permainan kecil dan penyejukan badan'] },
    { obj: 'Latihan Taktikal & Perlawanan Persahabatan', acts: ['Taklimat strategi', 'Perlawanan persahabatan', 'Rumusan jurulatih'] },
  ],
  RS: [{ obj: 'Perjumpaan & Pemilihan Atlet Rumah', acts: ['Taklimat kejohanan', 'Ujian larian 100m', 'Pemilihan atlet'] }],
};

export function buildDemoDB(year = 2026): DemoDB {
  const rand = prng(20261205);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
  let idn = 0;
  const id = (p: string) => `${p}-${(++idn).toString(36).padStart(4, '0')}`;

  const school: School = {
    id: 'demo-school', name: 'SMK TAMAN ILMU', code: 'XEA0001', level: 'menengah',
    address: 'Jalan Pendidikan 1, 21000 Kuala Terengganu', state: 'Terengganu', currentYear: year,
    systemName: 'KokoHub', lowAttendanceThreshold: 50, pajskDigest: true, pajskDigestAdvisors: true, plan: 'trial',
    // Relative to "now" so the demo always shows a live trial countdown.
    planExpiresAt: new Date(Date.now() + 23 * 86_400_000).toISOString(),
  };

  const teacherNames = [
    'PN. NORAINI BINTI AHMAD', 'PN. ROSMAH BINTI YAACOB', 'EN. HAFIZUDDIN BIN ZAINAL', 'EN. MOHD FAIZAL BIN ISMAIL',
    'CIK NUR SYAFIQAH BINTI RAZAK', 'EN. AZLAN BIN HASHIM', 'EN. TAN CHEE KEONG', 'CIK ANIS SURAYA BINTI KAMIL',
    'PN. LATIFAH BINTI OMAR', 'EN. RAVI A/L SUBRAMANIAM', 'PN. ZURAIDA BINTI MAT', 'EN. KHAIRUL ANUAR BIN SALLEH',
  ];
  const teachers: Teacher[] = teacherNames.map((name, i) => ({
    id: id('t'), name, active: true,
    email: i === 0 ? DEMO_USERS.admin.email : i === 1 ? DEMO_USERS.teacher.email : undefined,
    title: i === 0 ? 'SETIAUSAHA KOKURIKULUM' : 'GURU PENASIHAT',
    userId: i === 0 ? DEMO_USERS.admin.id : i === 1 ? DEMO_USERS.teacher.id : undefined,
  }));

  const units: Unit[] = (Object.keys(UNIT_NAMES) as Component[]).flatMap((c) =>
    UNIT_NAMES[c].map((name) => ({ id: id('u'), component: c, name, maxMembers: 0, registrationOpen: true, active: true })),
  );
  const unitBy = (name: string) => units.find((u) => u.name === name)!;

  // Advisors: teacher #2 (demo teacher) advises PENGAKAP so the RBAC demo is meaningful.
  const advisors: UnitAdvisor[] = [];
  units.forEach((u, i) => {
    const t1 = teachers[(i % (teachers.length - 1)) + 1]!;
    advisors.push({ unitId: u.id, teacherId: t1.id, year });
  });
  advisors.push({ unitId: unitBy('PENGAKAP').id, teacherId: teachers[0]!.id, year });

  const classes = ['AMANAH', 'BESTARI', 'CEMERLANG'];
  const students: Student[] = [];
  for (let grade = 1; grade <= 5; grade++) {
    for (const cls of classes) {
      for (let k = 0; k < 8; k++) {
        const r = rand();
        let name: string;
        let gender: 'L' | 'P';
        if (r < 0.1) { name = pick(CHINESE); gender = /XIN|MEI/.test(name) ? 'P' : 'L'; }
        else if (r < 0.17) { name = pick(INDIAN); gender = name.includes('A/P') ? 'P' : 'L'; }
        else if (r < 0.58) { name = `${pick(MALE)} BIN ${pick(FATHER)}`; gender = 'L'; }
        else { name = `${pick(FEMALE)} BINTI ${pick(FATHER)}`; gender = 'P'; }
        const dob = `${String(year - 12 - grade).slice(2)}${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`;
        const tail = String(Math.floor(rand() * 500) * 2 + (gender === 'L' ? 1 : 0)).padStart(4, '0');
        students.push({
          id: id('s'), name, gender, grade, className: `${grade} ${cls}`, status: 'aktif', icNo: `${dob}11${tail}`,
        });
      }
    }
  }
  // one transferred student to show status handling
  students[students.length - 1]!.status = 'pindah';

  const memberships: Membership[] = [];
  for (const s of students) {
    if (s.status !== 'aktif') continue;
    for (const c of ['PBB', 'KP', 'SP', 'RS'] as const) {
      const pool = units.filter((u) => u.component === c && (c !== 'PBB' || (s.gender === 'P' ? u.name !== 'PENGAKAP' || rand() < 0.3 : u.name !== 'PUTERI ISLAM')));
      if (c !== 'RS' && rand() < 0.04) continue; // a few unplaced students
      const unit = pick(pool);
      memberships.push({ id: id('m'), year, studentId: s.id, unitId: unit.id, component: c, position: 'Ahli', positionRank: 99 });
    }
  }
  // Organisation chart for a few units
  const POS = ['PENGERUSI', 'NAIB PENGERUSI', 'SETIAUSAHA', 'BENDAHARI', 'AHLI JAWATANKUASA'];
  for (const u of units.filter((x) => x.component !== 'RS')) {
    memberships.filter((m) => m.unitId === u.id).slice(0, 5).forEach((m, i) => {
      m.position = POS[i]!;
      m.positionRank = positionRank(POS[i]!);
    });
  }

  // Meetings: fortnightly Wednesdays Jan–Oct, skipping school breaks. KPM gives full
  // kehadiran marks at the 12th attendance, so most units hold 13–16 meetings; a few
  // lag (9) and two have not reported at all, so the compliance view stays meaningful.
  const meetings: Meeting[] = [];
  const dates = [
    '2026-01-21', '2026-02-04', '2026-02-25', '2026-03-11', '2026-04-08', '2026-04-22', '2026-05-06', '2026-05-20',
    '2026-06-17', '2026-07-01', '2026-07-15', '2026-07-29', '2026-08-12', '2026-08-26', '2026-09-09', '2026-09-23',
  ];
  units.forEach((u, ui) => {
    const howMany = u.component === 'RS' ? (ui % 2 ? 4 : 2) : ui % 9 === 4 ? 0 : ui % 7 === 3 ? 9 : 13 + (ui % 4);
    const members = memberships.filter((m) => m.unitId === u.id).map((m) => m.studentId);
    const adv = advisors.find((a) => a.unitId === u.id)!;
    const advisor = teachers.find((t) => t.id === adv.teacherId)!;
    for (let n = 1; n <= howMany && n <= dates.length; n++) {
      const tpl = ACTIVITIES[u.component][(n - 1) % ACTIVITIES[u.component].length]!;
      const rate = 0.72 + rand() * 0.27;
      const created = `${dates[n - 1]}T10:00:00.000Z`;
      meetings.push({
        id: id('mt'), year, unitId: u.id, meetingNo: n, date: dates[n - 1]!, startTime: '14:30', endTime: '16:00',
        venue: u.component === 'SP' || u.component === 'RS' ? 'PADANG SEKOLAH' : u.component === 'PBB' ? 'DATARAN SEKOLAH' : 'BILIK GERAKAN',
        civicElement: pick(['HORMAT-MENGHORMATI : KEBUDAYAAN', 'BERTANGGUNGJAWAB : KENEGARAAN', 'KASIH SAYANG']),
        kbatElement: pick(['MENYELESAIKAN MASALAH', 'MENGAPLIKASI', 'MEMBUAT KEPUTUSAN']),
        pikebm: pick(['BINA KATA', 'TIADA SISIPAN', 'KOSA KATA']),
        objective: tpl.obj, activities: tpl.acts,
        reflection: 'Ahli memberikan kerjasama yang baik dan objektif perjumpaan tercapai. Latihan susulan akan diadakan pada perjumpaan akan datang.',
        preparedByName: advisor.name, preparedByTitle: `GURU PENASIHAT ${u.name}`,
        verifiedByName: teachers[0]!.name, verifiedByTitle: 'PENOLONG KANAN KOKURIKULUM',
        // Two photos on the latest reports, one on older ones: keeps the demo well inside localStorage limits.
        photos: [demoPhoto(`${tpl.obj} — ${u.name}`, (ui * 37) % 360),
          ...(n > howMany - 3 ? [demoPhoto(`Aktiviti berkumpulan — ${u.name}`, (ui * 37 + 60) % 360)] : [])],
        status: n === howMany && ui % 3 === 0 ? 'dihantar' : 'disahkan',
        teacherIds: [advisor.id],
        // a couple of habitual absentees make the "perlu perhatian" list meaningful
        attendance: members.map((sid, k) => ({ studentId: sid, present: k % 11 === 3 ? rand() < 0.2 : rand() < rate })),
        createdAt: created, updatedAt: created,
      });
    }
  });

  const catur = unitBy('CATUR');
  const caturMembers = memberships.filter((m) => m.unitId === catur.id).map((m) => m.studentId);
  const bj = unitBy('BOLA JARING');
  const bjMembers = memberships.filter((m) => m.unitId === bj.id).map((m) => m.studentId);
  const programs: Program[] = [
    {
      id: id('p'), year, type: 'kejohanan', name: 'KEJOHANAN CATUR PERINGKAT DAERAH 2026', level: 'daerah', pajskTier: 3,
      startDate: '2026-10-10', endDate: '2026-10-11', startTime: '08:00', endTime: '17:00', venue: 'SMK BUKIT BESAR',
      organizer: 'PEJABAT PENDIDIKAN DAERAH', component: 'SP', unitId: catur.id,
      summary: 'Pasukan catur sekolah menunjukkan prestasi cemerlang dengan merangkul satu johan, satu naib johan dan satu tempat ketiga. Latihan intensif akan diteruskan untuk persediaan peringkat negeri.',
      preparedByName: teachers[6]!.name, preparedByTitle: 'GURU PENASIHAT CATUR',
      photos: [demoPhoto('Pembukaan Kejohanan', 220), demoPhoto('Pusingan Pertama', 45), demoPhoto('Penyampaian Hadiah', 140)],
      participantIds: caturMembers.slice(0, 6), teacherIds: [teachers[6]!.id, teachers[7]!.id],
      achievements: [
        { placement: 'johan', kind: 'individu', category: 'BAWAH 15 TAHUN', event: 'CATUR INDIVIDU', studentIds: caturMembers.slice(0, 1) },
        { placement: 'naib_johan', kind: 'berkumpulan', category: 'BAWAH 18 TAHUN', event: 'CATUR BERPASUKAN', studentIds: caturMembers.slice(1, 4) },
        { placement: 'ketiga', kind: 'individu', category: 'BAWAH 15 TAHUN', event: 'CATUR KILAT', studentIds: caturMembers.slice(4, 5) },
      ],
      createdAt: '2026-10-12T09:00:00.000Z',
    },
    {
      id: id('p'), year, type: 'pertandingan', name: 'KARNIVAL BOLA JARING ZON 2026', level: 'zon', pajskTier: 2,
      startDate: '2026-09-20', venue: 'STADIUM TERTUTUP', organizer: 'MAJLIS SUKAN SEKOLAH ZON', component: 'SP', unitId: bj.id,
      summary: 'Pasukan bola jaring layak ke separuh akhir dan memperoleh tempat keempat keseluruhan.',
      preparedByName: teachers[4]!.name, preparedByTitle: 'GURU PENASIHAT BOLA JARING',
      photos: [demoPhoto('Perlawanan Pembukaan', 300), demoPhoto('Pasukan Sekolah', 10)],
      participantIds: bjMembers.slice(0, 12), teacherIds: [teachers[4]!.id],
      // Two reserves ran the bench and scoreboard (jenis II); the rest played or were placed.
      involvement: Object.fromEntries(bjMembers.slice(10, 12).map((s) => [s, 2 as const])),
      achievements: [{ placement: 'keempat', kind: 'berkumpulan', category: 'BAWAH 15 TAHUN', event: 'BOLA JARING', studentIds: bjMembers.slice(0, 7) }],
      createdAt: '2026-09-21T09:00:00.000Z',
    },
  ];

  // More OPRs across levels, so penglibatan and pencapaian vary the way they do in a real school.
  const membersOf = (name: string) => memberships.filter((m) => m.unitId === unitBy(name).id).map((m) => m.studentId);
  const opr = (o: {
    name: string; level: Program['level']; type: Program['type']; component: PajskComponent; unit: string; date: string;
    venue: string; organizer: string; summary: string; advisor: number; take: number; jenisII?: number; jenisIII?: number;
    achievements?: Array<{ placement: Placement; kind: 'individu' | 'berkumpulan'; event: string; from: number; count: number }>;
  }): Program => {
    const all = membersOf(o.unit);
    const taken = all.slice(0, o.take);
    const involvement: Record<string, 1 | 2 | 3> = {};
    taken.slice(o.take - (o.jenisII ?? 0) - (o.jenisIII ?? 0), o.take - (o.jenisIII ?? 0)).forEach((s) => { involvement[s] = 2; });
    taken.slice(o.take - (o.jenisIII ?? 0)).forEach((s) => { involvement[s] = 3; });
    return {
      id: id('p'), year, type: o.type, name: o.name, level: o.level, startDate: o.date, venue: o.venue, organizer: o.organizer,
      component: o.component, unitId: unitBy(o.unit).id, summary: o.summary,
      preparedByName: teachers[o.advisor]!.name, preparedByTitle: `GURU PENASIHAT ${o.unit}`,
      photos: [demoPhoto(o.name.replace(/ 2026$/, ''), (o.advisor * 53) % 360)],
      participantIds: taken, teacherIds: [teachers[o.advisor]!.id],
      ...(Object.keys(involvement).length ? { involvement } : {}),
      achievements: (o.achievements ?? []).map((a) => ({
        placement: a.placement, kind: a.kind, category: 'TERBUKA', event: a.event, studentIds: taken.slice(a.from, a.from + a.count),
      })),
      createdAt: `${o.date}T09:00:00.000Z`,
    };
  };
  programs.push(
    opr({
      name: 'PERKHEMAHAN PERDANA PENGAKAP PERINGKAT DAERAH 2026', level: 'daerah', type: 'program', component: 'PBB', unit: 'PENGAKAP',
      date: '2026-04-17', venue: 'TAPAK PERKHEMAHAN BUKIT KLUANG', organizer: 'PERSEKUTUAN PENGAKAP DAERAH', advisor: 1,
      summary: 'Ahli menyertai perkhemahan tiga hari dua malam dan pertandingan kawad kaki. Dua ahli bertugas sebagai AJK logistik.',
      take: 14, jenisII: 2,
      achievements: [{ placement: 'ketiga', kind: 'berkumpulan', event: 'KAWAD KAKI', from: 0, count: 10 }],
    }),
    opr({
      name: 'PERTANDINGAN ROBOTIK PERINGKAT ZON 2026', level: 'zon', type: 'pertandingan', component: 'KP', unit: 'KELAB ROBOTIK',
      date: '2026-05-09', venue: 'SMK SERI BUDIMAN', organizer: 'UNIT SAINS PPD', advisor: 3,
      summary: 'Pasukan robotik sekolah merangkul johan kategori robot pengikut garisan. Dua ahli bertugas sebagai juruteknik pasukan.',
      take: 6, jenisII: 2,
      achievements: [{ placement: 'johan', kind: 'berkumpulan', event: 'ROBOT PENGIKUT GARISAN', from: 0, count: 4 }],
    }),
    opr({
      name: 'PERTANDINGAN PIDATO BAHASA INGGERIS PERINGKAT NEGERI 2026', level: 'negeri', type: 'pertandingan', component: 'KP',
      unit: 'PERSATUAN BAHASA INGGERIS', date: '2026-07-22', venue: 'DEWAN JABATAN PENDIDIKAN NEGERI', organizer: 'JABATAN PENDIDIKAN NEGERI',
      advisor: 9, summary: 'Wakil sekolah mara ke peringkat negeri selepas menjuarai peringkat daerah dan meraih naib johan.',
      take: 2, achievements: [{ placement: 'naib_johan', kind: 'individu', event: 'PIDATO', from: 0, count: 1 }],
    }),
    opr({
      name: 'KEJOHANAN OLAHRAGA MSS DAERAH 2026', level: 'daerah', type: 'kejohanan', component: 'SP', unit: 'OLAHRAGA',
      date: '2026-03-28', venue: 'STADIUM NEGERI', organizer: 'MAJLIS SUKAN SEKOLAH DAERAH', advisor: 5,
      summary: 'Kontinjen olahraga membawa pulang satu emas, dua gangsa dan satu tempat kelima. Tiga ahli bertugas sebagai penyokong pasukan.',
      take: 14, jenisIII: 3,
      achievements: [
        { placement: 'johan', kind: 'individu', event: '400M', from: 0, count: 1 },
        { placement: 'ketiga', kind: 'individu', event: 'LOMPAT JAUH', from: 1, count: 2 },
        { placement: 'kelima', kind: 'individu', event: '1500M', from: 3, count: 1 },
      ],
    }),
    opr({
      name: 'KEJOHANAN BOLA SEPAK MSS ZON 2026', level: 'zon', type: 'kejohanan', component: 'SP', unit: 'BOLA SEPAK',
      date: '2026-04-25', venue: 'PADANG MAJLIS PERBANDARAN', organizer: 'MAJLIS SUKAN SEKOLAH ZON', advisor: 11,
      summary: 'Pasukan bola sepak bawah 15 tahun mara ke final dan meraih naib johan zon.',
      take: 16, achievements: [{ placement: 'naib_johan', kind: 'berkumpulan', event: 'BOLA SEPAK B15', from: 0, count: 14 }],
    }),
    opr({
      name: 'PERTANDINGAN KAWAD KAKI KADET POLIS PERINGKAT DAERAH 2026', level: 'daerah', type: 'pertandingan', component: 'PBB',
      unit: 'KADET POLIS', date: '2026-06-27', venue: 'IBU PEJABAT POLIS DAERAH', organizer: 'POLIS DIRAJA MALAYSIA DAERAH', advisor: 7,
      summary: 'Platun kawad sekolah menjuarai pertandingan kawad kaki peringkat daerah.',
      take: 14, jenisII: 2, achievements: [{ placement: 'johan', kind: 'berkumpulan', event: 'KAWAD KAKI', from: 0, count: 12 }],
    }),
    opr({
      name: 'DEKLAMASI SAJAK PERINGKAT ZON 2026', level: 'zon', type: 'pertandingan', component: 'KP', unit: 'PERSATUAN BAHASA MELAYU',
      date: '2026-03-14', venue: 'SMK SERI BUDIMAN', organizer: 'PANITIA BAHASA MELAYU ZON', advisor: 2,
      summary: 'Tiga wakil sekolah bertanding; seorang meraih tempat ketiga.',
      take: 3, achievements: [{ placement: 'ketiga', kind: 'individu', event: 'DEKLAMASI SAJAK', from: 0, count: 1 }],
    }),
    opr({
      name: 'HARI KOKURIKULUM SEKOLAH 2026', level: 'sekolah', type: 'program', component: 'KP', unit: 'KELAB KEBUDAYAAN',
      date: '2026-08-08', venue: 'DEWAN SEKOLAH', organizer: 'UNIT KOKURIKULUM SEKOLAH', advisor: 8,
      summary: 'Persembahan tarian dan pameran kebudayaan sempena Hari Kokurikulum. Program peringkat sekolah: tiada markah penglibatan PAJSK.',
      take: 16,
    }),
  );

  // Most advisors have assessed komitmen/sumbangan; the rest show up as gaps in PAJSK.
  const pajskAssessments: PajskAssessment[] = memberships
    .filter((m) => m.component !== 'RS' && rand() < 0.75)
    .map((m) => ({
      studentId: m.studentId, year, component: m.component as PajskComponent,
      komitmen: 5 + Math.floor(rand() * 6), sumbangan: [5, 8, 10, 10][Math.floor(rand() * 4)]!, aktif: m.positionRank === 99 && rand() < 0.6, note: '',
    }));

  // Ekstra kurikulum: one head prefect, then a few prefects, librarians and NILAM readers.
  const extraKinds: Array<[PajskExtra['element'], number, string]> = [
    ['perkhidmatan', 7, 'Pengawas sekolah'], ['perkhidmatan', 6, 'Pengawas pusat sumber'],
    ['nilam', 5, 'NILAM 3 bintang peringkat sekolah'], ['khidmat_masyarakat', 3, 'Gotong-royong kampung, 3 aktiviti'],
  ];
  const headPrefect = students.find((st) => st.grade === 5 && st.status === 'aktif')!;
  const pajskExtras: PajskExtra[] = [
    { studentId: headPrefect.id, year, element: 'perkhidmatan', marks: 10, note: 'Ketua Pengawas' },
    ...students
      .filter((st) => st.id !== headPrefect.id && rand() < 0.25)
      .map((st) => {
        const [element, marks, note] = extraKinds[Math.floor(rand() * extraKinds.length)]!;
        return { studentId: st.id, year, element, marks, note };
      }),
  ];

  return {
    version: DEMO_DB_VERSION, school,
    members: [
      { userId: DEMO_USERS.admin.id, role: 'admin', teacherId: teachers[0]!.id },
      { userId: DEMO_USERS.teacher.id, role: 'teacher', teacherId: teachers[1]!.id },
    ],
    teachers, units, advisors, students, memberships, meetings, programs,
    invoices: [], invoiceSeq: 0,
    pajskAssessments, pajskExtras,
    // One verified review so the year-end screens show every state in the demo.
    reviews: [{
      id: id('r'), unitId: catur.id, year, status: 'disahkan', verifiedAt: '2026-10-20T03:00:00.000Z', updatedAt: '2026-10-20T03:00:00.000Z',
      strengths: 'Ahli berdisiplin dan hadir latihan secara konsisten. Pasukan merangkul johan individu peringkat daerah.',
      challenges: 'Bilangan set catur dan jam catur tidak mencukupi untuk latihan serentak.',
      plans: 'Memohon peruntukan 10 set jam catur dan mengadakan kejohanan dalaman setiap penggal sebagai saringan.',
    }],
  };
}
