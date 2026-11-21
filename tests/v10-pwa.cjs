const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright-core');

const origin = 'http://127.0.0.1:8766';
const validation = 'https://validation.invalid';
const mockUser = {
  id: 'b466a969-0ba4-4cd3-879c-f7d67a38e882',
  app_metadata: { spontaneous_photographer: true }
};

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
    args: ['--no-sandbox']
  });
  try {
    const context = await browser.newContext(devices['iPhone 13']);
    await context.route('https://pvebijcqrecvqsfsmrep.supabase.co/**', (route) => route.abort());
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({
      contentType: 'application/javascript',
      path: route.request().url().includes('supabase-js') ? process.env.V10_SDK_JS : process.env.V10_QR_JS
    }));
    await context.route('**/spontaneous-config.js', (route) => route.fulfill({
      contentType: 'application/javascript',
      body: "window.spontaneousConfig = {url:'https://validation.invalid',key:'public-test'};"
    }));
    let authorizedRequests = 0;
    await context.route(validation + '/**', async (route) => {
      const { pathname } = new URL(route.request().url());
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS'
      };
      const json = (body, status = 200) => route.fulfill({ json:body, status, headers });
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status:204, headers });
      if (pathname.endsWith('/otp')) return json({});
      if (pathname.endsWith('/verify')) {
        const payload = route.request().postDataJSON();
        assert.equal(payload.type, 'email');
        if (payload.token !== '123456') return json({ message:'invalid', error_code:'otp_expired' }, 403);
        return json({ access_token:'mock-access', refresh_token:'mock-refresh', expires_in:3600,
          token_type:'bearer', user:mockUser });
      }
      if (pathname.endsWith('/logout')) return route.fulfill({ status:204, headers });
      if (pathname.endsWith('/spontaneous-access')) {
        assert.deepEqual(route.request().postDataJSON(), { action:'photographer' });
        if (route.request().headers().authorization !== 'Bearer mock-access') return json({}, 401);
        authorizedRequests += 1;
        return json({ pin:'AB42', valid_for_ms:60000 });
      }
      if (pathname.startsWith('/rest/v1/')) return json([]);
      return json({}, 404);
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await page.getByRole('link', { name:'Invité', exact:true }).waitFor();
    assert.equal(await page.getByRole('link', { name:'Photographe', exact:true }).count(), 0);
    assert.equal(await page.locator('#pwaReturn').isVisible(), false);
    const readHeroPhoto = () => page.locator('.pwa-hero').evaluate(async (hero) => {
      const style = getComputedStyle(hero, '::before');
      const url = style.backgroundImage.match(/url\("([^"]+)"\)/)[1];
      const image = new Image();
      image.src = url;
      await image.decode();
      return { url, filter:style.filter, width:image.naturalWidth };
    });
    const guestPhoto = await readHeroPhoto();
    assert.equal(guestPhoto.filter, 'grayscale(1)');
    assert.equal(new URL(guestPhoto.url).pathname, '/assets/marseille-vieux-port.jpg');
    assert.equal(guestPhoto.width, 900);
    if (process.env.V10_GUEST_SCREENSHOT) {
      await page.screenshot({ path:process.env.V10_GUEST_SCREENSHOT, scale:'css' });
    }

    const qrActions = page.locator('.pwa-hero .pwa-actions');
    assert.equal(await qrActions.getByRole('link').count(), 1);
    await qrActions.getByRole('link', { name:'Invité', exact:true }).click();
    assert.equal(new URL(page.url()).hash, '#guestOptions');
    await page.getByRole('heading', { name:'Retrouvez vos photos' }).waitFor();
    assert.equal(await page.locator('.pwa-hero').isVisible(), false);

    const manifest = await (await page.request.get(origin + '/manifest.webmanifest')).json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './accueil.html');
    assert.equal(manifest.scope, './');
    for (const icon of [...manifest.icons, { src:'./assets/apple-touch-icon.png', sizes:'180x180' }]) {
      const blob = await (await page.request.get(new URL(icon.src, origin).href)).body();
      const [width, height] = icon.sizes.split('x').map(Number);
      assert.equal(blob.readUInt32BE(16), width);
      assert.equal(blob.readUInt32BE(20), height);
    }

    await page.goto(new URL(manifest.start_url, origin).href);
    const photographerLink = page.getByRole('link', { name:'Photographe', exact:true });
    await photographerLink.waitFor();
    assert.deepEqual(await readHeroPhoto(), guestPhoto);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.fonts.check('20px Allura')), true);
    await page.keyboard.press('Tab');
    assert.equal(await photographerLink.evaluate((link) => document.activeElement === link), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('link', { name:'Invité', exact:true })
      .evaluate((link) => document.activeElement === link), true);
    await page.locator('h1').click();
    if (process.env.V10_SCREENSHOT) {
      await page.screenshot({ path:process.env.V10_SCREENSHOT, scale:'css' });
    }
    for (const viewport of [{ width:390, height:664 }, { width:664, height:390 }]) {
      await page.setViewportSize(viewport);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const guestLink = page.getByRole('link',{ name:'Invité', exact:true });
      assert.ok(await guestLink.isVisible());
      assert.ok((await guestLink.boundingBox()).height >= 44);
    }
    await page.getByRole('link',{ name:'Invité',exact:true }).click();
    assert.match(page.url(), /pwa=invite#guestOptions/);
    await page.locator('.pwa-hero').waitFor({state:'hidden'});
    await page.getByRole('button',{ name:'Événements' }).click();
    await page.locator('#guestCode').fill('654');
    await page.locator('#guestBack').click();
    await page.getByRole('button',{ name:'Photos spontanées' }).click();
    await page.locator('#spontaneousPin').waitFor();
    await page.locator('#guestHomeLink').click();
    await page.getByRole('link',{ name:'Photographe',exact:true }).click();
    const login = page.locator('#spontaneousLogin');
    await login.waitFor();
    assert.equal(await page.locator('#spontaneousDailyCode').isVisible(),false);
    assert.equal(authorizedRequests,0);
    await page.locator('#spontaneousEmail').fill('photographe@example.invalid');
    await login.locator('button[type=submit], button:not([type])').click();
    await page.getByText('Ouvrez le lien reçu ou saisissez le code e-mail dans cette application.').waitFor();
    await page.locator('#spontaneousEmailCode').fill('000000');
    await page.locator('#spontaneousVerifyEmail').click();
    await page.getByText('Code de connexion invalide ou expiré.').waitFor();
    await page.locator('#spontaneousEmailCode').fill('123456');
    await page.locator('#spontaneousVerifyEmail').click();
    const code = page.getByText('Code du jour · AB42',{exact:true});
    await page.getByRole('heading',{name:'Menu photographe'}).waitFor();
    assert.equal(await page.locator('#spontaneousManage').isVisible(),false);
    await page.getByRole('link',{name:'Ajouter et gérer les photos'}).click();
    await code.waitFor();
    assert.ok(!page.url().includes('123456'));
    assert.equal(await page.locator('#spontaneousEmailCode').inputValue(),'');
    await page.getByRole('link',{ name:'Accueil',exact:true }).click();
    await page.getByRole('link',{ name:'Photographe',exact:true }).click();
    await page.getByRole('heading',{name:'Menu photographe'}).waitFor();
    assert.equal(await page.locator('#spontaneousManage').isVisible(),false);
    await page.getByRole('link',{name:'Ajouter et gérer les photos'}).click();
    await code.waitFor();
    await page.reload();
    await code.waitFor();
    await page.locator('#spontaneousLogout').click();
    await login.waitFor();
    assert.equal(await page.locator('#spontaneousDailyCode').textContent(),'');
    await page.reload();
    await login.waitFor();
    assert.equal(await code.count(),0);
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((items) => items.length)),0);
    console.log('PWA mobile: assets, startup, orientation, QR guest entry, email OTP, persisted session and logout OK');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
