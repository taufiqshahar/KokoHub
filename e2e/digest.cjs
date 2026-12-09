// Settings: monthly PAJSK digest toggle (admin only), persisted; Pro copy; Langganan lists it.
const { chromium } = require('playwright');
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok -', m); };
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const base = process.env.E2E_BASE || 'http://localhost:4173/';
  const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('kokohub-demo-v1')));
  await page.goto(base);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(base);

  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/tetapan');
  const box = page.getByLabel('Laporan PAJSK bulanan');
  await box.waitFor();
  assert(await box.isChecked() && await box.isDisabled(), 'teacher sees the digest on, but cannot change it');
  await page.locator('button[aria-label="Log keluar"]').click();

  await page.getByText('Masuk sebagai Setiausaha').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/tetapan');
  await box.waitFor();
  assert(await box.isEnabled(), 'admin can change it');
  assert(await page.getByText('Pelan anda termasuk senarai nama murid').count() === 1, 'trial school: Pro copy');
  assert(await page.getByText('Mod demo: tiada e-mel dihantar.').count() === 1, 'demo says no e-mail is sent');
  await box.uncheck();
  await page.waitForSelector('text=Laporan PAJSK bulanan dimatikan.');
  assert((await db()).school.pajskDigest === false, 'stored off');
  await page.reload();
  await box.waitFor();
  assert(!(await box.isChecked()), 'still off after reload');
  await box.check();
  await page.waitForSelector('text=Laporan PAJSK bulanan dihidupkan.');
  assert((await db()).school.pajskDigest === true, 'stored on again');

  // Advisor list (Pro): on for a trial school, switchable by the admin.
  const adv = page.getByLabel('Senarai bulanan kepada guru penasihat');
  assert(await adv.isChecked() && await adv.isEnabled(), 'advisor list on and switchable (trial = Pro)');
  await adv.uncheck();
  await page.waitForSelector('text=Senarai bulanan kepada guru penasihat dimatikan.');
  assert((await db()).school.pajskDigestAdvisors === false && (await db()).school.pajskDigest === true, 'stored off, PK digest untouched');
  await adv.check();
  await page.waitForSelector('text=Senarai bulanan kepada guru penasihat dihidupkan.');

  // Basic plan: the advisor list is a Pro feature.
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('kokohub-demo-v1'));
    d.school.plan = 'basic';
    d.school.planExpiresAt = new Date(Date.now() + 200 * 864e5).toISOString();
    localStorage.setItem('kokohub-demo-v1', JSON.stringify(d));
  });
  await page.reload();
  await adv.waitFor();
  assert(!(await adv.isChecked()) && await adv.isDisabled(), 'basic: advisor list off and locked');
  assert(await page.getByRole('link', { name: 'Lihat Pelan Pro' }).count() >= 1, 'basic: upgrade link');
  assert(await page.getByText('Senarai nama murid tersedia dalam Pelan Pro.').count() === 1, 'basic: PK digest copy mentions Pro');

  await page.goto(base + '#/langganan');
  await page.waitForSelector('text=E-mel bulanan kepada PK dan setiap guru penasihat: senarai murid dan tindakan');
  assert(true, 'Pro plan card lists the monthly e-mail');

  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
