// Laporan Kemajuan PAJSK E2E: staff button → A4 report; teacher blocked.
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

  // ---- Teacher: no button, route blocked
  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/pajsk');
  await page.waitForSelector('text=Taburan gred');
  assert(await page.getByRole('link', { name: 'Laporan kemajuan' }).count() === 0, 'teacher sees no progress report button');
  await page.goto(base + '#/pajsk/kemajuan');
  await page.waitForSelector('text=Akses terhad');
  assert(true, 'teacher blocked from the report route');
  await page.goto(base + '#/');
  await logout();

  // ---- PK: button → report
  await page.getByText('Masuk sebagai Setiausaha Kokurikulum').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/pajsk');
  await page.getByRole('link', { name: 'Laporan kemajuan' }).click();
  await page.waitForSelector('text=LAPORAN KEMAJUAN PAJSK');
  const sheets = await page.locator('article.sheet').count();
  assert(sheets >= 2, `summary + appendix sheets (${sheets})`);
  const kpi = await page.locator('.doc-kpis div').first().locator('strong').textContent();
  assert(Number(kpi) > 0, `students moved up (${kpi})`);
  const months = await page.locator(".doc-sec").nth(0).locator('tbody tr').count();
  assert(months >= 3, `monthly rows incl. "Sekarang" (${months})`);
  const lastRow = await page.locator(".doc-sec").nth(0).locator('tbody tr').last().locator('td').first().textContent();
  assert(lastRow === 'Perubahan', 'monthly table ends with the change row');
  const units = await page.locator(".doc-sec").nth(1).locator('tbody tr').count();
  assert(units > 0 && units <= 9, `top units listed (${units})`);
  const appendix = await page.locator('article.sheet').nth(1).locator('tbody tr').count();
  assert(appendix > 0 && appendix <= 30, `appendix rows per sheet (${appendix})`);
  assert(await page.evaluate(() => document.title) === `Laporan Kemajuan PAJSK ${new Date().getFullYear()}`, 'PDF file name from title');
  const heights = await page.locator('article.sheet').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert(heights.every((h) => h <= 1123.5), `every sheet fits A4 (${heights.map(Math.round).join(', ')})`);
  await page.screenshot({ path: OUT + 'progress-1.png', fullPage: false });
  await page.locator('article.sheet').first().screenshot({ path: OUT + 'progress-sheet1.png' });
  await page.locator('article.sheet').nth(1).screenshot({ path: OUT + 'progress-sheet2.png' });

  assert(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
