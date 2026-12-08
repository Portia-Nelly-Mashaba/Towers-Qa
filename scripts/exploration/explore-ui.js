// Exploratory UI session used for Task 1. Drives the page, records console output, page errors
// and API traffic, and saves screenshots to evidence/ui. Run against a fresh database:
//   node scripts/exploration/explore-ui.js . http://localhost:3000
const path = require('path');
const fs = require('fs');
const [repo, BASE] = process.argv.slice(2);
const { chromium } = require(path.join(repo, 'node_modules', '@playwright/test'));

const shots = path.join(repo, 'evidence', 'ui');
fs.mkdirSync(shots, { recursive: true });
const out = [];
const log = (...a) => { const s = a.join(' '); out.push(s); console.log(s); };
const trim = s => (s.length > 400 ? s.slice(0, 400) + '…' : s);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  log(`# UI exploration log`);
  log(`# Target: ${BASE} (fresh database)   Browser: Chromium ${browser.version()} via Playwright, headless   Run at: ${new Date().toISOString()}`);

  page.on('console', m => log(`  [console.${m.type()}] ${m.text()}  (${m.location().url.replace(BASE, '') || 'page'})`));
  page.on('pageerror', e => log(`  [pageerror] ${e.message}`));
  page.on('dialog', async d => { log(`  [dialog:${d.type()}] "${d.message()}"`); await d.dismiss(); });

  const isList = r => new URL(r.url()).pathname === '/api/towers' && r.request().method() === 'GET';
  const isCreate = r => new URL(r.url()).pathname === '/api/towers' && r.request().method() === 'POST';
  const show = async r => {
    const q = r.request();
    log(`  [network] ${q.method()} ${r.url().replace(BASE, '')}${q.postData() ? '  body=' + q.postData() : ''}  ->  ${r.status()} ${trim(await r.text())}`);
  };
  // Click and wait until the list has been re-rendered from the response it triggers.
  const clickAndLoad = async sel => {
    const [resp] = await Promise.all([page.waitForResponse(isList), page.click(sel)]);
    await resp.finished(); await page.waitForTimeout(100); await show(resp);
  };
  const submit = async () => {
    const [post, list] = await Promise.all([page.waitForResponse(isCreate), page.waitForResponse(isList), page.click('button[type=submit]')]);
    await list.finished(); await page.waitForTimeout(100); await show(post); await show(list);
  };
  const rows = () => page.locator('#grid tbody tr').evaluateAll(trs => trs.map(tr => [...tr.cells].map(c => c.textContent).join(' | ')));
  const col = n => page.locator(`#grid tbody td:nth-child(${n})`).allTextContents();
  const shot = async name => { await page.screenshot({ path: path.join(shots, name), fullPage: true }); log(`  screenshot: evidence/ui/${name}`); };

  log('\n## U1 Initial load');
  const [first] = await Promise.all([page.waitForResponse(isList), page.goto(BASE)]);
  await first.finished(); await page.waitForTimeout(100); await show(first);
  log('  rows:', JSON.stringify(await rows()));
  await shot('u1-initial-load.png');

  log('\n## U2 Sort by Height (desc)');
  await page.click('#sortHeight');
  log('  heights after sort:', JSON.stringify(await col(3)), '  expected: ["120","100","80"]');
  await shot('u2-sort-by-height.png');

  log('\n## U3 Show Active Only');
  await clickAndLoad('#filterActive');
  log('  statuses shown:', JSON.stringify(await col(4)), '  expected: no "inactive"');
  await shot('u3-show-active-only.png');

  log('\n## U4 Add a tower whose name already exists (Alpha)');
  await clickAndLoad('#refresh');
  const before = (await rows()).length;
  await page.fill('#name', 'Alpha'); await page.fill('#height', '50');
  await submit();
  log(`  message shown: "${await page.textContent('#msg')}"   rows before=${before} after=${(await rows()).length}`);
  await shot('u4-duplicate-shows-added.png');

  log('\n## U5 Submit the form with name and height left empty');
  await page.fill('#name', ''); await page.fill('#height', '');
  await submit();
  log(`  message shown: "${await page.textContent('#msg')}"   last row: ${JSON.stringify((await rows()).at(-1))}`);
  await shot('u5-empty-form-saved.png');
  log('  submitting the empty form a second time:');
  await submit();
  log(`  message shown: "${await page.textContent('#msg')}"   rows=${(await rows()).length}`);

  log('\n## U6 Height field accepts negative and decimal values');
  await page.fill('#name', 'NegativeFromUI'); await page.fill('#height', '-15'); await submit();
  log('  last row:', JSON.stringify((await rows()).at(-1)));
  await page.fill('#name', 'DecimalFromUI'); await page.fill('#height', '0.5');
  let posted = false; const onReq = r => { if (r.method() === 'POST') posted = true; };
  page.on('request', onReq); await page.click('button[type=submit]'); await page.waitForTimeout(1000); page.off('request', onReq);
  log(`  height 0.5: POST sent=${posted}; browser validation message: "${await page.$eval('#height', el => el.validationMessage)}"`);
  await page.fill('#height', '');

  log('\n## U7 Active filter is dropped after adding a tower');
  await clickAndLoad('#filterActive');
  await page.fill('#name', 'Echo'); await page.fill('#height', '70'); await page.selectOption('#status', 'inactive');
  await submit();
  log('  -> the reload after submit requests /api/towers without ?status=active');
  log(`  form after submit: name="${await page.inputValue('#name')}" height="${await page.inputValue('#height')}" (not cleared)`);

  log('\n## U8 Name containing HTML (stored XSS)');
  await page.fill('#name', '<img src=x onerror=alert(document.domain)>'); await page.fill('#height', '10');
  await page.selectOption('#status', 'active');
  await submit();
  log('  name cell innerHTML:', JSON.stringify(await page.locator('#grid tbody tr:last-child td:nth-child(2)').innerHTML()));
  log('  reload the page (any user opening the page):');
  const [again] = await Promise.all([page.waitForResponse(isList), page.reload()]);
  await again.finished(); await page.waitForTimeout(300);
  await shot('u8-stored-xss.png');

  log('\n## U9 List request fails (500 simulated with page.route)');
  await page.route('**/api/towers', r => r.request().method() === 'GET'
    ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"unexpected"}' })
    : r.continue());
  const rowsBefore = (await rows()).length;
  await clickAndLoad('#refresh');
  log(`  rows before=${rowsBefore} after=${(await rows()).length}   message shown: "${await page.textContent('#msg')}"`);
  await shot('u9-list-error-empties-table.png');
  await page.unroute('**/api/towers');

  await browser.close();
  fs.writeFileSync(path.join(repo, 'evidence', 'ui-exploration.log'), out.join('\n') + '\n');
})().catch(e => { console.error(e); process.exit(1); });
