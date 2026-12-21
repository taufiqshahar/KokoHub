const { chromium } = require('playwright');
const OUT = require('./shots.cjs');
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  const base = process.env.E2E_BASE || 'http://localhost:4173/';
  // The suite runs under the production security headers (vite.config.ts): any CSP
  // block shows up as a console error and fails the run.
  const res = await page.goto(base);
  const csp = res.headers()['content-security-policy'] || '';
  if (!csp.includes("script-src 'self'")) errors.push(`[headers] no CSP on the app: "${csp}"`);
  if (res.headers()['x-content-type-options'] !== 'nosniff') errors.push('[headers] no X-Content-Type-Options');
  {
    // An injected inline script must not run (separate page: its CSP report is expected).
    const probe = await ctx.newPage();
    await probe.goto(base);
    const ran = await probe.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.__inlineRan = true';
      document.head.append(s);
      return window.__inlineRan === true;
    });
    if (ran) errors.push('[headers] an injected inline script ran');
    await probe.close();
  }
  await page.getByText('Masuk sebagai Setiausaha Kokurikulum').click();
  await page.waitForSelector('text=Purata kehadiran');
  const routes = [
    ['dashboard', '#/'], ['laporan-baru', '#/laporan/baru'], ['rekod', '#/laporan'], ['opr-baru', '#/opr/baru'],
    ['opr', '#/opr'], ['unit', '#/unit'], ['murid', '#/murid'], ['import', '#/import'], ['profil-murid', '#/profil-murid'], ['tetapan', '#/tetapan'],
  ];
  for (const [name, hash] of routes) {
    await page.goto(base + hash);
    await page.waitForTimeout(350);
    await page.screenshot({ path: OUT + name + '.png', fullPage: true });
    const h1 = await page.locator('h1').first().textContent().catch(() => '?');
    console.log(name.padEnd(14), '→', h1);
  }
  // print views
  await page.goto(base + '#/laporan');
  await page.locator('a[title="PDF laporan"]').first().click();
  await page.waitForSelector('.sheet');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + 'print-laporan.png', fullPage: true });
  await page.goto(base + '#/opr');
  await page.getByText('PDF OPR').first().click();
  await page.waitForSelector('.sheet');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + 'print-opr.png', fullPage: true });
  console.log('opr sheets:', await page.locator('.sheet').count());
  // A sign-in e-mail link that is not ours is never followed: no button, an explanation.
  await page.goto(base + '#/masuk?pautan=' + encodeURIComponent('https://evil.example/api/auth/magic-link/verify?token=x'));
  await page.waitForSelector('text=Pautan log masuk tidak sah');
  const forwarded = await page.getByText('Teruskan log masuk').count();
  console.log('masuk (bad link) buttons:', forwarded);
  if (forwarded) errors.push('[masuk] a foreign sign-in link offered a button');
  console.log('ERRORS:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
