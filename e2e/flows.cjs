const { chromium } = require('playwright');
const OUT = require('./shots.cjs');
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok -', m); };
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  const base = process.env.E2E_BASE || 'http://localhost:4173/';
  await page.goto(base);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(base);

  // ---- Teacher persona: RBAC + submit a report
  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('text=Unit saya');
  assert(await page.locator('nav a', { hasText: 'Urus Murid' }).count() === 0, 'teacher has no Urus Murid menu');
  await page.getByRole('link', { name: /Kali ke-14/ }).click();
  await page.waitForSelector('text=Kehadiran murid');
  const opts = await page.locator('main select').first().locator('option').allTextContents();
  assert(opts.slice(1).sort().join() === 'BOLA SEPAK,PENGAKAP', 'teacher can only pick own unit: ' + opts.join('|'));
  assert(await page.locator('input[type=number]').inputValue() === '14', 'meeting number auto-suggested as 14');
  // try to save empty → validation
  await page.getByRole('button', { name: 'Simpan & jana PDF' }).click();
  assert(await page.locator('.field-error').count() >= 2, 'validation errors shown for empty required fields');
  // fill
  const rows = page.locator('.att-row input');
  const n = await rows.count();
  await rows.nth(0).uncheck(); await rows.nth(1).uncheck();
  const summary = await page.locator('.att-summary').textContent();
  assert(summary.includes(`${n - 2} / ${n}`), `attendance summary updates (${n - 2}/${n})`);
  await page.getByLabel('Aktiviti utama / objektif').fill('Latihan Pioneering Asas');
  await page.getByLabel('Aktiviti 1').fill('Taklimat keselamatan');
  await page.getByLabel('Aktiviti 2').fill('Membina menara isyarat');
  await page.getByLabel('Refleksi / rumusan / impak').fill('Semua regu berjaya membina struktur asas.');
  await page.getByLabel('Disemak oleh').fill('pn. noraini binti ahmad');
  // photo upload (generate a PNG in-page)
  const png = require('fs').readFileSync(__dirname + '/photo.png');
  await page.locator('input[type=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('.photo-slot.filled img');
  assert(true, 'photo uploaded & cropped');
  // draft autosave survives reload
  await page.waitForTimeout(600);
  await page.reload();
  await page.waitForSelector('text=Draf terdahulu dipulihkan');
  assert(await page.getByLabel('Aktiviti utama / objektif').inputValue() === 'Latihan Pioneering Asas', 'draft restored after reload');
  await page.getByRole('button', { name: 'Simpan & jana PDF' }).click();
  await page.waitForSelector('.sheet');
  const sheet = await page.locator('.sheet').textContent();
  assert(sheet.includes('PENGAKAP · KALI KE-14') && sheet.includes('Latihan Pioneering Asas') && sheet.includes('PN. NORAINI BINTI AHMAD'), 'PDF view shows saved report');
  await page.screenshot({ path: OUT + 'teacher-report.png', fullPage: true });
  // duplicate number blocked
  await page.goto(base + '#/laporan/baru');
  await page.waitForSelector('text=Kehadiran murid');
  await page.locator('main select').first().selectOption({ label: 'PENGAKAP' });
  assert(await page.locator('input[type=number]').inputValue() === '15', 'next suggestion advances to 15');
  await page.locator('input[type=number]').fill('14');
  await page.getByRole('button', { name: 'Simpan & jana PDF' }).click();
  assert(await page.getByText('sudah wujud bagi unit ini').count() > 0, 'duplicate meeting number rejected client-side');
  // teacher cannot open edit for another unit's report
  await page.goto(base + '#/laporan');
  await page.waitForSelector('table');
  await page.getByLabel('Unit saya sahaja').uncheck();
  const editLinks = await page.locator('a[title="Edit"]').count();
  const total = await page.locator('tbody tr').count();
  assert(editLinks > 0 && editLinks < total, `edit only on own-unit rows (${editLinks}/${total})`);
  await page.locator('button[aria-label="Log keluar"]').click();

  // ---- Admin persona: import, student, OPR
  await page.getByText('Masuk sebagai Setiausaha Kokurikulum').click();
  await page.waitForSelector('text=Purata kehadiran');
  await page.goto(base + '#/import');
  const tsv = ['NAMA MURID\tNO. KP\tTINGKATAN\tKELAS\tBADAN BERUNIFORM\tKELAB & PERSATUAN\tRUMAH SUKAN',
    'aiman hakimi bin osman\t120304-11-5677\t1\t1 amanah\tPengakap\tKelab Fotografi\tRumah Biru',
    'siti nur aleeya binti ali\t120304115678\t1\t1 AMANAH\tPuteri Islam\t\tRumah Merah',
    'tiada kelas\t\t1\t\t\t\t'].join('\n');
  await page.getByLabel('Tampal data murid').fill(tsv);
  await page.waitForSelector('text=1 baris mempunyai ralat');
  await page.screenshot({ path: OUT + 'import-preview.png', fullPage: true });
  await page.getByRole('button', { name: 'Import 2 murid' }).click();
  await page.waitForSelector('text=Selesai: 2 murid baharu');
  assert(await page.getByText('1 unit baharu dicipta').count() > 0, 'import created KELAB FOTOGRAFI unit');
  // re-import idempotent
  await page.getByRole('button', { name: 'Import 2 murid' }).click();
  await page.waitForSelector('text=0 murid baharu, 2 dikemas kini');
  assert(true, 're-import updates, no duplicates');
  // profile of imported student, gender from IC
  await page.goto(base + '#/profil-murid');
  await page.getByLabel('Cari murid').fill('AIMAN HAKIMI');
  await page.getByText('AIMAN HAKIMI BIN OSMAN').click();
  await page.waitForSelector('text=Eksport PDF');
  assert(await page.getByText('LELAKI').count() > 0 && await page.getByText('No. KP: 120304115677').count() > 0, 'admin sees IC; gender derived');
  // OPR
  await page.goto(base + '#/opr/baru');
  await page.getByLabel('Nama program / kejohanan / pertandingan').fill('Pertandingan Fotografi Daerah 2026');
  await page.getByRole('button', { name: 'Negeri' }).click();
  await page.getByLabel('Tempat').fill('Dewan Besar');
  await page.getByRole('button', { name: 'Tambah pencapaian' }).click();
  await page.locator('dialog').getByLabel('Cari murid').fill('AIMAN');
  await page.locator('dialog').getByText('AIMAN HAKIMI BIN OSMAN').click();
  await page.locator('dialog').getByRole('button', { name: 'Simpan' }).click();
  await page.getByRole('button', { name: 'Simpan & jana OPR' }).click();
  await page.waitForSelector('.sheet');
  const opr = await page.locator('.sheet').first().textContent();
  assert(opr.includes('PERTANDINGAN FOTOGRAFI DAERAH 2026') && opr.includes('JOHAN') && opr.includes('NEGERI'), 'OPR PDF generated with achievement');
  // achievement appears on profile
  await page.goto(base + '#/profil-murid');
  await page.getByLabel('Cari murid').fill('AIMAN HAKIMI');
  await page.getByText('AIMAN HAKIMI BIN OSMAN').click();
  await page.waitForSelector('text=PERTANDINGAN FOTOGRAFI DAERAH 2026');
  assert(true, 'achievement flows into student profile (achiever auto-added as participant)');

  // ---- Mobile layout
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await m.goto(base);
  await m.getByText('Masuk sebagai Guru Penasihat').click();
  await m.waitForSelector('.mobile-bar');
  await m.goto(base + '#/laporan/baru');
  await m.waitForSelector('text=Kehadiran murid');
  await m.screenshot({ path: OUT + 'mobile-form.png' });
  assert(await m.locator('.sidebar').evaluate((el) => getComputedStyle(el).transform !== 'none'), 'sidebar collapsed on mobile');

  console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e.message); process.exit(1); });
