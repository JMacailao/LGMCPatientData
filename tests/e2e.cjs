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
  // Imitation Google Drive
  const drive = new Map(); let driveUser = 'someone@else.local', uploads = 0;
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript',
    body: "window.google={accounts:{oauth2:{initTokenClient:(o)=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'g'}))})}}}" }));
  await ctx.route('https://www.googleapis.com/**', async (r) => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'location' };
    const send = (o, extra) => r.fulfill({ status: 200, headers: { ...cors, ...extra, 'content-type': 'application/json' }, body: JSON.stringify(o) });
    if (m === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
    if (q.headers().authorization !== 'Bearer g') return r.fulfill({ status: 401, headers: cors, body: '{}' });
    if (u.pathname.endsWith('/about')) return send({ user: { emailAddress: driveUser } });
    if (m === 'GET') return send({ files: [...drive.values()] });
    if (m === 'PUT') { drive.get(u.searchParams.get('up')).body = q.postDataBuffer(); uploads++; return send({ id: u.searchParams.get('up') }); }
    const id = m === 'PATCH' ? u.pathname.split('/').pop() : 'd' + (drive.size + 1);
    drive.set(id, { ...drive.get(id), ...q.postDataJSON(), id });
    if (u.searchParams.get('addParents')) drive.get(id).parents = [u.searchParams.get('addParents')];
    return send({ id }, u.pathname.startsWith('/upload') ? { location: 'https://www.googleapis.com/upload/x?up=' + id } : {});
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
    await page.getByRole('link', { name: 'New patient' }).first().click();
    await page.getByLabel('Last name').fill(last); await page.getByLabel('First name').fill(first);
    if (birthDate) await page.getByLabel('Birth date').fill(birthDate);
    for (const [k, v] of Object.entries(extra)) await page.getByLabel(k).fill(v);
  };
  try {
    await page.goto(URL_);
    await login('ana@test.local', 'wrong'); await see('Email or password is incorrect.'); await shot('login'); ok('wrong password refused');
    await login('ana@test.local', 'test-pass'); await see('What is your name?');
    await page.getByLabel('Full name').fill('Ana Reyes'); await btn('Continue').click();
    await see('You are the administrator'); await see('No patients yet.'); ok('first login becomes admin');
    await btn('Log out').click();
    const signUp = async (name, email) => { await btn('Create an account').click(); await page.getByLabel('Full name').fill(name);
      await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill('test-pass'); await btn('Create account').click(); };
    await signUp('Copy', 'ana@test.local'); await see('This email already has an account.'); await btn('Back to login').click();
    await signUp('Ben Cruz', 'new@test.local'); await see('Waiting for approval'); await see('Confirm your email'); await shot('waiting');
    await btn('Check again').click(); await see('Waiting for approval'); assert.equal(await page.getByLabel('Search patients').count(), 0);
    await btn('Log out').click(); ok('new account waits and sees no data');
    await login('ana@test.local', 'test-pass'); await page.getByRole('link', { name: 'Staff (1 waiting)' }).click();
    await see('Email not confirmed yet'); await shot('staff');
    await btn('Approve: Ben Cruz').click(); await page.locator('dialog').getByRole('button', { name: 'Approve' }).click();
    await btn('Remove access: Ben Cruz').waitFor(); await btn('Log out').click(); ok('admin approves');
    await login('new@test.local', 'test-pass'); await see('No patients yet.');
    assert.equal(await page.getByRole('link', { name: /^Staff/ }).count(), 0); await btn('Log out').click(); ok('approved staff get in, without the Staff page');
    await login('ana@test.local', 'test-pass'); await page.getByRole('link', { name: 'Staff', exact: true }).click();
    await btn('Remove access: Ben Cruz').click(); await page.locator('dialog').getByRole('button', { name: 'Remove access' }).click();
    await btn('Give access: Ben Cruz').waitFor(); await btn('Log out').click();
    await login('new@test.local', 'test-pass'); await see('does not have access'); await btn('Log out').click(); ok('removed staff are kept out');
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

    const google = async () => { await btn('Continue with Google').click(); };
    await btn('Save to Google Drive').click(); await google(); await see(/Nothing was saved\. You chose someone@else\.local/);
    assert.equal(drive.size, 0); await btn('Close').click(); ok('wrong Google account refused, nothing sent');
    driveUser = 'clinic@test.local';
    await btn('Save to Google Drive').click(); await google(); await see('Saved to Google Drive.'); await shot('drive'); await btn('Close').click();
    const inDrive = (n) => [...drive.values()].find((f) => f.name === n);
    assert.deepEqual(inDrive('Lab result - cbc.pdf').body, PDF);
    assert.match(inDrive('Patient details.txt').body.toString(), /Address: Purok 4, Mabini Street/);
    assert.equal(drive.get(inDrive('Lab result - cbc.pdf').parents[0]).appProperties.lgmc.split(':')[0], 'patient'); ok('one patient saved to Drive');

    await page.getByRole('link', { name: 'Compare and merge' }).click();
    await see('Choose the record to keep.'); assert.ok(await btn('Merge records').isDisabled());
    await page.getByLabel(new RegExp('Keep ' + kept)).check(); await see(new RegExp(kept + ' stays')); await shot('merge');
    await btn('Merge records').click(); await page.locator('dialog').getByRole('button', { name: 'Merge records' }).click();
    await see('Records merged'); await main.getByText('cbc.pdf', { exact: true }).waitFor(); await main.getByText('Purok 4, Mabini Street').waitFor();
    ok('merge moves files and leaves one record');
    await page.getByText('History', { exact: true }).click(); await see(new RegExp('Merged LP-\\d+ into ' + kept)); ok('history records the merge');
    await see(/Copied to Google Drive \(clinic@test\.local\), 1 file/); ok('history records the Drive copy');
    const before = uploads;
    await btn('Back up all to Google Drive').click(); await google(); await see('Backup finished. 2 patients saved.'); await btn('Close').click();
    assert.equal(uploads - before, 3); // the list and two detail sheets; the PDF is not sent twice
    assert.match(inDrive('Patient list.csv').body.toString(), /"Dela Cruz","Juan"/);
    assert.ok(drive.get(inDrive('Lab result - cbc.pdf').parents[0]).name.startsWith(kept)); ok('full backup skips saved files and follows merges');

    await page.getByRole('link', { name: 'Edit', exact: true }).click(); await page.getByLabel('Phone').fill('0918 000 2222');
    await btn('Save changes').click(); await main.getByText('0918 000 2222').waitFor(); ok('edit saved');
    await page.keyboard.press('f'); const find = page.getByLabel('Search patients'); await find.waitFor();
    const cards = (n) => page.waitForFunction((k) => document.querySelectorAll('a.row').length === k, n);
    await cards(2); await see('Recent activity'); await see('New files, last 30 days'); await page.waitForFunction(() => document.activeElement.id === 'search');
    await shot('home'); ok('home page lists patients, F jumps to search');
    await page.getByLabel('Show as list').click(); await page.locator('ul.divide-y a.row').first().waitFor(); await shot('list'); await page.getByLabel('Show as cards').click(); ok('list and card layouts');
    await find.fill('dela cruz'); await cards(1); ok('search');
    await find.fill('nobody here'); await see(/No patient matches/); await find.fill(''); await cards(2);

    await page.setViewportSize({ width: 390, height: 844 }); await shot('phone-home');
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth);
    assert.ok(await fits()); await page.locator('a.row', { hasText: kept }).click(); await main.getByText('0918 000 2222').waitFor();
    assert.ok(await fits()); await shot('phone'); ok('fits a phone screen');
    await btn('Menu').click(); await shot('phone-menu');
    await btn('Log out').click(); await page.getByLabel('Password').waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes('Santos')); ok('logout clears patient data');
    assert.deepEqual(errors, []); ok('no browser errors');
  } catch (e) {
    console.log('FAILED: ' + e.message.split('\n').slice(0, 6).join('\n')); console.log(errors.join('\n'));
    console.log((await page.locator('body').innerText()).slice(0, 900)); process.exitCode = 1;
  } finally { await browser.close(); }
})();
