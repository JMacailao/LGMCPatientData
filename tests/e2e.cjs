const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const URL_ = 'http://127.0.0.1:4173/';
const shots = process.env.SHOTS;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, deviceScaleFactor: shots ? 2 : 1, acceptDownloads: true });
  await ctx.route(/googleapis\.com/, async (r) => {
    const u = new URL(r.request().url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
    const x = await fetch(URL_ + u.pathname.slice(1), { method: 'POST', body: r.request().postData() });
    return r.fulfill({ status: x.status, headers: { ...cors, 'content-type': 'application/json' }, body: await x.text() });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push(m.text()); });
  const ok = (t) => console.log('ok: ' + t);
  const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` });
  const see = (t) => page.getByText(t).first().waitFor();
  const btn = (n) => page.getByRole('button', { name: n, exact: true });
  const main = page.getByRole('main');
  const login = async (email, pass) => { await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(pass); await btn('Log in').click(); };
  const add = async (last, first, birthDate, extra = {}) => {
    await page.getByRole('link', { name: 'New patient' }).click();
    await page.getByLabel('Last name').fill(last); await page.getByLabel('First name').fill(first);
    if (birthDate) await page.getByLabel('Birth date').fill(birthDate);
    for (const [k, v] of Object.entries(extra)) await page.getByLabel(k).fill(v);
  };
  try {
    await page.goto(URL_);
    await login('ana@test.local', 'wrong'); await see('Email or password is incorrect.'); await shot('login'); ok('wrong password refused');
    await login('new@test.local', 'test-pass'); await see('Waiting for approval'); await see('uid-new');
    await btn('Log out').click(); ok('login not on staff list sees no data');
    await login('ana@test.local', 'test-pass'); await see('No patients yet.'); ok('staff login');

    await add('Santos', 'Maria', '1990-05-31', { Phone: '0917 555 0101' });
    await see('No existing patient has this name.');
    await btn('Add patient').click(); await main.getByRole('heading', { name: 'Santos, Maria' }).waitFor(); await see('May 31, 1990'); ok('patient added');
    const kept = (await main.innerText()).match(/LP-\d+/)[0];
    await add('Dela Cruz', 'Juan', '1975-11-02'); await btn('Add patient').click(); await main.getByRole('heading', { name: 'Dela Cruz, Juan' }).waitFor();

    await add('santos', 'maria', '1990-05-31', { Address: 'Purok 4, Mabini Street' });
    await see('This patient may already have a record'); await see('Same name and birth date'); await shot('duplicate'); ok('existing name shown while typing');
    await btn('Add patient').click(); await see(/Not added\. A patient with this name/); ok('duplicate stopped');
    await btn('Add as a different person').click(); await see('Possible double record'); ok('can continue on purpose');

    const up = (files) => page.locator('#pick').setInputFiles(files);
    await page.getByLabel('Type of file').selectOption('Lab result');
    await up([{ name: 'cbc.pdf', mimeType: 'application/pdf', buffer: PDF }, { name: 'virus.html', mimeType: 'text/html', buffer: Buffer.from('<script>1</script>') }]);
    await see('virus.html is not a PDF or picture.'); await main.getByText('cbc.pdf', { exact: true }).waitFor(); ok('PDF uploaded, other types refused');
    await page.getByLabel('Type of file').selectOption('ID');
    await up([{ name: '<img src=x onerror=alert(1)>.png', mimeType: 'image/png', buffer: PNG }]);
    await main.getByText('<img src=x onerror=alert(1)>.png', { exact: true }).waitFor(); ok('odd file name shown as plain text');
    await page.getByRole('button', { name: /^Preview <img/ }).click();
    await page.waitForFunction(() => document.querySelector('dialog img')?.naturalWidth === 1); await btn('Close').click(); ok('picture preview');
    await page.getByRole('button', { name: 'Preview cbc.pdf' }).click();
    await page.locator('dialog').waitFor(); await btn('Close').click(); ok('PDF preview opens');
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download cbc.pdf' }).click()]);
    assert.equal(d.suggestedFilename(), 'cbc.pdf'); assert.deepEqual(fs.readFileSync(await d.path()), PDF); ok('download matches upload');
    await page.getByRole('button', { name: /^Delete <img/ }).click(); await btn('Cancel').click();
    await page.getByRole('button', { name: /^Delete <img/ }).click(); await btn('Delete file').click(); await see('File deleted');
    await page.waitForFunction(() => document.querySelectorAll('main button[aria-label^=Preview]').length === 1 && !document.querySelector('dialog')); ok('delete asks first, then deletes');
    await shot('patient');

    await page.getByRole('link', { name: 'Compare and merge' }).click();
    await see('Choose the record to keep.'); assert.ok(await btn('Merge records').isDisabled());
    await page.getByLabel(new RegExp('Keep ' + kept)).check(); await see(new RegExp(kept + ' stays')); await shot('merge');
    await btn('Merge records').click(); await page.locator('dialog').getByRole('button', { name: 'Merge records' }).click();
    await see('Records merged'); await main.getByText('cbc.pdf', { exact: true }).waitFor(); await main.getByText('Purok 4, Mabini Street').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('aside a.row').length === 2); ok('merge moves files and leaves one record');
    await page.getByText('History', { exact: true }).click(); await see(new RegExp('Merged LP-\\d+ into ' + kept)); ok('history records the merge');

    await page.getByRole('link', { name: 'Edit', exact: true }).click(); await page.getByLabel('Phone').fill('0918 000 2222');
    await btn('Save changes').click(); await main.getByText('0918 000 2222').waitFor(); ok('edit saved');
    await page.getByLabel('Find a patient').fill('dela cruz'); await page.waitForFunction(() => document.querySelectorAll('aside a.row').length === 1); ok('search');
    await page.getByLabel('Find a patient').fill('nobody here'); await see(/No patient matches/);

    await page.setViewportSize({ width: 390, height: 844 }); await page.getByLabel('Phone').count();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot('phone'); ok('fits a phone screen');
    await btn('Log out').click(); await page.getByLabel('Password').waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes('Santos')); ok('logout clears patient data');
    assert.deepEqual(errors, []); ok('no browser errors');
  } catch (e) {
    console.log('FAILED: ' + e.message.split('\n').slice(0, 6).join('\n')); console.log(errors.join('\n'));
    console.log((await page.locator('body').innerText()).slice(0, 900)); process.exitCode = 1;
  } finally { await browser.close(); }
})();
