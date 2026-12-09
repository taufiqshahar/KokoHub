// PAJSK E2E: advisor assessment → live total → rubric confirm/unconfirm → results, CSV, slips.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = require('./shots.cjs');
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok -', m); };
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const base = process.env.E2E_BASE || 'http://localhost:4173/';
  const logout = () => page.locator('button[aria-label="Log keluar"]').click();
  const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('kokohub-demo-v1')));
  const tab = (name) => page.getByRole('tab', { name }).click();

  await page.goto(base);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(base);

  // ---- Teacher: draft banner, own units only, assess with validation
  await page.getByText('Masuk sebagai Guru Penasihat').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/pajsk');
  await page.waitForSelector('text=Markah ini masih DRAF');
  assert(await page.getByText('Maklumkan PK Kokurikulum').count() === 1, 'teacher sees draft banner telling them to ask the PK');

  const d0 = await db();
  const tId = d0.members.find((m) => m.role === 'teacher').teacherId;
  const myUnits = new Set(d0.advisors.filter((a) => a.teacherId === tId && a.year === 2026).map((a) => a.unitId));
  const myPajskUnits = d0.units.filter((u) => myUnits.has(u.id) && u.component !== 'RS' && u.active);
  await tab('Penilaian unit');
  const opts = await page.getByLabel('Pilih unit').locator('option').count();
  assert(opts === myPajskUnits.length && opts > 0, `teacher can only pick own PAJSK units (${opts})`);

  const unitId = await page.getByLabel('Pilih unit').inputValue();
  const unit = d0.units.find((u) => u.id === unitId);
  // An ordinary member's row (has the "Aktif" checkbox) so the ahli aktif toggle can be tested.
  const firstRow = page.locator('.pajsk-grid tbody tr').filter({ has: page.locator('input[type=checkbox]') }).first();
  const name = (await firstRow.locator('td').first().textContent()).trim();
  const student = d0.students.find((s) => s.name === name);
  const k = page.getByLabel(`komitmen ${name}`);
  const s = page.getByLabel(`sumbangan ${name}`);
  await k.fill('99');
  assert(await k.evaluate((el) => el.classList.contains('bad')), 'out-of-range mark highlighted');
  await page.getByRole('button', { name: /^Simpan/ }).click();
  await page.waitForSelector('text=Semak markah');
  assert(!(await db()).pajskAssessments.some((a) => a.studentId === student.id && a.komitmen === 99), 'invalid mark not saved');

  await k.fill('');
  await s.fill('');
  const aktif = page.getByLabel(`Ahli aktif ${name}`);
  if (await aktif.isChecked()) await aktif.uncheck();
  const autoTotal = Number(await firstRow.locator('td').last().textContent());
  assert(Number(await firstRow.locator('td').nth(4).textContent()) === 2, 'ordinary member scores 2 (ahli berdaftar)');
  await k.fill('8');
  await s.fill('3'); // the demo seed never produces sumbangan 3, so the row is always dirty
  assert(Math.abs(Number(await firstRow.locator('td').last().textContent()) - (autoTotal + 11)) < 0.011, 'row total updates live while typing');
  await aktif.check();
  assert(Number(await firstRow.locator('td').nth(4).textContent()) === 4, 'ahli aktif raises jawatan to 4 live');
  await page.getByText('Panduan KPM: komitmen').click();
  assert(await page.getByText('Menunjukkan kepimpinan — 3').isVisible(), 'KPM komitmen guidance shown');
  await page.getByRole('button', { name: /^Simpan \(\d+\)/ }).click();
  await page.waitForSelector('text=murid disimpan');
  const saved = (await db()).pajskAssessments.find((a) => a.studentId === student.id && a.component === unit.component);
  assert(saved && saved.komitmen === 8 && saved.sumbangan === 3 && saved.aktif === true, 'assessment (with ahli aktif) persisted for the right component');
  assert(await page.getByRole('button', { name: /^Simpan/ }).isDisabled(), 'nothing dirty after save');
  await page.screenshot({ path: OUT + 'pajsk-unit.png', fullPage: false });

  await tab('Ekstra kurikulum');
  assert(await page.locator('select[aria-label^="Elemen ekstra"]').first().isDisabled(), 'teacher sees ekstra kurikulum read-only');
  await tab('Rubrik (lihat)');
  assert(await page.getByRole('button', { name: /Sahkan rubrik/ }).count() === 0, 'teacher cannot confirm the rubric');
  assert(await page.locator('.input.mark').first().isDisabled(), 'rubric inputs read-only for teacher');
  await logout();

  // ---- Admin: confirm, edit → unconfirmed, re-confirm
  await page.getByText('Masuk sebagai Setiausaha').click();
  await page.waitForSelector('text=Dashboard');
  await page.goto(base + '#/pajsk?tab=rubrik');
  await page.waitForSelector('text=jadual lalai');
  const confirmBtn = page.getByRole('button', { name: 'Sahkan rubrik 2026' });
  assert(await confirmBtn.isDisabled(), 'confirm disabled until the reviewer ticks the declaration');
  await page.getByLabel('Markah ahli biasa').fill('15');
  await page.waitForSelector('text=Markah ahli biasa melebihi maksimum');
  assert(await page.getByRole('button', { name: 'Simpan draf' }).isDisabled(), 'invalid rubric cannot be saved');
  await page.getByLabel('Markah ahli biasa').fill('3');
  await page.getByText('Saya telah menyemak jadual ini').click();
  await confirmBtn.click();
  await page.waitForSelector('text=Markah murid kini rasmi');
  assert(await page.getByText('Markah ini masih DRAF').count() === 0, 'draft banner gone after confirmation');
  let row = (await db()).pajskRubrics.find((r) => r.year === 2026);
  assert(row.confirmedAt && row.rubric.version === 2 && row.rubric.memberMarks === 3, 'confirmed rubric stored with the edit');
  await page.screenshot({ path: OUT + 'pajsk-rubric.png', fullPage: true });

  await page.getByLabel('Penglibatan I negeri').fill('15');
  await page.getByRole('button', { name: 'Simpan draf' }).click();
  await page.waitForSelector('text=Draf rubrik disimpan');
  await page.waitForSelector('text=Markah ini masih DRAF');
  row = (await db()).pajskRubrics.find((r) => r.year === 2026);
  assert(!row.confirmedAt && row.rubric.involvement.negeri[0] === 15, 'editing clears the confirmation');

  // Slips while unconfirmed carry the DRAF watermark
  await page.goto(base + `#/pajsk/cetak?murid=${student.id}`);
  await page.waitForSelector('.pajsk-slip');
  assert(await page.locator('.pajsk-slip .watermark').count() === 1, 'unconfirmed slip watermarked DRAF');

  await page.goto(base + '#/pajsk?tab=rubrik');
  await page.getByRole('button', { name: 'Set semula ke lalai' }).click();
  await page.getByText('Saya telah menyemak jadual ini').click();
  await page.getByRole('button', { name: 'Sahkan rubrik 2026' }).click();
  await page.waitForFunction(() => {
    const d = JSON.parse(localStorage.getItem('kokohub-demo-v1'));
    return (d.pajskRubrics || []).some((r) => r.year === 2026 && r.confirmedAt);
  }, null, { timeout: 5000 }).catch(() => {});
  row = (await db()).pajskRubrics.find((r) => r.year === 2026);
  assert(row.confirmedAt && row.rubric.involvement.negeri[0] === 14, 'reset to KPM defaults and re-confirmed');

  // ---- Pro gating: a basic-plan school keeps marks but loses confirmation and clean slips
  const setPlan = (plan) => page.evaluate((plan) => {
    const d = JSON.parse(localStorage.getItem('kokohub-demo-v1'));
    d.school.plan = plan;
    localStorage.setItem('kokohub-demo-v1', JSON.stringify(d));
  }, plan);
  await setPlan('basic');
  await page.goto(base + '#/');
  await page.reload();
  await page.goto(base + '#/pajsk?tab=rubrik');
  await page.waitForSelector('text=slip rasmi tanpa tanda DRAF tersedia dalam');
  assert(await page.getByRole('button', { name: 'Sahkan rubrik 2026' }).isDisabled(), 'basic plan: confirm button disabled');
  assert(await page.locator('a[href="#/langganan"]').count() >= 1, 'basic plan: upsell links to Langganan');
  await page.goto(base + `#/pajsk/cetak?murid=${student.id}`);
  await page.waitForSelector('.pajsk-slip');
  assert(await page.locator('.pajsk-slip .watermark').count() === 1, 'basic plan: confirmed rubric still prints DRAF');
  await page.goto(base + '#/pajsk?tab=peluang');
  await page.waitForSelector('text=Senarai murid dan tindakan tersedia dalam Pelan Pro');
  assert(await page.locator('.upgrade-table').count() === 0, 'basic plan: peluang naik gred shows counts only, no list');
  await page.goto(base + '#/langganan');
  await page.waitForSelector('text=Pro · 1 tahun');
  assert(await page.getByText('Pelan Asas', { exact: true }).count() >= 1, 'Langganan shows current plan as Pelan Asas');
  await page.screenshot({ path: OUT + 'pajsk-pro-plans.png', fullPage: true });
  await setPlan('trial');
  await page.reload();

  // ---- Ekstra kurikulum (staff)
  await page.goto(base + '#/pajsk?tab=ekstra');
  await page.getByLabel('Pilih kelas').selectOption(student.className);
  const exStudent = (await db()).students.filter((x) => x.className === student.className && x.status === 'aktif')
    .sort((a, b) => a.name.localeCompare(b.name))
    .find((x) => !(d0.pajskExtras ?? []).some((e) => e.studentId === x.id));
  await page.getByLabel(`Elemen ekstra ${exStudent.name}`).selectOption('perkhidmatan');
  await page.getByLabel(`Markah ekstra ${exStudent.name}`).fill('15');
  await page.getByRole('button', { name: /^Simpan \(\d+\)/ }).click();
  await page.waitForSelector('text=markah 0–10');
  await page.getByLabel(`Markah ekstra ${exStudent.name}`).fill('7');
  await page.getByLabel(`Catatan ekstra ${exStudent.name}`).fill('Pengawas sekolah');
  await page.getByRole('button', { name: /^Simpan \(\d+\)/ }).click();
  await page.waitForSelector('text=Ekstra kurikulum 1 murid disimpan');
  const ex = (await db()).pajskExtras.find((e) => e.studentId === exStudent.id);
  assert(ex && ex.element === 'perkhidmatan' && ex.marks === 7 && ex.note === 'Pengawas sekolah', 'ekstra kurikulum saved');
  await page.screenshot({ path: OUT + 'pajsk-ekstra.png', fullPage: false });

  // ---- Results: consistency, filter, CSV
  await tab('Markah murid');
  await page.waitForSelector('.pajsk-table tbody tr');
  const sample = await page.locator('.pajsk-table tbody tr').evaluateAll((trs) => trs.slice(0, 40).map((tr) => {
    const t = [...tr.querySelectorAll('td')].map((td) => td.textContent.trim());
    const avg110 = Number((tr.querySelectorAll('td')[5].getAttribute('title') || '').replace(/[^\d.]/g, ' ').trim().split(/\s+/)[0]);
    return { avg110, conv: Number(t[5]), extra: t[6] === '–' ? 0 : Number(t[6]), final: Number(t[7]), grade: t[8] };
  }));
  assert(sample.every((x) => Math.abs(x.conv - Math.round((x.avg110 / 110) * 10000) / 100) < 0.011), 'purata /100 = purata ÷ 110 × 100 on every row');
  assert(sample.every((x) => Math.abs(x.final - Math.min(100, Math.round((x.conv + x.extra) * 100) / 100)) < 0.011), 'markah = purata /100 + ekstra (max 100)');
  assert(sample.some((x) => x.extra > 0), 'some students carry ekstra kurikulum');
  const band = (f) => (f >= 80 ? 'A' : f >= 60 ? 'B' : f >= 40 ? 'C' : f >= 20 ? 'D' : 'E');
  assert(sample.every((x) => x.grade === 'TL' || x.grade === band(x.final)), 'grades follow the A80/B60/C40/D20 bands');
  await page.screenshot({ path: OUT + 'pajsk-results.png', fullPage: false });

  await page.getByLabel('Tapis kelas').selectOption(student.className);
  const classCount = (await db()).students.filter((x) => x.className === student.className && x.status === 'aktif').length;
  assert(await page.locator('.pajsk-table tbody tr').count() === classCount, `class filter shows ${classCount} students`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Eksport rumusan' }).click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  assert(csv.length === classCount + 1 && csv[0].includes('Markah akhir (/100)') && csv[0].includes('Ekstra kurikulum') && csv[0].includes('PBB Kehadiran'), 'CSV has header + one row per student');

  // SPPB keying sheet: one row per student × SPPB tab, SPPB field order.
  const parseCsv = (text) => {
    const out = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); out.push(row); row = []; cell = ''; } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out;
  };
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Eksport SPPB' }).click()]);
  assert(dl2.suggestedFilename().startsWith('sppb-pajsk-2026-'), 'SPPB file named per class: ' + dl2.suggestedFilename());
  const sppb = parseCsv(fs.readFileSync(await dl2.path(), 'utf8').replace(/^\uFEFF/, '').trim());
  const H = sppb[0];
  assert(H.slice(0, 7).join('|') === 'Kelas|Nama murid|No. KP / MyKid|Tab SPPB|Unit / elemen|Jawatan|Markah jawatan', 'SPPB header in SPPB field order');
  const body = sppb.slice(1);
  assert(body.every((r) => r.length === H.length && r[0] === student.className), 'every SPPB row has all columns and the chosen class');
  const classNames = new Set((await db()).students.filter((x) => x.className === student.className && x.status === 'aktif').map((x) => x.name));
  assert(new Set(body.map((r) => r[1])).size === classNames.size && body.every((r) => classNames.has(r[1])), 'every student of the class appears');
  const TABS = ['Kelab dan Persatuan', 'Badan Beruniform', 'Sukan dan Permainan', 'Ekstra Kurikulum', ''];
  assert(body.every((r) => TABS.includes(r[3])), 'only SPPB tab names used');
  assert(body.some((r) => /^\d{6}-\d{2}-\d{4}$/.test(r[2])), 'staff export carries IC numbers as 6-2-4 text');
  const comp = body.filter((r) => r[3] && r[3] !== 'Ekstra Kurikulum');
  const sum = (r) => [6, 9, 10, 11, 13, 15].reduce((s, i) => s + Number(r[i] || 0), 0);
  assert(comp.every((r) => Math.abs(sum(r) - Number(r[H.indexOf('Jumlah')])) < 0.011), 'Jumlah = sum of the six element marks on every row');
  assert(comp.every((r) => r[H.indexOf('Semakan')] === 'Sedia' || r[H.indexOf('Semakan')].startsWith('Semak:')), 'every row says ready or what to check');

  // ---- Class slips: 2 per A4, nothing overflows
  await page.getByRole('link', { name: `Cetak slip ${student.className}` }).click();
  await page.waitForSelector('.pajsk-slip');
  assert(await page.locator('.pajsk-slip').count() === classCount, 'one slip per student');
  assert(await page.locator('.sheet.pajsk-sheet').count() === Math.ceil(classCount / 2), 'two slips per A4 sheet');
  assert(await page.locator('.pajsk-slip .watermark').count() === 0, 'confirmed rubric: no DRAF watermark');
  // Must fit whatever sans-serif the school's computer has: system-ui differs per OS
  // (Segoe UI, Roboto, SF, Inter, DejaVu Sans), so check the widest common ones too.
  for (const font of [null, 'DejaVu Sans', 'Liberation Sans', 'Arial']) {
    const fit = await page.evaluate((f) => {
      if (f) document.documentElement.style.setProperty('--font', `'${f}', sans-serif`);
      else document.documentElement.style.removeProperty('--font');
      // Spare height: what the signature block's auto top margin absorbs (negative = clipped).
      return [...document.querySelectorAll('.pajsk-slip')].map((e) => {
        const sign = e.querySelector('.slip-sign');
        const gap = parseFloat(getComputedStyle(e).rowGap) || 0;
        const spare = sign.getBoundingClientRect().top - sign.previousElementSibling.getBoundingClientRect().bottom - gap;
        return e.scrollHeight > e.clientHeight + 1 ? -(e.scrollHeight - e.clientHeight) : spare;
      });
    }, font);
    const spare = Math.min(...fit);
    assert(spare >= 6, `slip fits its half page with room to spare in ${font ?? 'the default font'} (${spare.toFixed(1)} px)`);
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('--font'));
  const hs = await page.locator('.sheet.pajsk-sheet').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  assert(hs.every((h) => h <= 1124), 'sheets are A4 height');
  await page.locator('.sheet.pajsk-sheet').first().screenshot({ path: OUT + 'pajsk-slip.png' });

  // ---- Profile shortcut
  await page.goto(base + `#/profil-murid?id=${student.id}`);
  await page.getByRole('link', { name: 'Slip PAJSK' }).click();
  await page.waitForSelector('.pajsk-slip');
  assert(await page.locator('.pajsk-slip').count() === 1, 'profile opens a single-student slip');
  const slipText = await page.locator('.pajsk-slip').textContent();
  assert(slipText.includes(student.name) && /Gred[A-E]/.test(slipText.replace(/\s/g, '')), 'slip shows name and grade');

  // ---- Peluang naik gred: list is consistent, and applying one suggested action really lifts the grade
  await page.goto(base + '#/pajsk?tab=peluang');
  await page.waitForSelector('.upgrade-table tbody tr');
  const up = await page.locator('.upgrade-table tbody tr').evaluateAll((trs) => trs.map((tr) => {
    const td = [...tr.querySelectorAll('td')];
    return {
      name: td[0].textContent.trim(), final: Number(td[2].textContent), grades: td[3].textContent.replace(/\s/g, '').split('→'),
      gap: Number(td[4].textContent.replace('+', '')), actions: [...td[5].querySelectorAll('li.ok')].map((li) => li.textContent.trim()),
    };
  }));
  assert(up.length > 0 && up.every((x, i) => i === 0 || up[i - 1].gap <= x.gap), `list sorted closest first (${up.length} students)`);
  const minOf = { A: 80, B: 60, C: 40, D: 20 };
  assert(up.every((x) => Math.abs(x.final + x.gap - minOf[x.grades[1]]) < 0.011), 'markah + perlu = minimum of the next grade');
  await page.screenshot({ path: OUT + 'pajsk-peluang.png', fullPage: false });
  const aktifRe = /^Tanda ahli aktif \((.+)\)$/;
  const pickA = up.find((x) => x.actions.some((a) => aktifRe.test(a)));
  assert(pickA, 'some student rises by being marked ahli aktif: ' + (pickA && pickA.name));
  const unitsA = pickA.actions.map((a) => a.match(aktifRe)).find(Boolean)[1].split(', ');
  const stA = (await db()).students.find((x) => x.name === pickA.name);
  await tab('Penilaian unit');
  for (const uname of unitsA) {
    const u = (await db()).units.find((x) => x.name === uname);
    await page.getByLabel('Pilih unit').selectOption(u.id);
    await page.getByLabel(`Ahli aktif ${pickA.name}`).check();
    await page.getByRole('button', { name: /^Simpan \(\d+\)/ }).click();
    await page.waitForFunction(([sid, comp]) => (JSON.parse(localStorage.getItem('kokohub-demo-v1')).pajskAssessments || [])
      .some((a) => a.studentId === sid && a.component === comp && a.aktif), [stA.id, u.component], { timeout: 5000 });
  }
  await tab('Markah murid');
  await page.getByLabel('Cari nama murid').fill(pickA.name);
  const after = await page.locator('.pajsk-table tbody tr').first().locator('td').evaluateAll((td) => [td[7].textContent.trim(), td[8].textContent.trim()]);
  assert(after[1] === pickA.grades[1], `after ticking ahli aktif, ${pickA.name} moves ${pickA.grades[0]} → ${after[1]} (${pickA.final} → ${after[0]})`);

  // ---- OPR: jenis penglibatan per student
  const prog = (await db()).programs.find((p) => p.name.includes('BOLA JARING'));
  await page.goto(base + `#/opr/${prog.id}/edit`);
  await page.getByText('Jenis penglibatan PAJSK').click();
  const placedIds = new Set(prog.achievements.flatMap((a) => a.studentIds));
  const free = prog.participantIds.find((sid) => !placedIds.has(sid) && !(prog.involvement || {})[sid]);
  const freeName = (await db()).students.find((x) => x.id === free).name;
  await page.getByLabel(`Jenis penglibatan ${freeName}`).selectOption('3');
  const placedName = (await db()).students.find((x) => placedIds.has(x.id)).name;
  assert(await page.getByLabel(`Jenis penglibatan ${placedName}`).isDisabled(), 'placed student locked to jenis I');
  await page.getByRole('button', { name: 'Simpan & jana OPR' }).click();
  await page.waitForSelector('text=OPR disimpan');
  await page.waitForFunction((id) => {
    const d = JSON.parse(localStorage.getItem('kokohub-demo-v1'));
    return d.programs.find((p) => p.id === id).involvement;
  }, prog.id, { timeout: 5000 }).catch(() => {});
  const prog2 = (await db()).programs.find((p) => p.id === prog.id);
  assert(prog2.involvement && prog2.involvement[free] === 3, 'jenis penglibatan III saved on the OPR');

  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
