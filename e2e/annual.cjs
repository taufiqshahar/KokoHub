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
  const base = process.env.E2E_BASE || 'http://localhost:4173/';
  const logout = () => page.locator('button[aria-label="Log keluar"]').click();

  await page.goto(base);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(base);

  // ---- Teacher: drafts and submits the review for own unit
  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('text=Dashboard');
  await page.locator('nav a', { hasText: 'Laporan Tahunan' }).click();
  await page.waitForSelector('text=Kelengkapan mengikut unit');
  const mine = page.locator('.annual-table tbody tr');
  assert(await mine.count() >= 1, `teacher defaults to own units (${await mine.count()})`);
  const unitName = (await mine.first().locator('td').first().textContent()).replace(/^(PBB|KP|SP|RS)\s*/, '').trim();
  await page.screenshot({ path: OUT + 'annual-list-teacher.png', fullPage: true });
  await mine.first().getByRole('link', { name: /^Ulasan/ }).click();
  await page.waitForSelector('text=Ulasan guru penasihat');
  assert(await page.getByRole('tab', { name: /Laporan Tahunan/ }).getAttribute('aria-selected') === 'true', 'deep link opens the annual tab');
  assert(await page.getByRole('button', { name: 'Sahkan' }).count() === 0, 'teacher has no verify button');
  await page.getByRole('button', { name: 'Hantar kepada PK' }).click();
  await page.waitForSelector('text=sebelum menghantar');
  assert(true, 'empty review cannot be submitted');
  await page.getByLabel('Kekuatan & kejayaan unit').fill('Ahli komited dan hadir latihan dengan konsisten sepanjang tahun.');
  await page.getByRole('button', { name: 'Simpan draf' }).click();
  await page.waitForSelector('text=Draf disimpan.');
  assert(await page.locator('.readiness li', { hasText: 'Ulasan guru penasihat' }).textContent().then((t) => t.includes('draf')), 'readiness shows draft state');
  await page.getByLabel('Kekangan & masalah').fill('Masa latihan bertembung dengan kelas tambahan.');
  await page.getByLabel('Cadangan penambahbaikan tahun hadapan').fill('Jadual latihan tetap setiap Rabu.\nPertandingan dalaman setiap penggal.');
  await page.getByRole('button', { name: 'Hantar kepada PK' }).click();
  await page.waitForSelector('text=Ulasan dihantar kepada PK');
  await page.screenshot({ path: OUT + 'annual-review-teacher.png', fullPage: true });
  const unitUrl = page.url();
  await logout();

  // ---- Admin (PK role): sees waiting review, verifies, prints
  await page.getByText('Masuk sebagai Setiausaha').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/laporan-tahunan');
  await page.waitForSelector('text=Kelengkapan mengikut unit');
  const waiting = await page.locator('.stat', { hasText: 'Menunggu pengesahan' }).locator('strong').textContent();
  assert(waiting === '1', `PK sees 1 review waiting (${waiting})`);
  const catur = page.locator('.annual-table tbody tr', { hasText: 'CATUR' });
  assert((await catur.textContent()).includes('Disahkan'), 'seeded verified review shown');
  await page.screenshot({ path: OUT + 'annual-list-admin.png', fullPage: true });

  await page.goto(unitUrl);
  await page.waitForSelector('text=Ulasan guru penasihat');
  await page.getByRole('button', { name: 'Sahkan' }).click();
  await page.waitForSelector('text=Laporan tahunan disahkan.');
  assert(await page.getByRole('button', { name: 'Buka semula' }).count() === 1, 'verified review can be reopened by staff');
  await page.getByRole('link', { name: 'Cetak laporan tahunan' }).click();
  await page.waitForSelector('.sheet.annual');
  const sheets = await page.locator('.sheet.annual').count();
  assert(sheets >= 4, `annual report has summary, activities, review and appendix sheets (${sheets})`);
  assert(await page.locator('.draft-band').count() === 0, 'verified report has no DRAF band');
  assert((await page.locator('.doc-title').first().textContent()).includes(unitName), `report titled with the unit (${unitName})`);
  assert((await page.locator('.prewrap').last().textContent()).includes('Pertandingan dalaman'), 'review text printed with line breaks kept');
  // every sheet fits A4 (297mm ≈ 1123px at 96dpi)
  const heights = await page.locator('.sheet').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert(heights.every((h) => h <= 1124), `no sheet overflows A4 (${heights.map(Math.round).join(',')})`);
  await page.screenshot({ path: OUT + 'annual-print.png', fullPage: true });

  // print all units
  await page.goto(base + '#/laporan-tahunan/cetak?unit=semua');
  await page.waitForSelector('.sheet.annual');
  const all = await page.locator('.sheet.annual').count();
  const allHeights = await page.locator('.sheet').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert(all > sheets && allHeights.every((h) => h <= 1124), `print-all renders ${all} sheets, none overflowing`);
  assert(await page.locator('.draft-band').count() > 0, 'unverified units carry the DRAF band');

  // ---- Membership cards by class
  await page.goto(base + '#/murid');
  await page.getByRole('button', { name: 'Kad keahlian' }).click();
  await page.waitForSelector('dialog[open]');
  const klass = await page.locator('dialog select').inputValue();
  await page.getByRole('link', { name: 'Cetak' }).click();
  await page.waitForSelector('.mcard');
  const cards = await page.locator('.mcard').count();
  const expected = await page.evaluate((k) => JSON.parse(localStorage.getItem('kokohub-demo-v1')).students.filter((s) => s.className === k && s.status === 'aktif').length, klass);
  assert(cards === expected, `one card per active student in ${klass} (${cards})`);
  const perPage = await page.locator('.card-sheet').evaluateAll((els) => els.map((e) => e.querySelectorAll('.mcard').length));
  assert(perPage.every((n) => n <= 10), `max 10 cards per A4 (${perPage.join(',')})`);
  const body = await page.locator('.print-shell').textContent();
  assert(!/\d{6}-?\d{2}-?\d{4}/.test(body), 'no IC number printed on cards');
  const size = await page.locator('.mcard').first().evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  assert(Math.abs(size[0] - 323.5) < 2 && Math.abs(size[1] - 204.1) < 2, `card is ID-1 size 85.6×54mm (${size.map(Math.round)})`);
  const overflow = await page.locator('.mcard').evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 1).length);
  assert(overflow === 0, 'no card content overflows');
  await page.locator('.card-sheet').first().screenshot({ path: OUT + 'cards.png' });

  // single student + unit cards
  const sid = await page.evaluate(() => JSON.parse(localStorage.getItem('kokohub-demo-v1')).students[0].id);
  await page.goto(base + '#/kad-keahlian/cetak?murid=' + sid);
  await page.waitForSelector('.mcard');
  assert(await page.locator('.mcard').count() === 1, 'single-student card');
  await page.goto(base + '#/kad-keahlian/cetak');
  await page.waitForSelector('text=Pilih kelas, unit atau murid');
  assert(true, 'missing filter explained');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ERRORS: none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
