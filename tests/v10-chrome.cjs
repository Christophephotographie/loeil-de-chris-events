const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: [
    '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'
  ] });
  try {
    const page = await browser.newPage({ permissions: ['camera'], acceptDownloads: true });
    const failures = [];
    const requests = [];
    page.on('pageerror', (error) => failures.push(error.message));
    await page.route('**/assets/vendor/supabase-js-2.89.0.min.js', async (route) => {
      await route.fulfill({ contentType:'application/javascript', body:`window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({data:{session:null}}),
        onAuthStateChange: (cb) => setTimeout(() => cb('INITIAL_SESSION', null), 0)
      } }) };` });
    });
    await page.route('**/assets/vendor/qrcodejs-1.0.0.min.js', async (route) => {
      await route.fulfill({ contentType:'application/javascript',
        body:'window.QRCode = function(el, opts) { el.dataset.qrValue = opts.text; }; QRCode.CorrectLevel = {M: 0};' });
    });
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
      if (route.request().url().endsWith('/v10_diffusion_state')) return route.fulfill({json:false,headers:cors});
      const request = route.request().postDataJSON();
      requests.push(request);
      if (request.action === 'photographer') throw Error('Unexpected photographer request');
      if (request.pin === '1111') return route.fulfill({status:403,json:{error:'incorrect'},headers:cors});
      if (request.pin === '2222') return route.fulfill({status:429,json:{retry_after:900},headers:cors});
      return route.fulfill({json:{valid_for_ms: request.pin === '9999' ? 800 : 60000},headers:cors});
    });
    await page.route('**/event-guest', (route) => {
      const { action }=route.request().postDataJSON();
      const event={id:'event-fixture',event_name:'Événement de test'};
      return route.fulfill({ json: action==='access'?{valid:true,event}:
        action==='list'?{events:[event]}:{valid:true,photos:[],has_more:false} });
    });
    const origin = (process.env.V10_TEST_ORIGIN || 'http://127.0.0.1:8766')+'/';
    await page.goto(origin);
    for(const route of ['?invite=1','#guestOptions']){
      await page.goto(origin+route);
      assert.equal(await page.getByRole('link',{name:'Photographe',exact:true}).isVisible(),false);
      await page.locator('#guestOptions').waitFor();
      assert.deepEqual(await page.locator('#guestOptions button').allTextContents(),['Photos spontanées','Mes événements en cours','Événement futur']);
      await page.locator('#eventGuest').click();
      await page.locator('#guestHomeLink').click();
      await page.locator('#guestOptions').waitFor();
      assert.equal(await page.getByRole('link',{name:'Photographe',exact:true}).isVisible(),false);
    }
    await page.goto(origin);
    assert.equal(await page.locator('#spontaneousGuest').isVisible(), false);
    await page.getByRole('link',{name:'Invité',exact:true}).click();
    await page.locator('#spontaneous').click();
    const panel = page.locator('#spontaneousGuest');
    const selfie = page.locator('#spontaneousSelfie');
    assert.equal(await selfie.isVisible(), false);
    const verify = async (pin) => {
      await page.locator('#spontaneousPin').fill(pin);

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
    await verify('aB42');
    await selfie.waitFor();
    assert.equal(await page.locator('#spontaneousCamera').count(), 0);
    const take = page.getByRole('button',{name:'Prendre un selfie',exact:true});
    assert.equal(await take.isDisabled(), true);
    assert.equal(await page.locator('#spontaneousSearch').isDisabled(), true);
    await page.locator('#spontaneousConsent').check();
    const validate = page.getByRole('button',{name:'Valider le selfie',exact:true});
    assert.equal(await validate.isVisible(),false);
    await take.click();
    await validate.waitFor();
    await page.locator('#spontaneousVideo').waitFor();
    assert.equal(await page.locator('#spontaneousCapture').isVisible(),false);
    assert.equal(await page.locator('#spontaneousCapture').evaluate(el=>el.width),0);
    await validate.click();
    await page.locator('#spontaneousCapture').waitFor();
    assert.equal(await page.locator('#spontaneousCapture').isVisible(), true);
    assert.equal(await page.locator('#spontaneousVideo').evaluate((el) => el.srcObject), null);
    assert.equal(await page.locator('#spontaneousSearch').isDisabled(), true);
    assert.deepEqual(requests, ['1111','2222','9999','AB42'].map(pin => ({action:'verify',pin})));
    await page.locator('#spontaneousConsent').uncheck();
    assert.equal(await page.locator('#spontaneousCapture').evaluate((el) => el.width), 0);
    await page.locator('#spontaneousConsent').check();
    await take.click();
    await validate.waitFor();
    await page.getByRole('button',{name:'Annuler',exact:true}).click();
    assert.equal(await page.locator('#spontaneousVideo').evaluate(el=>el.srcObject),null);
    assert.equal(await page.locator('#spontaneousCapture').isVisible(),false);
    await take.click();
    await validate.waitFor();
    await page.locator('#guestBack').click();
    await page.locator('#eventGuest').click();
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.locator('#spontaneousCapture').evaluate((el) => el.width), 0);
    assert.equal(await page.locator('#spontaneousConsent').isChecked(), false);
    await page.locator('#guestCode').fill('123456');

    await page.locator('#guestEventName').getByText('Événement de test', { exact: true }).waitFor();
    await page.getByRole('button',{name:'Plus tard',exact:true}).click();
    await page.locator('#explore').click();
    await page.locator('#guestGalleryStatus').filter({hasText:'Aucune photo publiée pour le moment.'}).waitFor();
    await page.goBack();
    await page.locator('#guestEventName').getByText('Événement de test',{exact:true}).waitFor();
    await page.goForward();
    await page.locator('#guestGalleryStatus').filter({hasText:'Aucune photo publiée pour le moment.'}).waitFor();
    await page.locator('#guestHomeLink').click();
    await page.getByRole('link',{name:'Invité',exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'');
    assert.equal(await page.getByRole('link',{name:'Photographe',exact:true}).count(),1);
    await page.goto(origin+'#galerie-evenement');
    await page.locator('#guestCode').waitFor();
    assert.equal(new URL(page.url()).hash,'#evenements');
    await page.locator('#guestCode').fill('123');
    await page.locator('#guestBack').click();
    await page.locator('#eventGuest').click();
    assert.equal(await page.locator('#guestCode').inputValue(),'123');
    await page.goBack();
    await page.locator('#spontaneous').click();
    await page.locator('#spontaneousPin').waitFor();
    await page.goBack();
    assert.equal(await page.locator('#eventGuest').isVisible(),true);

    await page.goto(origin + '?admin=1');
    await page.locator('#spontaneousLogin').waitFor();
    assert.equal(await page.locator('#spontaneousDailyCode').isVisible(), false);
    await page.locator('header h1').getByText('L’Œil de Chris',{exact:true}).waitFor();
    assert.equal(await page.locator('#spontaneousManage').isVisible(), false);
    assert.deepEqual(failures, []);
    console.log('Chromium: QR, consent, camera, erasure, disabled search, events, admin login OK');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
