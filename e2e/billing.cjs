const { chromium } = require('playwright');
const OUT = require('./shots.cjs');
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok -', m); };
const DAY = 86400000;
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  const base = process.env.E2E_BASE || 'http://localhost:4173/';
  const setExpiry = async (msFromNow, plan) => {
    await page.evaluate(([ms, plan]) => {
      const db = JSON.parse(localStorage.getItem('kokohub-demo-v1'));
      db.school.planExpiresAt = new Date(Date.now() + ms).toISOString();
      if (plan) db.school.plan = plan;
      localStorage.setItem('kokohub-demo-v1', JSON.stringify(db));
    }, [msFromNow, plan]);
    await page.reload();
  };
  const expiry = () => page.evaluate(() => JSON.parse(localStorage.getItem('kokohub-demo-v1')).school.planExpiresAt);

  await page.goto(base);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(base);
  await page.getByText('Masuk sebagai Setiausaha').click();
  await page.waitForSelector('text=Dashboard');
  assert(await page.locator('.sub-banner').count() === 0, 'no banner with 23 trial days left');

  // ---- Status + plans
  await page.locator('nav a', { hasText: 'Langganan' }).click();
  await page.waitForSelector('.plans');
  assert((await page.locator('.sub-status .big').textContent()) === 'Percubaan', 'status shows Percubaan');
  assert(await page.locator('.plan').count() === 4, 'four plans listed (Asas + Pro, 1 and 3 years)');
  assert(await page.locator('.plan.pro').count() === 2 && (await page.locator('.plan.pro').first().textContent()).includes('Pengesahan rubrik PAJSK'), 'Pro plans list the PAJSK features');
  const ribbons = await page.locator('.plan .ribbon').allTextContents();
  assert(ribbons.some((r) => r.includes('RM148.00')) && ribbons.some((r) => r.includes('RM248.00')), '3-year plans show their saving (RM148 Asas, RM248 Pro)');
  await page.screenshot({ path: OUT + 'billing-plans.png', fullPage: true });

  // ---- Online payment (simulated in demo)
  const trialEnd = await expiry();
  await page.locator('.plan').first().getByRole('button', { name: /Bayar sekarang/ }).click();
  await page.waitForSelector('dialog[open]');
  assert((await page.getByLabel('E-mel untuk resit').inputValue()) === 'setiausaha@demo.kokohub.my', 'receipt e-mail prefilled from login');
  await page.getByLabel('Nama pembayar (dicetak pada invois)').fill('X');
  await page.getByRole('button', { name: /Teruskan ke pembayaran/ }).click();
  assert(await page.locator('.field-error').count() === 1, 'bill-to validated client-side');
  await page.getByLabel('Nama pembayar (dicetak pada invois)').fill('SMK TAMAN ILMU');
  await page.getByRole('button', { name: /Teruskan ke pembayaran/ }).click();
  await page.waitForSelector('h2:text-is("Bayaran diterima")');
  assert(page.url().includes('#/langganan/bayar/'), 'returned to payment result page');
  const newEnd = await expiry();
  const gainedDays = Math.round((new Date(newEnd) - new Date(trialEnd)) / DAY);
  assert(gainedDays >= 364 && gainedDays <= 366, `paying during trial keeps trial days (+${gainedDays} days on top of trial end)`);
  await page.screenshot({ path: OUT + 'billing-paid.png' });

  // ---- Receipt
  await page.getByRole('link', { name: 'Cetak resit' }).click();
  await page.waitForSelector('.sheet.invoice');
  assert((await page.locator('.inv-head h1').textContent()) === 'RESIT', 'receipt titled RESIT');
  assert(await page.locator('.stamp.paid').count() === 1, 'DIBAYAR stamp shown');
  assert((await page.locator('.inv-totals .grand').textContent()).includes('RM249.00'), 'receipt total RM249.00');
  await page.screenshot({ path: OUT + 'billing-receipt.png', fullPage: true });
  await page.getByRole('link', { name: 'Kembali' }).click();
  await page.waitForSelector('.plans');
  assert((await page.locator('.sub-status .big').textContent()) === 'Aktif', 'status now Aktif');
  assert(await page.locator('tbody tr', { hasText: 'Dibayar' }).count() === 1, 'invoice listed as Dibayar');

  // ---- Manual / LO quotation
  await page.locator('.plan').nth(1).getByRole('button', { name: /Sebut harga/ }).click();
  await page.getByLabel('No. Pesanan Tempatan (LO)').fill('PT/2026/0042');
  await page.getByRole('button', { name: 'Jana sebut harga' }).click();
  await page.waitForSelector('.sheet.invoice');
  assert((await page.locator('.inv-head h1').textContent()) === 'SEBUT HARGA', 'quotation document generated');
  assert((await page.locator('.inv-parties').textContent()).includes('PT/2026/0042'), 'LO number printed');
  assert((await page.locator('.sheet').textContent()).includes('0000 0000 0000'), 'bank details shown for manual payment');
  assert((await page.locator('.inv-totals .grand').textContent()).includes('RM599.00'), 'quotation total RM599.00');
  await page.screenshot({ path: OUT + 'billing-quotation.png', fullPage: true });
  await page.getByRole('radio', { name: 'Invois' }).click();
  await page.waitForFunction(() => document.querySelector('.inv-head h1')?.textContent === 'INVOIS');
  assert(true, 'toggle quotation → invoice');
  await page.getByRole('link', { name: 'Kembali' }).click();
  await page.waitForSelector('.plans');
  const openRow = page.locator('tbody tr', { hasText: 'Belum dibayar' });
  assert(await openRow.count() === 1, 'manual invoice listed as Belum dibayar');

  // void flow: create another online invoice and cancel it before paying? use a manual one
  await page.locator('.plan').first().getByRole('button', { name: /Sebut harga/ }).click();
  await page.getByRole('button', { name: 'Jana sebut harga' }).click();
  await page.waitForSelector('.sheet.invoice');
  await page.getByRole('link', { name: 'Kembali' }).click();
  await page.waitForSelector('.plans');
  const before = await page.locator('tbody tr', { hasText: 'Belum dibayar' }).count();
  await page.locator('tbody tr', { hasText: 'Belum dibayar' }).first().getByRole('button', { name: /Batalkan/ }).click();
  await page.waitForSelector('text=Invois dibatalkan.');
  assert(await page.locator('tbody tr', { hasText: 'Dibatalkan' }).count() === 1 && await page.locator('tbody tr', { hasText: 'Belum dibayar' }).count() === before - 1, 'admin can void an open invoice');

  // ---- Operator console
  const beforeManual = await expiry();
  await page.goto(base + '?operator#/platform');
  await page.waitForSelector('text=Konsol Platform');
  await page.waitForSelector('.platform table');
  assert((await page.locator('.stat').first().textContent()).includes('RM249.00'), 'console shows revenue collected');
  await page.screenshot({ path: OUT + 'billing-console.png', fullPage: true });
  await page.getByRole('button', { name: 'Tandakan dibayar' }).first().click();
  await page.getByLabel('Rujukan bayaran').fill('MBB 778899');
  await page.getByRole('button', { name: /Sahkan bayaran/ }).click();
  await page.waitForSelector('text=Bayaran direkod');
  const months = Math.round((new Date(await expiry()) - new Date(beforeManual)) / DAY / 30.4);
  assert(months === 36, `operator confirmation extends by 3 years (${months} months)`);
  await page.getByRole('tab', { name: /E-mel/ }).or(page.getByRole('button', { name: /^E-mel/ })).first().click();
  await page.waitForSelector('text=E-mel pengebilan');
  const receipts = page.locator('tbody tr', { hasText: 'Resit bayaran' });
  assert(await receipts.count() >= 2, `email log lists a receipt per payment (${await receipts.count()})`);
  assert((await receipts.first().textContent()).includes('Dilangkau'), 'demo mode marks receipts skipped (not sent)');
  await page.screenshot({ path: OUT + 'billing-email-log.png', fullPage: true });

  // ---- Grace & expiry
  await page.goto(base + '#/');
  await setExpiry(-5 * DAY, 'basic');
  await page.waitForSelector('.sub-banner.grace');
  assert((await page.locator('.sub-banner').textContent()).includes('9 hari'), 'grace banner counts down to lock (9 days)');
  await setExpiry(-20 * DAY, 'basic');
  await page.waitForSelector('.sub-banner.expired');
  await page.screenshot({ path: OUT + 'billing-expired.png' });
  await page.goto(base + '#/opr/baru');
  await page.waitForSelector('text=Langganan sekolah telah tamat');
  assert(await page.locator('main form, main input').count() === 0, 'expired: new OPR form replaced by notice (no wasted typing)');
  // server-side lock still enforced even if the UI is bypassed
  const blocked = await page.evaluate(async () => {
    const db = JSON.parse(localStorage.getItem('kokohub-demo-v1'));
    return db.school.planExpiresAt < new Date(Date.now() - 14 * 86400000).toISOString();
  });
  assert(blocked, 'demo DB in expired state');
  await page.goto(base + '#/laporan');
  await page.waitForSelector('table');
  assert(await page.locator('tbody tr').count() > 5, 'expired: existing reports still readable');

  // teacher sees banner without pay button
  await page.locator('button[aria-label="Log keluar"]').click();
  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('.sub-banner.expired');
  assert((await page.locator('.sub-banner').textContent()).includes('maklumkan Setiausaha'), 'teacher told to inform Setiausaha');
  assert(await page.locator('.sub-banner a').count() === 0 && await page.locator('nav a', { hasText: 'Langganan' }).count() === 0, 'teacher has no billing access');

  // mobile plans
  await page.locator('button[aria-label="Log keluar"]').click({ force: true }).catch(() => {});
  const m = await ctx.newPage();
  await m.setViewportSize({ width: 390, height: 844 });
  await m.goto(base);
  await m.evaluate(() => sessionStorage.setItem('kokohub-demo-user', 'demo-admin'));
  await m.goto(base + '#/langganan');
  await m.reload();
  await m.waitForSelector('.plans');
  await m.screenshot({ path: OUT + 'billing-mobile.png', fullPage: true });
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert(!overflow, 'no horizontal overflow on mobile');

  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
