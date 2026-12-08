// deno test supabase/functions   (npm run test:functions)
import { assert } from './test_assert.ts';
import { buildDigest, enqueueDigests, type DigestInput, type DigestPayload, type DueSchool } from './digest.ts';
import { addressTeacher, monthMs, renderNotification, type NotificationRow } from './emails.ts';

const APP = 'https://app.kokohub.my';

function school(over: Partial<DueSchool> = {}): DueSchool {
  return { school_id: 'sch-1', school_name: 'SMK UJI', year: 2027, month: '2027-03', pro: true, advisors: true, recipients: ['pk@uji.edu.my'], ...over };
}

/** Six students in Bola Jaring (SP) and Robotik (KP); attendance falls from s0 to s5. */
function input(over: Partial<DigestInput> = {}): DigestInput {
  const students = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, name: `MURID ${i}`, className: i < 3 ? '4 AMANAH' : '5 BESTARI' }));
  const present: number[] = [12, 12, 10, 8, 6, 2];
  return {
    rubrics: [],
    students,
    units: [{ id: 'u-bj', component: 'SP', name: 'BOLA JARING', active: true }, { id: 'u-rb', component: 'KP', name: 'ROBOTIK', active: true }],
    memberships: students.flatMap((s) => [
      { studentId: s.id, unitId: 'u-bj', component: 'SP' as const, position: 'Ahli' },
      { studentId: s.id, unitId: 'u-rb', component: 'KP' as const, position: s.id === 's0' ? 'PENGERUSI' : 'Ahli' },
    ]),
    attendance: students.flatMap((s, i) => (['SP', 'KP'] as const).map((component) => ({ studentId: s.id, component, present: present[i] ?? 0, total: 12 }))),
    programs: [{
      id: 'p1', name: 'BOLA JARING MSS ZON', level: 'zon', component: 'SP', unitId: 'u-bj', participantIds: ['s0', 's1'],
      involvement: { s1: 3 }, achievements: [{ placement: 'naib_johan', studentIds: ['s0'] }],
    }],
    assessments: students.flatMap((s) => (['SP', 'KP'] as const).map((component) => ({ studentId: s.id, component, komitmen: 8, sumbangan: 10, aktif: false }))),
    extras: [{ studentId: 's2', element: 'nilam', marks: 3 }],
    ...over,
  };
}

// ---- builder -------------------------------------------------------------------
Deno.test('digest: same engine as the web app — near-grade students, counts, closest first', () => {
  const { payload, skip } = buildDigest(school(), input());
  assert.equal(skip, undefined);
  assert.deepEqual(payload.grades, { B: 1, C: 3, D: 2 });
  assert.equal(payload.graded, 6);
  assert.equal(payload.near, 2);
  assert.equal(payload.to_b, 1);
  assert.deepEqual(payload.counts, { aktif: 0, penilaian: 0, kehadiran: 1, penglibatan: 2, ekstra: 2 });
  assert.deepEqual(payload.top.map((t) => [t.name, t.grade, t.next, t.action]), [
    ['MURID 1', 'C', 'B', 'Sertai 1 program peringkat zon sebagai peserta (ROBOTIK)'],
    ['MURID 4', 'D', 'C', 'Hadir 3 perjumpaan lagi (ROBOTIK)'],
  ]);
  assert.equal(payload.confirmed, false, 'no rubric row: default rubric, not confirmed');
});

Deno.test('digest: basic plan carries counts but no student names', () => {
  const { payload } = buildDigest(school({ pro: false }), input());
  assert.equal(payload.near, 2);
  assert.deepEqual(payload.top, []);
});

Deno.test('digest: confirmed rubric for the year; legacy (format 1) rubric ignored', () => {
  const DEFAULT = buildDigest(school(), input()).payload;
  const v2 = { version: 2, max: { jawatan: 10, peringkat: 20, komitmen: 10, sumbangan: 10, kehadiran: 40, pencapaian: 20 } };
  const confirmed = buildDigest(school(), input({ rubrics: [{ year: 2027, rubric: v2, confirmedAt: '2027-02-01T00:00:00Z' }] })).payload;
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.near, DEFAULT.near, 'default values: same result');
  const legacy = buildDigest(school(), input({ rubrics: [{ year: 2027, rubric: { version: 1, max: {} }, confirmedAt: '2027-02-01T00:00:00Z' }] })).payload;
  assert.equal(legacy.confirmed, false, 'a format-1 rubric is never treated as confirmed');
});

Deno.test('digest: reasons not to send', () => {
  assert.equal(buildDigest(school(), input({ students: [] })).skip, 'Tiada murid aktif');
  assert.equal(buildDigest(school(), input({ memberships: [], attendance: [], assessments: [], programs: [], extras: [] })).skip,
    'Tiada data PAJSK lagi');
  // MURID 3 (8 of 12 meetings) is graded but more than 5 marks from the next grade.
  const r = buildDigest(school(), { ...input(), students: input().students.slice(3, 4) });
  assert.equal(r.payload.graded, 1);
  assert.equal(r.skip, 'Tiada murid yang boleh naik gred dengan satu tindakan');
});

// ---- advisors -----------------------------------------------------------------------
const ADVISORS = [
  { teacherId: 't-rb', name: 'CIKGU ROBOT', unitId: 'u-rb' },
  { teacherId: 't-bj', name: 'CIKGU JARING', unitId: 'u-bj' },
  { teacherId: 't-two', name: 'CIKGU DUA', unitId: 'u-bj' },
  { teacherId: 't-two', name: 'CIKGU DUA', unitId: 'u-rb' },
];

Deno.test('advisors: each gets only their units\' students and actions that are theirs', () => {
  const b = buildDigest(school(), input({ advisors: ADVISORS }));
  assert.equal(b.payload.advisors, 2, 'PK is told how many advisors were e-mailed');
  assert.deepEqual(b.advisors.map((a) => a.teacherId), ['t-rb', 't-two'], 'Bola Jaring advisor: nothing to act on, no e-mail');
  const rb = b.advisors[0]!.payload;
  assert.equal(rb.teacher_name, 'CIKGU ROBOT');
  assert.deepEqual(rb.units, ['ROBOTIK']);
  assert.deepEqual(rb.rows.map((r) => [r.name, r.unit, r.action]), [
    ['MURID 1', 'ROBOTIK', 'Sertai 1 program peringkat zon sebagai peserta (ROBOTIK)'],
    ['MURID 4', 'ROBOTIK', 'Hadir 3 perjumpaan lagi (ROBOTIK)'],
  ]);
  assert.ok(b.advisors.every((a) => a.payload.rows.every((r) => !r.action.startsWith('Ekstra'))), 'ekstra kurikulum is the PK\'s, never an advisor action');
  assert.deepEqual(b.advisors[1]!.payload.units, ['BOLA JARING', 'ROBOTIK'], 'one e-mail covers every unit the teacher advises');
});

Deno.test('advisors: none for a school without the advisor digest (Basic or switched off), none when skipped', () => {
  assert.deepEqual(buildDigest(school({ advisors: false }), input({ advisors: ADVISORS })).advisors, []);
  assert.equal(buildDigest(school({ advisors: false }), input({ advisors: ADVISORS })).payload.advisors, 0);
  assert.deepEqual(buildDigest(school(), input({ students: [], advisors: ADVISORS })).advisors, []);
  assert.deepEqual(buildDigest(school(), input()).advisors, [], 'older input without the advisors list');
});

// ---- orchestration -----------------------------------------------------------------
Deno.test('enqueueDigests: one school failing never blocks the others', async () => {
  const calls: Array<[string, string, boolean, string | undefined]> = [];
  const logs: string[] = [];
  const n = await enqueueDigests({
    due: async () => [school({ school_id: 'a' }), school({ school_id: 'b' }), school({ school_id: 'c' }), school({ school_id: 'd' })],
    input: async (id) => {
      if (id === 'b') throw new Error('timeout');
      if (id === 'c') return { ...input(), students: null } as unknown as DigestInput;   // builder throws
      return input();
    },
    enqueue: async (id, month, payload: DigestPayload, skip) => {
      calls.push([id, month, payload.near > 0, skip]);
      // d: a concurrent run got there first
      return id === 'd' ? { recorded: false, pending: 0 } : { recorded: true, pending: skip ? 0 : 3 };
    },
    log: (m) => logs.push(m),
  });
  assert.equal(n, 3, 'counts the e-mails the database queued (PK + advisors)');
  assert.deepEqual(calls.map((c) => c[0]), ['a', 'c', 'd'], 'b (read error) is left for the next run');
  assert.ok(calls[1]?.[3]?.startsWith('Ralat menjana laporan'), 'build error recorded as skipped for the operator');
  assert.deepEqual(logs, ['digest input failed', 'digest build failed']);
});

// ---- e-mail ----------------------------------------------------------------------------
function digestRow(payload: Partial<DigestPayload> = {}): NotificationRow {
  const base = buildDigest(school(), input()).payload;
  return { id: 'n-d', school_id: 'sch-1', kind: 'pajsk_digest', invoice_id: null, recipients: ['pk@uji.edu.my'], payload: { ...base, ...payload } as unknown as Record<string, unknown> };
}

Deno.test('digest e-mail (Pro): headline number, actions, student table, deep link, opt-out footer', () => {
  assert.equal(monthMs('2027-03'), 'Mac 2027');
  assert.equal(monthMs('2027-13'), '');
  const r = renderNotification(digestRow(), APP);
  assert.equal(r.subject, 'PAJSK Mac 2027: 2 murid boleh naik gred dengan satu tindakan');
  assert.ok(r.text.includes('2 murid berada dalam lingkungan 5 markah') && r.text.includes('1 murid yang boleh naik ke gred B'), 'headline');
  assert.ok(r.text.includes('Taburan gred semasa (6 murid): B: 1 · C: 3 · D: 2.'), 'grade spread');
  assert.ok(r.text.includes('• 2 murid: menyertai satu program peringkat zon atau daerah') && !r.text.includes('ahli aktif'), 'only levers that apply');
  assert.ok(r.html.includes('<th align="left"') && r.html.includes('MURID 1') && r.html.includes('56.36 (C → B)'), 'table');
  assert.ok(r.text.includes('1. MURID 1 | 4 AMANAH | 56.36 (C → B) | Sertai 1 program'), 'plain-text table');
  assert.ok(r.html.includes('https://app.kokohub.my/#/pajsk?tab=peluang') && r.html.includes('>Buka Peluang naik gred</a>'), 'deep link');
  assert.ok(r.text.includes('belum disahkan'), 'unconfirmed rubric note');
  assert.ok(r.text.includes('matikan "Laporan PAJSK bulanan" di halaman Tetapan'), 'opt-out');
});

Deno.test('digest e-mail (Basic): counts and an upgrade path, never names', () => {
  const r = renderNotification(digestRow({ pro: false, top: [], confirmed: true }), APP);
  assert.ok(!r.html.includes('MURID 1') && !r.html.includes('<th'), 'no names, no table');
  assert.ok(r.text.includes('tersedia dalam Pelan Pro'), 'upsell copy');
  assert.ok(r.html.includes('https://app.kokohub.my/#/langganan') && r.html.includes('>Naik taraf ke Pelan Pro</a>'), 'upgrade CTA');
  assert.ok(!r.text.includes('belum disahkan'), 'no note once the rubric is confirmed');
});

Deno.test('advisor e-mail: greeting by name, own students, link to Penilaian unit, footer says why', () => {
  const adv = buildDigest(school(), input({ advisors: ADVISORS })).advisors[0]!.payload;
  const r = renderNotification({ id: 'n-a', school_id: 'sch-1', kind: 'pajsk_digest_advisor', invoice_id: null, recipients: ['robot@uji.edu.my'],
    payload: adv as unknown as Record<string, unknown> }, APP);
  assert.equal(r.subject, 'PAJSK Mac 2027: 2 murid unit anda boleh naik gred');
  assert.ok(r.html.includes('>2 murid ROBOTIK boleh naik gred</h1>'), 'heading names the single unit');
  assert.ok(r.text.startsWith('Salam sejahtera CIKGU ROBOT,') && r.html.includes('Salam sejahtera CIKGU ROBOT,'), 'greeting');
  assert.ok(r.text.includes('2. MURID 4 | 5 BESTARI | 36.35 (D → C) | Hadir 3 perjumpaan lagi (ROBOTIK)'), 'table row');
  assert.ok(r.html.includes('https://app.kokohub.my/#/pajsk?tab=unit') && r.html.includes('>Buka Penilaian unit</a>'), 'CTA');
  assert.ok(r.text.includes('sebagai guru penasihat ROBOTIK di SMK UJI') && r.text.includes('Pentadbir sekolah boleh mematikan'), 'footer');
  assert.ok(!r.text.includes('Senarai ini menunjukkan'), 'no "first N" note when the list is whole');
  const many = renderNotification({ id: 'n-a', school_id: 'sch-1', kind: 'pajsk_digest_advisor', invoice_id: null, recipients: [],
    payload: { ...adv, near: 55 } as unknown as Record<string, unknown> }, APP);
  assert.ok(many.text.includes('Senarai ini menunjukkan 2 murid pertama'), 'truncation note');
});

Deno.test('advisor greeting: no double title', () => {
  assert.equal(addressTeacher('ROSLAN BIN AHMAD'), 'Cikgu ROSLAN BIN AHMAD');
  assert.equal(addressTeacher('PN. ROZITA BINTI HASSAN'), 'PN. ROZITA BINTI HASSAN');
  assert.equal(addressTeacher('En Azman'), 'En Azman');
  assert.equal(addressTeacher('USTAZAH NORA'), 'USTAZAH NORA');
  assert.equal(addressTeacher('PENG LEE'), 'Cikgu PENG LEE', 'a name starting with "PEN…" is not a title');
  assert.equal(addressTeacher('  '), 'Cikgu');
});

Deno.test('PK e-mail mentions advisors who got their own list', () => {
  const r = renderNotification(digestRow({ advisors: 3 }), APP);
  assert.ok(r.text.includes('3 guru penasihat juga menerima senarai murid unit masing-masing'), 'advisor sentence');
  assert.ok(!renderNotification(digestRow({ advisors: 0 }), APP).text.includes('guru penasihat juga'), 'absent when none');
});

Deno.test('digest e-mail escapes student data', () => {
  const r = renderNotification(digestRow({ top: [{ name: '<script>x</script>', class_name: '4 "A"', final: 59, grade: 'C', next: 'B', action: 'a & b' }] }), APP);
  assert.ok(!r.html.includes('<script>x') && r.html.includes('&lt;script&gt;x') && r.html.includes('a &amp; b'), 'escaped');
  assert.ok(r.text.includes('59 (C → B)'), 'whole marks print without decimals');
});
