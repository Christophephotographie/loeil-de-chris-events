const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium', args: [
    '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'
  ] });
  try {
    const page = await browser.newPage({ permissions: ['camera'], acceptDownloads: true });
    const failures = [];
    const requests = [];
    page.on('pageerror', (error) => failures.push(error.message));
    await page.route('https://cdn.jsdelivr.net/**', async (route) => {
      const script = route.request().url().includes('supabase-js')
        ? `window.supabase = { createClient: () => ({ auth: {
            getSession: async () => ({data:{session:null}}),
            onAuthStateChange: (cb) => setTimeout(() => cb('INITIAL_SESSION', null), 0)
          } }) };`
        : 'window.QRCode = function(el, opts) { el.dataset.qrValue = opts.text; }; QRCode.CorrectLevel = {M: 0};';
      await route.fulfill({ contentType: 'application/javascript', body: script });
    });
    await page.route('**/spontaneous-config.js', (route) => route.fulfill({
      contentType: 'application/javascript',
      body: "window.spontaneousConfig = {url:'https://validation.invalid',key:'public-test',accessUrl:'https://validation.invalid/spontaneous-access'};"
    }));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
    await page.route('https://validation.invalid/**', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const request = route.request().postDataJSON();
      requests.push(request);
      if (request.action === 'photographer') throw Error('Unexpected photographer request');
      if (request.pin === '1111') return route.fulfill({status:403,json:{error:'incorrect'},headers:cors});
      if (request.pin === '2222') return route.fulfill({status:429,json:{retry_after:900},headers:cors});
      return route.fulfill({json:{valid_for_ms: request.pin === '9999' ? 800 : 60000},headers:cors});
    });
    await page.route('**/functions/v1/guest-access', (route) => route.fulfill({ json: {
      valid: true, event: { event_name: 'Événement de test' }, guest_token: 'event-fixture'
    }, headers: cors }));
    await page.route('**/functions/v1/guest-gallery', (route) => route.fulfill({
      json: { valid: true, photos: [], has_more: false }, headers: cors
    }));
    const origin = 'http://127.0.0.1:8766/';
    await page.goto(origin);
    assert.equal(await page.locator('#qr').getAttribute('data-qr-value'), origin);
    assert.equal(await page.locator('#spontaneousGuest').isVisible(), false);
    await page.locator('#spontaneous').click();
    const panel = page.locator('#spontaneousGuest');
    const selfie = page.locator('#spontaneousSelfie');
    assert.equal(await selfie.isVisible(), false);
    const verify = async (pin) => {
      await page.locator('#spontaneousPin').fill(pin);
      await page.getByRole('button',{name:'Vérifier le code'}).click();
    };
    await verify('1111');
    await page.getByText('Code incorrect.',{exact:true}).waitFor();
    assert.equal(await selfie.isVisible(), false);
    await verify('2222');
    await page.getByText('Trop de tentatives depuis ce réseau.',{exact:false}).waitFor();
    assert.equal(await selfie.isVisible(), false);
    await verify('9999');
    await selfie.waitFor();
    await selfie.waitFor({state:'hidden'});
    await verify('0042');
    await selfie.waitFor();
    assert.equal(await page.locator('#spontaneousCamera').isDisabled(), true);
    assert.equal(await page.locator('#spontaneousSearch').isDisabled(), true);
    await page.locator('#spontaneousConsent').check();
    await page.locator('#spontaneousCamera').click();
    await page.waitForFunction(() => document.getElementById('spontaneousVideo').videoWidth > 0);
    await page.locator('#spontaneousTake').click();
    assert.equal(await page.locator('#spontaneousCapture').isVisible(), true);
    assert.equal(await page.locator('#spontaneousVideo').evaluate((el) => el.srcObject), null);
    assert.equal(await page.locator('#spontaneousSearch').isDisabled(), true);
    assert.deepEqual(requests, ['1111','2222','9999','0042'].map(pin => ({action:'verify',pin})));
    await page.locator('#spontaneousConsent').uncheck();
    assert.equal(await page.locator('#spontaneousCapture').evaluate((el) => el.width), 0);
    await page.locator('#spontaneousConsent').check();
    await page.locator('#spontaneousCamera').click();
    await page.waitForFunction(() => document.getElementById('spontaneousVideo').videoWidth > 0);
    await page.locator('#spontaneousTake').click();
    await page.locator('#eventGuest').click();
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.locator('#spontaneousCapture').evaluate((el) => el.width), 0);
    assert.equal(await page.locator('#spontaneousConsent').isChecked(), false);
    await page.locator('#guestCode').fill('123456');
    await page.locator('#verifyGuestCode').click();
    await page.getByText('Événement de test', { exact: true }).waitFor();
    await page.locator('#explore').click();
    await page.locator('#guestGalleryStatus').filter({hasText:'Aucune photo publiée pour le moment.'}).waitFor();
    await page.goto(origin + '?admin=1');
    await page.locator('#spontaneousLogin').waitFor();
    assert.equal(await page.locator('#spontaneousDailyCode').isVisible(), false);
    await page.getByText('V10 — espace photographe', {exact:true}).waitFor();
    assert.equal(await page.locator('#spontaneousManage').isVisible(), false);
    assert.deepEqual(failures, []);
    console.log('Chromium: QR, consent, camera, erasure, disabled search, events, admin login OK');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
