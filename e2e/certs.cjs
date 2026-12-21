// Certificates E2E: issue → print → SCAN the printed QR → open it signed out → revoke.
const { chromium } = require('playwright');
const OUT = require('./shots.cjs');
const JSQR = require.resolve('jsqr/dist/jsQR.js');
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
  const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('kokohub-demo-v1')));

  await page.goto(base);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(base);

  // ---- Teacher not on the programme cannot issue
  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('text=Dashboard');
  const catur = (await db()).programs.find((p) => p.name.includes('CATUR'));
  await page.goto(base + `#/opr/${catur.id}/sijil`);
  await page.waitForSelector('text=penerima belum mempunyai sijil');
  assert(await page.getByRole('button', { name: /^Jana/ }).count() === 0, 'teacher not on the programme has no issue button');
  await logout();

  // ---- Admin sets signatories, issues certificates
  await page.getByText('Masuk sebagai Setiausaha').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/tetapan');
  await page.getByLabel('Nama Pengetua').fill('Tn. Hj. Roslan bin Ahmad');
  await page.getByLabel('Nama PK Kokurikulum').fill('Pn. Siti Aminah binti Yusof');
  await page.getByRole('button', { name: 'Simpan profil' }).click();
  await page.waitForSelector('text=Profil sekolah disimpan.');

  await page.goto(base + '#/opr');
  await page.locator('article', { hasText: catur.name }).getByRole('link', { name: 'Sijil' }).click();
  await page.waitForSelector('text=penerima belum mempunyai sijil');
  const pendingText = await page.locator('strong', { hasText: 'penerima belum mempunyai sijil' }).textContent();
  const expected = Number(pendingText.match(/\d+/)[0]);
  const winners = new Set(catur.achievements.filter((a) => a.placement !== 'penyertaan').flatMap((a) => a.studentIds));
  const expectWin = catur.achievements.filter((a) => a.placement !== 'penyertaan').reduce((n, a) => n + new Set(a.studentIds).size, 0);
  const expectPart = catur.participantIds.filter((s) => !winners.has(s)).length;
  assert(expected === expectWin + expectPart, `preview counts ${expected} = ${expectWin} achievement + ${expectPart} participation`);
  await page.getByRole('button', { name: /^Jana \d+ sijil/ }).click();
  await page.waitForSelector(`text=${expected} sijil dijana`);
  assert(await page.locator('tbody tr').count() === expected, 'all certificates listed');
  assert(await page.getByRole('button', { name: /^Jana/ }).count() === 0, 'nothing left to issue (idempotent)');
  assert((await page.locator('tbody tr').first().textContent()).includes('SJL-2026-0001'), 'serials start at SJL-2026-0001');
  await page.screenshot({ path: OUT + 'certs-manage.png', fullPage: true });

  // ---- Print
  await page.getByRole('link', { name: /Cetak semua/ }).click();
  await page.waitForSelector('.sheet.cert');
  assert(await page.locator('.sheet.cert').count() === expected, `one A4 sheet per certificate (${expected})`);
  const heights = await page.locator('.sheet.cert').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert(heights.every((h) => h <= 1124), `no certificate overflows A4 (${[...new Set(heights.map(Math.round))].join(',')})`);
  const first = page.locator('.sheet.cert').first();
  assert((await first.textContent()).includes('TN. HJ. ROSLAN BIN AHMAD') && (await first.textContent()).includes('PN. SITI AMINAH BINTI YUSOF'), 'signatory names printed');
  assert((await first.locator('.cert-title').textContent()) === 'SIJIL PENCAPAIAN' && (await first.locator('.cert-highlight').textContent()) === 'JOHAN', 'first certificate is the JOHAN achievement');
  assert((await page.locator('.sheet.cert').last().locator('.cert-title').textContent()) === 'SIJIL PENYERTAAN', 'participation certificates follow');
  await first.screenshot({ path: OUT + 'cert-achievement.png' });
  await page.locator('.sheet.cert').last().screenshot({ path: OUT + 'cert-participation.png' });

  // ---- SCAN the QR exactly as rendered on the certificate (rasterise SVG → jsQR)
  // The app's CSP rightly refuses injected scripts, so the decoder runs on a blank page.
  const xml = await first.locator('.cert-verify svg').evaluate((svg) => new XMLSerializer().serializeToString(svg));
  const scanner = await ctx.newPage();
  await scanner.addScriptTag({ path: JSQR });
  const scanned = await scanner.evaluate(async (xml) => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(xml);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 400;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 400); g.drawImage(img, 0, 0, 400, 400);
    return window.jsQR(g.getImageData(0, 0, 400, 400).data, 400, 400)?.data ?? null;
  }, xml);
  await scanner.close();
  const printedUrl = await first.locator('.cert-url').textContent();
  assert(scanned && scanned === printedUrl, `printed QR decodes to the printed link (${scanned})`);
  assert(/#\/sahkan\/[0-9a-f]{32}$/.test(scanned), 'link carries a 32-hex token');

  // ---- Verify signed OUT (public page)
  await page.goto(base + '#/');
  await logout();
  await page.waitForSelector('text=Masuk sebagai Setiausaha');
  await page.goto(scanned);
  await page.waitForSelector('text=Sijil ini SAH');
  const v = await page.locator('.verify-card').textContent();
  assert(v.includes('JOHAN') && v.includes('SJL-2026-0001') && v.includes(catur.name), 'signed-out scan shows a valid certificate with matching details');
  assert(!v.includes(scanned.split('/').pop()), 'token itself is not echoed on the page');
  await page.screenshot({ path: OUT + 'verify-valid.png' });
  await page.goto(base + '#/sahkan/' + '0'.repeat(32));
  await page.waitForSelector('text=Sijil tidak dijumpai');
  await page.goto(base + "#/sahkan/abc'%20or%201=1");
  await page.waitForSelector('text=Sijil tidak dijumpai');
  assert(true, 'unknown and malformed tokens are rejected');

  // ---- Revoke and re-check
  await page.goto(base);
  await page.getByText('Masuk sebagai Setiausaha').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + `#/opr/${catur.id}/sijil`);
  await page.waitForSelector('tbody tr');
  await page.getByRole('button', { name: 'Batalkan SJL-2026-0001' }).click();
  await page.getByRole('button', { name: 'Batalkan sijil' }).click();
  await page.waitForSelector('text=Nyatakan sebab pembatalan');
  await page.getByLabel('Sebab pembatalan').fill('Ejaan nama salah');
  await page.getByRole('button', { name: 'Batalkan sijil' }).click();
  await page.waitForSelector('text=Sijil dibatalkan.');
  assert(await page.getByRole('button', { name: 'Jana 1 sijil' }).count() === 1, 'revoked certificate can be replaced');
  await page.goto(scanned);
  await page.waitForSelector('text=Sijil ini telah DIBATALKAN');
  assert(!(await page.locator('.verify-card').textContent()).includes('Ejaan nama salah'), 'internal revocation reason not shown publicly');
  await page.screenshot({ path: OUT + 'verify-revoked.png' });

  // ---- Mobile verify page
  const m = await (await browser.newContext({ viewport: { width: 375, height: 760 } })).newPage();
  await m.goto(base + '#/sahkan/' + '0'.repeat(32));
  await m.waitForSelector('text=Sijil tidak dijumpai');
  assert(await m.evaluate(() => document.documentElement.scrollWidth <= 376), 'verify page fits a phone screen');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ERRORS: none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
