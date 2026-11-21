const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright-core');

const origin = 'http://127.0.0.1:8766';
const project = 'kfmznlbaahvmvncbdbco';
const owner = '9dcf30f9-c055-4ff8-8ac6-3a1bdbb54de5';
const expiry = new Date(Date.now() + 3600000).toISOString();
const state = {event:null,photos:[],uploads:0,expired:false};

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const context = await browser.newContext({...devices['iPhone 13'],acceptDownloads:true});
    await context.addInitScript(({project,owner})=>{
      localStorage.setItem('loeil-spontaneous-auth',JSON.stringify({
        access_token:'test-access',refresh_token:'test-refresh',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:owner,app_metadata:{spontaneous_photographer:true}}
      }));
    },{project,owner});
    await context.route('https://cdn.jsdelivr.net/**',route=>route.fulfill({
      contentType:'application/javascript',
      path:route.request().url().includes('supabase-js')?process.env.V10_SDK_JS:process.env.V10_QR_JS
    }));
    // Keep the browser test independent of the remote V10 project.
    await context.route('**/spontaneous-config.js', route => route.fulfill({
      contentType: 'application/javascript',
      body: `window.spontaneousConfig = {url:'https://${project}.supabase.co',key:'public-test'};`
    }));
    await context.route('https://'+project+'.supabase.co/**', async route => {
      const request=route.request(), endpoint=new URL(request.url()), path=endpoint.pathname, method=request.method();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS'};
      const json=(body,status=200)=>route.fulfill({json:body,status,headers});
      if(method==='OPTIONS')return route.fulfill({status:204,headers});
      if(path.endsWith('/rest/v1/events')){
        if(method==='POST'){
          state.event=request.postDataJSON();
          return route.fulfill({status:201,headers});
        }
        if(method==='PATCH'){
          const patch=request.postDataJSON();
          assert.deepEqual(patch,{status:'finished'});
          assert.equal(endpoint.searchParams.get('status'),'eq.active');
          Object.assign(state.event,patch,{finished_at:new Date().toISOString(),access_expires_at:expiry});
          return json({id:state.event.id});
        }
        return json(state.event?[state.event]:[]);
      }
      if(path.endsWith('/rpc/v10_event_code'))return json('AB2345');
      if(path.endsWith('/rest/v1/photos')){
        if(method==='POST'){
          state.photos.push(request.postDataJSON());
          return route.fulfill({status:201,headers});
        }
        if(method==='PATCH'){
          Object.assign(state.photos[0],request.postDataJSON());
          return json({id:state.photos[0].id,status:state.photos[0].status});
        }
        return json(state.photos);
      }
      if(path.includes('/storage/v1/object/list'))return json([]);
      if(path.includes('/storage/v1/object/')){
        state.uploads++;
        return json({Key:'fixture'});
      }
      if(path.endsWith('/guest-access')){
        assert.equal(request.postDataJSON().code,'123456');
        return state.expired?json({valid:false,error:'La période d’accès à cette galerie est terminée.'},410):
          json({valid:true,guest_token:'mock-guest',event:{event_name:'Recette',access_expires_at:expiry}});
      }
      if(path.endsWith('/guest-gallery')){
        const body=request.postDataJSON();
        assert.equal(body.guest_token,'mock-guest');
        if(state.expired)return json({error:'La période d’accès à cette galerie est terminée.'},410);
        if(body.photo_id)return route.fulfill({contentType:'image/jpeg',body:'fixture-jpeg',headers});
        return json({valid:true,access_expires_at:expiry,photos:[{id:state.photos[0].id}],has_more:false});
      }
      return json({},404);
    });
    const page=await context.newPage();
    await page.goto(origin+'/?admin=1');
    await page.getByRole('heading',{name:'Menu photographe'}).waitFor();
    assert.equal(await page.locator('#eventWorkspace').isVisible(),false);
    assert.equal(await page.locator('#qrSection').isVisible(),false);
    await page.getByRole('link',{name:'Créer un événement',exact:true}).click();
    await page.locator('#eventName').fill('Recette');
    await page.locator('#startEvent').click();
    await page.getByText('Code de l’événement · AB2345',{exact:true}).waitFor();
    const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=8;return c.toDataURL().split(',')[1];});
    await page.locator('#photos').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await page.getByText(/1 importée\(s\), 1 publiée/).waitFor();
    assert.equal(state.uploads,2);
    assert.match(state.photos[0].storage_path,/\.png$/);
    page.once('dialog',async dialog=>{assert.match(dialog.message(),/définitivement/);await dialog.dismiss();});
    await page.locator('#finishEvent').click();
    assert.equal(state.event.status,'active');
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#finishEvent').click();
    await page.getByText(/Dernier événement terminé/).waitFor();
    assert.equal(await page.locator('#photos').isDisabled(),true);
    assert.equal(state.photos.length,1);
    await page.locator('#adminBackNav a').click();
    await page.getByRole('link',{name:'Événements terminés',exact:true}).click();
    await page.locator('#finishedEvents button').first().waitFor();
    assert.equal(await page.locator('#photos').isVisible(),false);
    await page.locator('#finishedEvents button').first().click();
    await page.locator('#gallery').waitFor();
    assert.equal(await page.locator('#photoFilter').inputValue(),state.event.id);
    await page.locator('#adminBackNav a').click();
    await page.getByRole('link',{name:'QR code invité',exact:true}).click();
    await page.locator('#qrSection').waitFor();

    await page.goto(origin+'/#evenements');
    await page.locator('#guestCode').fill('123456');

    await page.locator('#guestAccessDeadline').getByText(/Cette galerie est accessible jusqu/).waitFor();
    await page.locator('#explore').click();
    const download=page.getByRole('button',{name:'Télécharger',exact:true});
    await download.waitFor();
    const [file]=await Promise.all([page.waitForEvent('download'),download.click()]);
    assert.equal(file.suggestedFilename(),'loeil-de-chris.jpg');
    state.expired=true;
    await download.click();
    await page.locator('#guestGalleryStatus').filter({hasText:'La période d’accès à cette galerie est terminée.'}).waitFor();
    await page.goto(origin+'/#evenements');
    await page.locator('#guestCode').fill('123456');

    await page.locator('#guestCodeStatus').filter({hasText:'La période d’accès à cette galerie est terminée.'}).waitFor();
    console.log('Chromium simulé : menu, création, import, confirmation, date limite, téléchargement et refus 410 OK');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
