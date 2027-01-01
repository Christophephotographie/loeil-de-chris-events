const assert = require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const { chromium, devices } = require('playwright-core');

const origin = process.env.V10_TEST_ORIGIN || 'http://127.0.0.1:8766';
const validation = 'https://validation.invalid';
const mockUser = {
  id: 'b466a969-0ba4-4cd3-879c-f7d67a38e882',
  app_metadata: { spontaneous_photographer: true }
};

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-sandbox']
  });
  try {
    const context = await browser.newContext(devices['iPhone 13']);
    await context.route('**/assets/vendor/supabase-js-2.89.0.min.js', route => route.fulfill({
      contentType:'application/javascript', path:process.env.V10_SDK_JS
    }));
    await context.route('**/assets/vendor/qrcodejs-1.0.0.min.js', route => route.fulfill({
      contentType:'application/javascript', path:process.env.V10_QR_JS
    }));
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({
      contentType: 'application/javascript',
      path: route.request().url().includes('supabase-js') ? process.env.V10_SDK_JS : process.env.V10_QR_JS
    }));
    await context.route('**/spontaneous-config.js', (route) => route.fulfill({
      contentType: 'application/javascript',
      body: "window.spontaneousConfig = {url:'https://validation.invalid',key:'public-test'};"
    }));
    let authorizedRequests = 0, paused = false;
    let revocations = 0;
    let importedPhoto;
    let previewBytes;
    await context.route(validation + '/**', async (route) => {
      const { pathname } = new URL(route.request().url());
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS'
      };
      const json = (body, status = 200) => route.fulfill({ json:body, status, headers });
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status:204, headers });
      if (pathname.endsWith('/rpc/v10_diffusion_state')) return json(paused);
      if (pathname.endsWith('/rpc/v10_set_diffusion')) {
        assert.equal(route.request().headers().authorization,'Bearer mock-access');
        paused=route.request().postDataJSON().pause;
        return json(paused);
      }
      if (pathname.endsWith('/photographer-pin')) {
        const {action,pin,token} = route.request().postDataJSON();
        if (action === 'logout') {
          assert.equal(token, 'mock-access');
          revocations++;
          return route.fulfill({status:204,headers});
        }
        if (pin === '000000') return json({error:'Code incorrect.'},403);
        if (pin === '000001') return json({error:'Trop de tentatives.',retry_after:231},429);
        assert.equal(pin,'039581');
        return json({token:'mock-access',user_id:mockUser.id,expires_in:900});
      }
      assert.ok(!pathname.startsWith('/auth/v1/'));
      if (pathname.endsWith('/spontaneous-access')) {
        assert.deepEqual(route.request().postDataJSON(), { action:'photographer' });
        if (route.request().headers().authorization !== 'Bearer mock-access') return json({}, 401);
        authorizedRequests += 1;
        return json({ pin:'AB42', valid_for_ms:60000 });
      }
      if (pathname.endsWith('/rest/v1/spontaneous_photos')) {
        if (route.request().method() === 'POST') {
          const payload = route.request().postDataJSON();
          assert.deepEqual(Object.keys(payload).sort(),['filename','id','photographer_id']);
          importedPhoto = {...payload,taken_at:new Date().toISOString(),status:'staging'};
          return json(null,201);
        }
        if (route.request().method() === 'PATCH') {
          Object.assign(importedPhoto,route.request().postDataJSON());
          return json({id:importedPhoto.id});
        }
        return json(importedPhoto?[importedPhoto]:[]);
      }
      if (pathname.includes('/object/') && pathname.includes('/spontaneous-')) {
        assert.equal(route.request().headers().authorization,'Bearer mock-access');
        if (route.request().method() === 'GET') {
          assert.ok(pathname.includes('/spontaneous-downloads/')||pathname.includes('/spontaneous-originals/'));
          assert.match(new URL(route.request().url()).searchParams.get('cacheNonce')||'',/^[0-9a-f-]{36}$/i);
          return route.fulfill({contentType:'image/png',body:previewBytes,headers});
        }
        return json({});
      }
      if (pathname.startsWith('/rest/v1/')) return json([]);
      return json({}, 404);
    });

    const page = await context.newPage();
    const instagram='https://www.instagram.com/loeil_de_chris/';
    for(const path of ['/accueil.html','/#guestOptions','/?admin=1']){
      await page.goto(origin+path);
      assert.equal(await page.locator('.pwa-hero .pwa-dedication').textContent(),'Muge, c\'est mon préféré');
      const link=page.getByRole('link',{name:'L’Œil de Chris sur Instagram',exact:true});
      await link.waitFor();
      assert.equal(await link.getAttribute('href'),instagram);
    }
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await page.getByRole('link', { name:'Invité', exact:true }).waitFor();
    assert.equal(await page.getByRole('link', { name:'Photographe', exact:true }).count(), 1);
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

    const publicBrand=page.locator('.pwa-hero .pwa-brand');
    await page.evaluate(()=>document.fonts.ready);
    const referenceBrand=await publicBrand.boundingBox();
    const qrActions = page.locator('.pwa-hero .pwa-actions');
    assert.deepEqual(await qrActions.getByRole('link').allTextContents(), ['Photographe','Invité']);
    await qrActions.getByRole('link', { name:'Invité', exact:true }).click();
    assert.equal(new URL(page.url()).hash, '#guestOptions');
    await page.getByRole('heading', { name:'Retrouvez vos photos' }).waitFor();
    assert.equal(await page.locator('.pwa-hero .pwa-brand').isVisible(), true);
    assert.equal(await qrActions.isVisible(), false);
    const guestBrand=await publicBrand.boundingBox();
    for(const edge of ['x','y','width','height'])assert.ok(Math.abs(referenceBrand[edge]-guestBrand[edge])<1);
    const contact=page.locator('#instagramContact');
    await contact.waitFor();
    assert.equal(await contact.getAttribute('href'),instagram);
    assert.equal(await contact.locator('span[aria-hidden=true]').count(),1);
    assert.equal(await contact.locator('img').count(),0);
    assert.ok(await contact.evaluate(el=>{
      const block=el.closest('.instagram-contact');
      const actions=block.previousElementSibling.getBoundingClientRect();
      return block.getBoundingClientRect().top-actions.bottom>=28 &&
        el.firstElementChild.getBoundingClientRect().width===114;
    }));
    const options=page.locator('#guestOptions');
    assert.equal(await options.getAttribute('tabindex'),null);
    assert.equal(await options.evaluate(el=>getComputedStyle(el).outlineStyle),'none');

    const manifest = await (await page.request.get(origin + '/manifest.webmanifest')).json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './accueil.html');
    assert.equal(manifest.scope, './');
    for (const icon of [...manifest.icons, { src:'./assets/loeil-icon-v2-180.png', sizes:'180x180' }]) {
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
    const appButton=page.getByRole('button',{name:'Comment installer l’appli',exact:true});
    await appButton.waitFor();
    assert.equal(await appButton.locator('img').getAttribute('src'), manifest.icons[0].src);
    const guestAction=page.getByRole('link',{name:'Invité',exact:true});
    const boxes=async()=>Promise.all([photographerLink.boundingBox(),guestAction.boundingBox()]);
    const withInstall=await boxes();
    await page.locator('[data-home-install]').evaluate(el=>el.hidden=true);
    assert.deepEqual(await boxes(),withInstall);
    await page.locator('[data-home-install]').evaluate(el=>el.hidden=false);
    await appButton.click();
    await page.locator('#guestInstallHelp').getByText(/Sur l’écran d’accueil/).waitFor();
    assert.equal(await page.locator('#guestInstallHelp li').count(),4);
    assert.equal(await page.locator('#guestInstallNow').isVisible(),false);
    if(process.env.V10_UX_CAPTURES)await page.screenshot({path:path.join(process.env.V10_UX_CAPTURES,'10-guide-safari-accueil.png'),scale:'css'});
    await page.getByRole('button',{name:'Plus tard',exact:true}).click();
    await page.locator('#guestInstallDialog').waitFor({state:'hidden'});

    const android=await browser.newContext(devices['Pixel 7']);
    try{
      const phone=await android.newPage();
      await phone.goto(origin+'/accueil.html');
      await phone.evaluate(()=>{
        const prompt=new Event('beforeinstallprompt',{cancelable:true});
        prompt.prompt=async()=>{window.installPromptCalls=(window.installPromptCalls||0)+1;};
        prompt.userChoice=Promise.resolve({outcome:'accepted'});
        window.dispatchEvent(prompt);
      });
      await phone.getByRole('button',{name:'Installer l’appli',exact:true}).click();
      await phone.waitForFunction(()=>window.installPromptCalls===1);
      await phone.locator('#guestInstallDialog').waitFor({state:'hidden'});
      await phone.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
      await phone.getByRole('button',{name:'Comment installer l’appli',exact:true}).click();
      await phone.locator('#guestInstallHelp').getByText(/Ouvrez le menu ⋮/).waitFor();
      assert.equal(await phone.locator('#guestInstallNow').isVisible(),false);
    }finally{await android.close();}

    const desktop=await browser.newContext({viewport:{width:1440,height:900},
      userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'});
    try{
      const mac=await desktop.newPage();
      await mac.goto(origin+'/');
      const install=mac.getByRole('button',{name:'Installer l’appli',exact:true});
      const iconBox=await install.boundingBox(),inviteBox=await mac.getByRole('link',{name:'Invité',exact:true}).boundingBox();
      assert.ok(iconBox.y>=inviteBox.y+inviteBox.height);
      assert.ok(Math.abs((iconBox.x+iconBox.width/2)-(inviteBox.x+inviteBox.width/2))<1);
      await install.click();
      await mac.locator('#guestInstallHelp').getByText(/Ouvrez le menu du navigateur/).waitFor();
    }finally{await desktop.close();}

    const installed=await browser.newContext(devices['iPhone 13']);
    try{
      await installed.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
      const home=await installed.newPage();
      for(const path of ['/','/accueil.html']){
        await home.goto(origin+path);
        assert.equal(await home.locator('[data-home-install]').evaluate(button=>button.hidden),true);
        assert.equal(await home.locator('[data-home-install]').isVisible(),false);
      }
    }finally{await installed.close();}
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
    await page.locator('.pwa-hero .pwa-brand').waitFor();
    await page.locator('#publicActions').waitFor({state:'hidden'});
    await page.getByRole('button',{ name:'Événement futur', exact:true }).click();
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
    const pin = page.locator('#photographerPin');
    const submit = login.locator('button');
    const enter = async value => {
      await pin.fill(value);
      await submit.click();
    };
    assert.equal(await login.locator('.code-entry-slots span').count(),6);
    assert.equal(await pin.getAttribute('inputmode'),'numeric');
    await pin.fill('039');
    assert.equal(await login.locator('.code-entry-slots').textContent(),'•••');
    await enter('000000');
    await page.getByText('Code incorrect.',{exact:true}).waitFor();
    await enter('000001');
    await page.getByText('Trop de tentatives. Réessayez dans 4 min.',{exact:true}).waitFor();
    const menu = page.locator('#photographerMenu');
    const code = page.getByText('Code du jour · AB42',{exact:true});
    await enter('039581');
    await menu.waitFor();
    assert.deepEqual(await menu.locator('.photographer-options a').allTextContents(),['Photos instantanées','Événements']);
    const toggle=menu.locator('#diffusionToggle');
    page.once('dialog',dialog=>dialog.accept());
    await toggle.click();
    await page.locator('#diffusionState').getByText('Diffusion suspendue',{exact:true}).waitFor();
    assert.equal(await toggle.textContent(),'REMISE EN SERVICE');
    assert.equal(await page.locator('#diffusionState').evaluate(el=>getComputedStyle(el).color),'rgb(255, 160, 160)');
    page.once('dialog',dialog=>dialog.accept());
    await toggle.click();
    await page.locator('#diffusionState').getByText('Diffusion active',{exact:true}).waitFor();
    assert.deepEqual(await page.locator('#diffusionState').evaluate(el=>{const style=getComputedStyle(el);return [style.color,style.textAlign];}),['rgb(142, 229, 164)','center']);
    assert.equal(await page.locator('#spontaneousLogout').count(),0);
    const generalQr=menu.locator('#generalQr');
    await generalQr.getByRole('img').waitFor();
    assert.equal(await generalQr.getByRole('link',{name:'Télécharger le QR code'}).getAttribute('download'),'qr-invite-general.png');
    await menu.getByRole('link',{name:'Événements',exact:true}).click();
    await page.locator('#photographerEventsMenu').waitFor();
    await page.locator('#adminBackNav a').first().click();
    await menu.getByRole('link',{name:'Photos instantanées',exact:true}).click();
    await code.waitFor();
    const heic=readFileSync(path.join(__dirname,'v10-synthetic.heic')).toString('base64');
    const jpegShape=await page.evaluate(async encoded=>{
      const file=new File([Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0))],'fixture.heic',{type:'image/heic'});
      const blob=await window.photoWorkspace.jpeg(file);
      const bitmap=await createImageBitmap(blob);
      try{return [blob.type,bitmap.width,bitmap.height];}finally{bitmap.close();}
    },heic);
    assert.deepEqual(jpegShape,['image/jpeg',24,16]);
    const importForm = page.locator('#spontaneousImport');
    assert.equal(await importForm.locator('input[type=datetime-local]').count(),0);
    const pickerBox = await importForm.locator('.instant-file-picker').boundingBox();
    const importBox = await importForm.getByRole('button',{name:'Importer les photos en brouillon'}).boundingBox();
    assert.equal(pickerBox.width,importBox.width);
    assert.equal(pickerBox.height,importBox.height);
    const image = await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d');
      context.fillStyle='#34302c';context.fillRect(0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    previewBytes=Buffer.from(image,'base64');
    await importForm.locator('input[type=file]').setInputFiles({
      name:'recette.png',mimeType:'image/png',buffer:previewBytes
    });
    assert.equal(await importForm.locator('#spontaneousFileLabel').textContent(),'1 photo(s) sélectionnée(s)');
    await importForm.getByRole('button',{name:'Importer les photos en brouillon'}).click();
    await page.locator('#spontaneousAdminStatus').filter({hasText:'1 photo(s) importée(s) en brouillon.'}).waitFor();
    const row=page.locator('#spontaneousRows li').filter({hasText:'recette.png'});
    await row.getByText('Brouillon',{exact:true}).waitFor();
    await row.getByRole('button',{name:'Agrandir recette.png'}).click();
    const dialog=page.locator('.photo-preview-dialog');
    await dialog.getByRole('button',{name:'✨ Sublimer avec IA'}).click();
    await dialog.getByText('Après',{exact:true}).waitFor();
    const variants=await dialog.locator('.photo-compare img').evaluateAll(async imgs=>{
      await Promise.all(imgs.map(img=>img.decode()));
      const pixels=imgs.map(img=>{
        const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
        const context=canvas.getContext('2d');context.drawImage(img,0,0);
        return [img.naturalWidth,img.naturalHeight,context.getImageData(0,0,1,1).data[0]];
      });
      return pixels;
    });
    assert.deepEqual(variants[0].slice(0,2),variants[1].slice(0,2));
    assert.notEqual(variants[0][2],variants[1][2]);
    await dialog.getByRole('button',{name:'Agrandir Après',exact:true}).click();
    assert.equal(await dialog.getByRole('img',{name:'Avant',exact:true}).isVisible(),false);
    await dialog.getByRole('button',{name:'Fermer',exact:true}).click();
    await row.getByRole('checkbox').check();
    await page.locator('#publishInstantSelection').click();
    await page.getByText(/Ouvrez les photos marquées/).waitFor();
    await row.getByRole('button',{name:'Agrandir recette.png'}).click();
    await dialog.getByText('Après',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Utiliser la version sublimée'}).click();
    assert.equal(importedPhoto.status,'draft');
    await row.getByRole('checkbox').check();
    const publish = page.getByRole('button',{name:'Publier la sélection',exact:true});
    page.once('dialog',dialog=>dialog.dismiss());
    await publish.click();
    assert.equal(importedPhoto.status,'draft');
    page.once('dialog',dialog=>dialog.accept());
    await publish.click();
    await row.getByText('Publiée',{exact:true}).waitFor();
    assert.equal(await row.getByRole('checkbox').count(),0);
    assert.ok(await publish.isDisabled());
    assert.equal(importedPhoto.published_version,'enhanced');
    await row.getByRole('button',{name:'Agrandir recette.png'}).click();
    await dialog.getByText('Version publiée',{exact:true}).waitFor();
    await dialog.getByRole('img',{name:'Après',exact:true}).waitFor();
    await dialog.getByText('1 / 1',{exact:true}).waitFor();
    assert.equal(await dialog.getByRole('button',{name:'Afficher la photo 1',exact:true}).getAttribute('aria-current'),'true');
    await dialog.getByRole('button',{name:'Télécharger',exact:true}).waitFor();
    if(process.env.V10_UX_CAPTURES){
      await page.screenshot({path:path.join(process.env.V10_UX_CAPTURES,'06-visionneuse-spontanees.png'),scale:'css'});
    }
    assert.equal(await dialog.getByRole('img',{name:'Avant',exact:true}).count(),0);
    await dialog.getByRole('button',{name:'Comparer avec l’original'}).click();
    await dialog.getByRole('img',{name:'Avant',exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Fermer',exact:true}).click();
    page.once('dialog',d=>d.accept());
    await row.getByRole('button',{name:'Retirer',exact:true}).click();
    await row.getByText('Retirée',{exact:true}).waitFor();

    await importForm.locator('input[type=file]').setInputFiles({
      name:'recette.heic',mimeType:'image/heic',buffer:Buffer.from(heic,'base64')
    });
    await importForm.getByRole('button',{name:'Importer les photos en brouillon'}).click();
    const heicRow=page.locator('#spontaneousRows li').filter({hasText:'recette.heic'});
    await heicRow.getByText('Brouillon',{exact:true}).waitFor();
    await heicRow.getByRole('checkbox').check();
    page.once('dialog',dialog=>dialog.accept());
    await publish.click();
    await heicRow.getByText('Publiée',{exact:true}).waitFor();
    assert.equal(importedPhoto.status,'published');

    assert.equal(await pin.inputValue(),'');
    assert.ok(!page.url().includes('039581'));
    assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('mock-access'));
    await page.getByRole('link',{name:'Accueil',exact:true}).click();
    assert.equal(revocations,1);
    await page.getByRole('link',{name:'Photographe',exact:true}).click();
    await login.waitFor();
    assert.equal(await menu.isVisible(),false);
    await enter('039581');
    await menu.waitFor();
    await page.getByRole('link',{name:'Accueil',exact:true}).click();
    assert.equal(revocations,2);
    await page.getByRole("link",{name:"Photographe",exact:true}).waitFor();
    await page.goBack();
    await login.waitFor();
    await page.waitForFunction(()=>location.hash==='');
    assert.equal(await page.locator('#spontaneousDailyCode').textContent(),'');
    await enter('039581');
    await menu.waitFor();
    await page.reload();
    await login.waitFor();
    assert.equal(await menu.isVisible(),false);
    assert.equal(await code.count(),0);
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((items) => items.length)),0);
    console.log('PWA mobile: assets, startup, orientation, QR guest entry, six-digit PIN, throttling, isolated menus and revoked session OK');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
