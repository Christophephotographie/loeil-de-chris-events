const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, webkit, devices } = require('playwright-core');

const origin = process.env.V10_TEST_ORIGIN || 'http://127.0.0.1:8766';
const backend = 'https://supabase-v10.invalid';
const owner = '9dcf30f9-c055-4ff8-8ac6-3a1bdbb54de5';
const expiry = new Date(Date.now() + 3600000).toISOString();
const archived = {id:'18f6870e-444a-4655-a343-3f3fca8e7145',name:'Événement archivé',city:'Marseille',event_date:'2025-01-15',event_number:1,status:'finished'};
const captures=process.env.V10_UX_CAPTURES;
const capture=(page,name,fullPage=true)=>captures&&page.screenshot({path:join(captures,name+'.png'),fullPage,scale:'css'});
const state = {event:null,photos:[],objects:new Map(),expired:false,revocations:0};

(async () => {
  const useWebKit = process.env.V10_BROWSER === 'webkit';
  const browser = useWebKit ? await webkit.launch() :
    await chromium.launch({executablePath:process.env.CHROME_BIN || undefined,args:['--no-sandbox']});
  try {
    const context = await browser.newContext({...devices['iPhone 13'],acceptDownloads:true});
    const guest = await browser.newContext({...devices['iPhone 13'],acceptDownloads:true});
    for (const session of [context, guest]) {
      let remembered=false;
      await session.route('**/assets/vendor/supabase-js-2.89.0.min.js', route => route.fulfill({
        contentType:'application/javascript', path:process.env.V10_SDK_JS
      }));
      await session.route('**/assets/vendor/qrcodejs-1.0.0.min.js', route => route.fulfill({
        contentType:'application/javascript',
        body:readFileSync(process.env.V10_QR_JS,'utf8')+
          ';QRCode=new Proxy(QRCode,{construct(target,args){window.encodedQrUrl=args[1].text;return Reflect.construct(target,args);}});'
      }));
      await session.route('https://cdn.jsdelivr.net/**',route=>{
        const isSdk=route.request().url().includes('supabase-js');
        if(isSdk)return route.fulfill({contentType:'application/javascript',path:process.env.V10_SDK_JS});
        return route.fulfill({contentType:'application/javascript',body:readFileSync(process.env.V10_QR_JS,'utf8')+
          ';QRCode=new Proxy(QRCode,{construct(target,args){window.encodedQrUrl=args[1].text;return Reflect.construct(target,args);}});'});
      });
      // Keep the browser test independent of the remote V10 project.
      await session.route('**/spontaneous-config.js', route => route.fulfill({
        contentType: 'application/javascript',
        body: `window.spontaneousConfig = {url:'${backend}',key:'public-test'};`
      }));
      await session.route(url=>url.origin===backend||url.pathname==='/event-guest', async route => {
        const request=route.request(), endpoint=new URL(request.url()), path=endpoint.pathname, method=request.method();
        const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS'};
        const json=(body,status=200)=>route.fulfill({json:body,status,headers});
        if(method==='OPTIONS')return route.fulfill({status:204,headers});
        if(path.endsWith('/photographer-pin')) {
          const {action,pin}=request.postDataJSON();
          if(action==='logout'){state.revocations++;return route.fulfill({status:204,headers});}
          assert.equal(pin,'039581');
          return json({token:'test-access',user_id:owner,expires_in:900});
        }
        if(path.endsWith('/rest/v1/events')){
          if(method==='POST'){
            state.event=request.postDataJSON();
            return route.fulfill({status:201,headers});
          }
          if(method==='PATCH'){
            const patch=request.postDataJSON();
            assert.equal(endpoint.searchParams.get('id'),'eq.'+state.event.id);
            assert.deepEqual(patch,{status:'finished'});
            assert.equal(endpoint.searchParams.get('status'),'eq.active');
            Object.assign(state.event,patch,{finished_at:new Date().toISOString(),access_expires_at:expiry});
            return json({id:state.event.id});
          }
          return json(state.event?[archived,state.event]:[archived]);
        }
        if(path.endsWith('/rpc/v10_event_code'))return json('AB2345');
        if(path.endsWith('/rest/v1/photos')){
          if(method==='POST'){
            state.photos.push(request.postDataJSON());
            return route.fulfill({status:201,headers});
          }
          if(method==='PATCH'){
            const photo=state.photos.find(row=>'eq.'+row.id===endpoint.searchParams.get('id'));
            assert.ok(photo);
            const status=endpoint.searchParams.get('status');
            if (status) assert.equal(status,'eq.'+photo.status);
            Object.assign(photo,request.postDataJSON());
            return json({id:photo.id,status:photo.status});
          }
          return json(state.photos);
        }
        if(path.endsWith('/object/list/event-photos')){
          const prefix=request.postDataJSON().prefix+'/';
          const names=[...state.objects.keys()].filter(key=>key.startsWith('event-photos/'+prefix))
            .map(key=>key.slice('event-photos/'.length+prefix.length)).filter(name=>!name.includes('/'));
          return json(names.map(name=>({name})));
        }
        if(path.includes('/object/sign/event-photos/')){
          const key=path.split('/object/sign/')[1];
          assert.ok(state.objects.has(key));
          return json({signedURL:'/object/'+key});
        }
        if(path.includes('/storage/v1/object/')){
          const key=path.split('/storage/v1/object/')[1];
          if (method==='GET') return route.fulfill({contentType:'image/jpeg',body:state.objects.get(key),headers});
          assert.ok(method==='POST'||method==='PUT');
          if(method==='POST')assert.ok(!state.objects.has(key));
          else assert.ok(key.startsWith('event-photos-optimized/')&&state.objects.has(key));
          let bytes=request.postDataBuffer();
          const contentType=request.headers()['content-type'];
          if (contentType.startsWith('multipart/form-data')) {
            const form=await new Response(bytes,{headers:{'content-type':contentType}}).formData();
            const file=[...form.values()].find(value=>value instanceof File);
            assert.ok(file,'Storage upload must include a file');
            bytes=Buffer.from(await file.arrayBuffer());
          }
          if(key.endsWith('.heic')) assert.equal(bytes.toString('ascii',4,8),'ftyp');
          else assert.equal(bytes.readUInt16BE(0),0xffd8);
          state.objects.set(key,bytes);
          return json({Key:key});
        }
        if(path==='/event-guest'&&['transfer','restore'].includes(request.postDataJSON().action)){
          const ticket='a17f1354-4c8f-463a-95d2-59e2bc61822b';
          const body=request.postDataJSON();
          if(body.action==='transfer'){
            assert.equal(body.eventId,'mock-event');
            return json({ticket});
          }
          assert.equal(body.ticket,ticket);
          return json({event:{id:'mock-event',event_name:'Recette',access_expires_at:expiry}});
        }
        if(path==='/event-guest'&&request.postDataJSON().action==='list'){
          return json({events:state.expired||!remembered?[]:[{id:'mock-event',event_name:'Recette',access_expires_at:expiry}]});
        }
        if(path==='/event-guest'&&request.postDataJSON().action==='access'){
          assert.equal(request.postDataJSON().code,'AB2345');
          if(!state.expired)remembered=true;
          return state.expired?json({valid:false,error:'La période d’accès à cette galerie est terminée.'},410):
            json({valid:true,event:{id:'mock-event',event_name:'Recette',access_expires_at:expiry}});
        }
        if(path==='/event-guest'&&request.postDataJSON().action==='gallery'){
          const body=request.postDataJSON();
          assert.equal(body.eventId,'mock-event');
          if(state.expired)return json({error:'La période d’accès à cette galerie est terminée.'},410);
          const visible=state.photos.filter(row=>row.status==='published');
          if(state.galleryExtra&&visible.length){
            const sample=visible[0];
            for(let n=0;n<state.galleryExtra;n++)visible.push({...sample,id:'extra-'+n});
          }
          if(body.photo_id){
            const photo=visible.find(row=>row.id===body.photo_id);
            if (!photo) return json({},404);
            if(body.verify_only)return json({valid:true});
            return route.fulfill({contentType:'image/jpeg',body:state.objects.get('event-photos-optimized/'+photo.optimized_path),headers});
          }
          const page=body.page??0;
          return json({valid:true,access_expires_at:expiry,
            photos:visible.slice(page*12,page*12+12).map(({id})=>({id})),has_more:visible.length>(page+1)*12});
        }
        return json({},404);
      });
    }
    const page=await context.newPage();
    await page.goto(origin+'/?admin=1');
    await page.locator('#photographerPin').fill('039581');
    await page.locator('#spontaneousLogin button').click();
    await page.getByRole('heading',{name:'Menu photographe'}).waitFor();
    await capture(page,'07-menu-photographe');
    const qr = page.locator('#generalQr');
    await qr.getByRole('img').waitFor();
    const [qrFile]=await Promise.all([
      page.waitForEvent('download'),qr.getByRole('link',{name:'Télécharger le QR code'}).click()
    ]);
    assert.equal(qrFile.suggestedFilename(),'qr-invite-general.png');
    const qrUrl=await page.evaluate(()=>window.encodedQrUrl);
    assert.equal(qrUrl,origin+'/?invite=1#guestOptions');
    const scan=await guest.newPage();
    for(const entry of [qrUrl,origin+'/?invite=1',origin+'/#guestOptions']){
      await scan.goto(entry);
      await scan.getByRole('heading',{name:'Retrouvez vos photos'}).waitFor();
      assert.equal(await scan.locator('#publicActions').isVisible(),false);
      assert.deepEqual(await scan.locator('#guestOptions button').allTextContents(),
        ['Photos spontanées','Mes événements en cours','Événement futur']);
      await scan.locator('#eventGuest').click();
      await scan.locator('#guestBack').click();
      await scan.locator('#guestOptions').waitFor();
      await scan.locator('#myGuestEvents').click();
      await scan.locator('#guestHomeLink').click();
      await scan.locator('#guestOptions').waitFor();
      assert.equal(await scan.locator('#publicActions').isVisible(),false);
    }
    await capture(scan,'09-qr-accueil-invite');
    await scan.close();
    const qrBytes=readFileSync(await qrFile.path());
    assert.equal(qrBytes.readUInt32BE(16),720);
    assert.equal(qrBytes.readUInt32BE(20),720);
    await qr.getByRole('button',{name:'Agrandir le QR code'}).tap();
    await page.locator('.qr-dialog[open] img').waitFor();
    await page.locator('.qr-dialog').getByRole('button',{name:'Fermer'}).click();
    const frame = await qr.getByRole('img').evaluate(el=>{
      const qrBounds=el.getBoundingClientRect(), panel=el.closest('.qr-panel').getBoundingClientRect();
      return {offset:Math.abs(qrBounds.left+qrBounds.width/2-panel.left-panel.width/2),
        background:getComputedStyle(el).backgroundColor};
    });
    assert.ok(frame.offset<1);
    assert.equal(frame.background,'rgb(255, 255, 255)');
    await page.getByRole('link',{name:'Événements',exact:true}).click();
    await page.locator('#photographerEventsMenu').waitFor();
    assert.equal(await page.locator('#eventWorkspace').isVisible(),false);
    assert.equal(await page.locator('#generalQr').isVisible(),false);
    await page.getByRole('link',{name:'Créer un événement',exact:true}).click();
    await page.locator('#eventCreate').waitFor();
    assert.equal(await page.getByRole('link',{name:'Mes photos',exact:true}).isVisible(),false);
    await page.locator('#eventName').fill('Recette');
    await page.locator('#startEvent').click();
    await page.getByText('Code de l’événement · AB2345',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'#admin-evenements');
    await page.getByText('Code de l’événement · AB2345',{exact:true}).waitFor();
    assert.equal(await page.locator('#eventName').inputValue(),'Recette');
    await page.locator('#eventState').getByText('1 événement(s) en cours',{exact:true}).waitFor();
    assert.deepEqual(await page.locator('#activeEvents strong').allTextContents(),['Recette']);
    await page.locator('#adminBackNav a').first().click();
    await page.getByRole('link',{name:'Événements terminés',exact:true}).click();
    await page.locator('#eventState').getByText('1 événement(s) terminé(s)',{exact:true}).waitFor();
    assert.deepEqual(await page.locator('#finishedEvents strong').allTextContents(),['Événement archivé']);
    assert.equal(await page.locator('#generalQr').isVisible(),false);
    await page.locator('#adminBackNav a').first().click();
    await page.getByRole('link',{name:'Événements en cours',exact:true}).click();

    assert.equal(state.event.publication_mode,'manual');
    console.log('1. Photographe : événement créé en publication manuelle.');

    const verifyModeChange = async () => {
      await page.getByRole('link',{name:'Accueil',exact:true}).click();
      await page.getByRole('link',{name:'Photographe',exact:true}).waitFor();
      assert.equal(await page.getByRole('link',{name:'Invité',exact:true}).isVisible(),true);
      assert.equal(state.revocations,1);
      await page.goBack();
      await page.locator('#photographerPin').waitFor();
      assert.equal(await page.locator('#generalQr').isVisible(),false);
    };
    if (useWebKit) {
      // WebKit's interception does not expose the full file-upload body.
      // Keep the byte-level upload assertions in Chromium and the real Storage suite.
      await verifyModeChange();
      console.log('WebKit, profil iPhone : création, QR, retour, passage invité et verrouillage après retour navigateur OK');
      return;
    }

    const jpeg=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=16;
      const paint=canvas.getContext('2d');
      paint.fillStyle='#246774';
      paint.fillRect(0,0,16,16);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    const image=Buffer.from(jpeg,'base64');
    const importPhoto=async name=>{
      await page.locator('#photos').setInputFiles({name,mimeType:'image/jpeg',buffer:image});
      await page.getByRole('button',{name:'Importer les photos en brouillon',exact:true}).click();
    };
    await importPhoto('manuel.jpg');
    await page.locator('#status').filter({hasText:'1 photo(s) importée(s) en brouillon.'}).waitFor();
    const manual=state.photos[0];
    const original='event-photos/'+manual.storage_path;
    assert.equal(manual.status,'pending');
    assert.deepEqual(state.objects.get(original),image);
    assert.ok(state.objects.has('event-photos-optimized/'+manual.optimized_path));
    console.log('2. JPEG synthétique importé : octets originaux, dérivé et ligne en attente vérifiés.');

    const visitor=await guest.newPage();
    await visitor.goto(origin+'/');
    await visitor.getByRole('link',{name:'Invité',exact:true}).click();
    await visitor.locator('#guestOptions').waitFor();
    const framing=page=>page.locator('#guestHome .pwa-hero').evaluate(async hero=>{
      await document.fonts.ready;
      const box=el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height];};
      const photo=getComputedStyle(hero,'::before');
      return {hero:box(hero),logo:box(hero.querySelector('.pwa-brand h1')),
        signature:box(hero.querySelector('.pwa-slogan')),image:photo.backgroundImage,position:photo.backgroundPosition};
    });
    const reference=await framing(visitor);
    const referenceWidth=(await visitor.locator('#eventGuest').boundingBox()).width;
    await capture(visitor,'01-accueil-invite');
    await visitor.locator('#eventGuest').click();
    await visitor.locator('#guestCode').waitFor();
    await capture(visitor,'02-evenement-futur');
    await visitor.goto(origin+'/#evenements=AB2345');
    await visitor.locator('#guestGalleryStatus').getByText('Aucune photo publiée pour le moment.').waitFor();
    assert.equal(new URL(visitor.url()).hash,'#galerie-evenement');
    assert.equal(new URL(visitor.url()).search,'?invite=1');
    await visitor.getByRole('button',{name:'Plus tard',exact:true}).click();
    const reopened=await guest.newPage();
    await reopened.goto(origin+'/?invite=1');
    await reopened.locator('#myGuestEvents').click();
    await reopened.getByRole('button',{name:'Recette',exact:true}).waitFor();
    assert.deepEqual(await framing(reopened),reference);
    const savedButton=reopened.getByRole('button',{name:'Recette',exact:true});
    const installButton=reopened.locator('#installGuestApp');
    await installButton.waitFor();
    await reopened.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
    await installButton.waitFor();
    await reopened.evaluate(()=>{
      Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
      window.dispatchEvent(new Event('pageshow'));
    });
    await installButton.waitFor({state:'hidden'});
    await reopened.evaluate(()=>{
      delete navigator.standalone;
      window.dispatchEvent(new Event('pageshow'));
    });
    await installButton.waitFor();
    const installBox=await reopened.locator('#installGuestApp').boundingBox();
    const savedBox=await savedButton.boundingBox();
    assert.equal(savedBox.width,referenceWidth);
    assert.ok(installBox.y>=savedBox.y+savedBox.height);
    assert.equal(await reopened.locator('#guestSavedEvents img').count(),0);
    await capture(reopened,'03-evenements-memorises');
    await reopened.locator('#installGuestApp').click();
    await reopened.locator('#guestInstallHelp').getByText(/Sur l’écran d’accueil/).waitFor();
    await capture(reopened,'05-installation-safari',false);
    assert.equal(await reopened.locator('#guestInstallNow').isVisible(),false);
    await reopened.locator('#guestInstallTransfer').click();
    await reopened.locator('#guestInstallStatus').getByText(/Code de transfert copié|Copiez le code affiché/).waitFor();
    await reopened.getByRole('button',{name:'Plus tard',exact:true}).click();
    await reopened.locator('#guestInstallDialog').waitFor({state:'hidden'});
    await reopened.locator('#restoreGuestAccess').click();
    await reopened.locator('#guestTransferCode').fill('a17f1354-4c8f-463a-95d2-59e2bc61822b');
    await reopened.locator('#restoreGuestForm button').click();
    await reopened.locator('#guestEventName').getByText('Recette',{exact:true}).waitFor();
    await reopened.close();
    const openGallery=async ()=>{
      await visitor.goto(origin+'/?invite=1');
      await visitor.locator('#myGuestEvents').click();
      await visitor.getByRole('button',{name:'Recette',exact:true}).click();
      await visitor.locator('#galleryAccessDeadline').getByText(/Cette galerie est accessible jusqu/).waitFor();
    };
    const expectEmpty=async ()=>{
      await openGallery();
      await visitor.locator('#guestGalleryStatus').filter({hasText:'Aucune photo publiée pour le moment.'}).waitFor();
      assert.equal(await visitor.locator('#guestGrid img').count(),0);
    };
    const expectPhoto=async (reopen=true)=>{
      if(reopen)await openGallery();
      await visitor.bringToFront();
      const preview=visitor.locator('#guestGrid img');
      await preview.waitFor();
      assert.equal(await preview.count(),1);
      await visitor.waitForFunction(()=>{
        const image=document.querySelector('#guestGrid img');
        return image?.complete && image.naturalWidth===16;
      });
    };
    await expectEmpty();
    console.log('3. Invité : galerie vide avant publication.');

    const selectManual=()=>page.locator('#manage figure').filter({
      hasText:manual.storage_path.split('/').at(-1)
    }).getByRole('checkbox').check();
    const manualCard=page.locator('#manage figure').filter({hasText:manual.storage_path.split('/').at(-1)});
    await manualCard.getByRole('button',{name:/^Agrandir/}).click();
    const comparison=page.locator('.photo-preview-dialog');
    await comparison.getByRole('button',{name:'✨ Sublimer avec IA'}).click();
    await comparison.getByText('Après',{exact:true}).waitFor();
    await comparison.getByRole('button',{name:'Utiliser la version sublimée'}).click();
    assert.equal(manual.status,'pending');
    await selectManual();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#publishSelected').click();
    await page.locator('#publicationStatus').filter({hasText:'1 photo(s) publiée(s)'}).waitFor();
    assert.equal(manual.status,'published');
    assert.ok(Number.isFinite(Date.parse(manual.published_at)));
    assert.equal(manual.published_version,'enhanced');
    assert.equal(await manualCard.getByRole('checkbox').count(),0);
    await manualCard.getByRole('button',{name:/^Agrandir/}).click();
    await comparison.getByText('Version publiée',{exact:true}).waitFor();
    await comparison.getByRole('img',{name:'Après',exact:true}).waitFor();
    assert.equal(await comparison.getByRole('img',{name:'Avant',exact:true}).count(),0);
    await comparison.getByRole('button',{name:'Comparer avec l’original'}).click();
    await comparison.getByRole('img',{name:'Avant',exact:true}).waitFor();
    const pixels=async image=>image.evaluate(async photo=>{
      await photo.decode();
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=1;
      const context=canvas.getContext('2d');
      context.drawImage(photo,0,0,1,1);
      return [...context.getImageData(0,0,1,1).data];
    });
    const before=await pixels(comparison.getByRole('img',{name:'Avant',exact:true}));
    const published=await pixels(comparison.getByRole('img',{name:'Après',exact:true}));
    assert.notDeepEqual(before,published);
    await comparison.getByRole('button',{name:'Fermer',exact:true}).click();

    console.log('4. Photographe : version sublimée publiée et distincte de l’original.');
    await expectPhoto(false);
    assert.deepEqual(await pixels(visitor.locator('#guestGrid img')),published);
    console.log('5. Invité : nouvelle photo affichée sans rafraîchissement, même version que chez le photographe.');

    page.once('dialog',dialog=>dialog.accept());
    await manualCard.getByRole('button',{name:'Retirer',exact:true}).click();
    await page.locator('#publicationStatus').filter({hasText:'1 photo(s) retirée(s)'}).waitFor();
    assert.equal(manual.status,'withdrawn');
    console.log('6. Photographe : retrait confirmé.');
    await expectEmpty();
    assert.deepEqual(state.objects.get(original),image);
    assert.ok(state.objects.has('event-photos-optimized/'+manual.optimized_path));
    console.log('7. Invité : galerie de nouveau vide, original et dérivé conservés.');

    assert.ok(await page.locator('#publishSelected').isDisabled());
    await manualCard.getByRole('button',{name:'Remettre en brouillon',exact:true}).click();
    await page.locator('#publicationStatus').filter({hasText:'Photo remise en brouillon.'}).waitFor();
    assert.equal(manual.status,'pending');
    const heic=readFileSync(join(__dirname,'v10-synthetic.heic'));
    await page.locator('#photos').setInputFiles({name:'second.heic',mimeType:'image/heic',buffer:heic});
    await page.getByRole('button',{name:'Importer les photos en brouillon',exact:true}).click();
    await page.locator('#status').filter({hasText:'1 photo(s) importée(s) en brouillon.'}).waitFor();
    assert.equal(state.photos.length,2);
    assert.equal(state.photos[1].status,'pending');
    await expectEmpty();
    await manualCard.getByRole('button',{name:/^Agrandir/}).click();
    await comparison.getByRole('button',{name:'✨ Sublimer avec IA'}).click();
    await comparison.getByText('Après',{exact:true}).waitFor();
    await comparison.getByRole('button',{name:'Conserver l’original',exact:true}).click();
    await selectManual();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#publishSelected').click();
    await page.locator('#publicationStatus').filter({hasText:'1 photo(s) publiée(s)'}).waitFor();
    await expectPhoto();
    assert.equal(manual.published_version,'original');
    assert.ok(await page.locator('#publishSelected').isDisabled());
    await manualCard.getByRole('button',{name:/^Agrandir/}).click();
    await comparison.getByRole('img',{name:'Avant',exact:true}).waitFor();
    await comparison.getByRole('button',{name:'Fermer',exact:true}).click();
    const heicPhoto=state.photos[1];
    assert.deepEqual(state.objects.get('event-photos/'+heicPhoto.storage_path),heic);
    const heicCard=page.locator('#manage figure').filter({hasText:heicPhoto.storage_path.split('/').at(-1)});
    await heicCard.getByRole('checkbox').check();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#publishSelected').click();
    await heicCard.getByRole('button',{name:'Retirer',exact:true}).waitFor();
    const optimized=state.objects.get('event-photos-optimized/'+heicPhoto.optimized_path);
    assert.equal(optimized.readUInt16BE(0),0xffd8);
    page.once('dialog',dialog=>dialog.accept());
    await heicCard.getByRole('button',{name:'Retirer',exact:true}).click();
    await page.locator('#publicationStatus').filter({hasText:'1 photo(s) retirée(s)'}).waitFor();
    console.log('8. HEIC importé, publié en JPEG puis retiré. Une photo publiée ne peut pas être publiée à nouveau.');
    page.once('dialog',async dialog=>{assert.match(dialog.message(),/définitivement/);await dialog.dismiss();});
    await page.locator('#finishEvent').click();
    assert.equal(state.event.status,'active');
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#finishEvent').click();
    await page.locator('#eventState').getByText('0 événement(s) en cours',{exact:true}).waitFor();
    assert.equal(await page.locator('#photos').isDisabled(),true);
    assert.equal(state.photos.length,2);
    await page.locator('#adminBackNav a').first().click();
    await page.getByRole('link',{name:'Événements terminés',exact:true}).click();
    await page.locator('#finishedEvents button').first().waitFor();
    assert.equal(await page.locator('#photos').isVisible(),false);
    await page.locator('#finishedEvents li').filter({hasText:'Recette'}).getByRole('button').click();
    await page.locator('#gallery').waitFor();
    assert.equal(await page.locator('#photoFilter').inputValue(),state.event.id);
    await page.locator('#adminBackNav a').first().click();
    await page.locator('#eventState').getByText('2 événement(s) terminé(s)',{exact:true}).waitFor();
    await page.locator('#adminBackNav a').first().click();
    await page.getByRole('link',{name:'Événements en cours',exact:true}).click();
    assert.equal(await page.locator('#generalQr').isVisible(),false);
    await page.getByRole('link',{name:'Accueil',exact:true}).click();
    await page.getByRole('link',{name:'Photographe',exact:true}).waitFor();

    state.galleryExtra=12;
    await openGallery();
    await visitor.locator('#guestGalleryName').getByText('Recette',{exact:true}).waitFor();
    const gallery=visitor.locator('#guestGallery');
    assert.equal(await gallery.getByRole('button',{name:'Installer l’application',exact:true}).count(),0);
    assert.equal(await gallery.evaluate(panel=>panel.firstElementChild.id),'guestGalleryName');
    await gallery.getByRole('button',{name:'Partager mon accès',exact:true}).waitFor();
    await visitor.getByRole('navigation',{name:'Navigation invité'}).getByRole('button',{name:/Retour/}).waitFor();
    await visitor.getByRole('navigation',{name:'Navigation invité'}).getByRole('link',{name:/Accueil/}).waitFor();
    const backdrop=await visitor.locator('body').evaluate(body=>({
      color:getComputedStyle(body).backgroundColor,
      image:getComputedStyle(body).backgroundImage,
      fixedImage:getComputedStyle(body,'::before').backgroundImage
    }));
    assert.deepEqual(backdrop,{color:'rgb(255, 255, 255)',image:'none',fixedImage:'none'});
    await visitor.locator('#guestGrid figure').nth(11).scrollIntoViewIfNeeded();
    await visitor.locator('#guestGrid figure').nth(12).waitFor();
    assert.equal(await visitor.locator('#guestGrid figure').count(),13);
    await visitor.evaluate(()=>window.scrollTo(0,0));
    if(captures)await visitor.locator('#guestGrid img').first().evaluate(img=>img.decode());
    await capture(visitor,'08-galerie-evenements');
    assert.equal(await visitor.locator('#guestGrid').evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.split(' ').length),3);
    assert.equal(await visitor.getByRole('button',{name:'Télécharger',exact:true}).count(),0);
    assert.equal(await visitor.getByRole('button',{name:'Suivant',exact:true}).count(),0);
    const firstPhoto=visitor.getByRole('button',{name:'Agrandir la photo',exact:true}).first();
    await firstPhoto.tap();
    const guestPreview=visitor.locator('.photo-preview-dialog');
    await guestPreview.getByRole('img').waitFor();
    await guestPreview.getByRole('heading',{name:'Recette',exact:true}).waitFor();
    await guestPreview.getByText('1 / 13',{exact:true}).waitFor();
    const swipe=guestPreview.locator('.photo-swipe');
    await swipe.dispatchEvent('pointerdown',{pointerId:1,isPrimary:true,pointerType:'touch',clientX:220,clientY:280});
    await swipe.dispatchEvent('pointerup',{pointerId:1,isPrimary:true,pointerType:'touch',clientX:100,clientY:280});
    await guestPreview.getByText('2 / 13',{exact:true}).waitFor();
    await guestPreview.getByRole('img').waitFor();
    await guestPreview.press('ArrowLeft');
    await guestPreview.getByText('1 / 13',{exact:true}).waitFor();
    await guestPreview.getByRole('button',{name:'Photo suivante',exact:true}).click();
    await guestPreview.getByText('2 / 13',{exact:true}).waitFor();
    const third=guestPreview.getByRole('button',{name:'Afficher la photo 3',exact:true});
    await third.tap();
    assert.equal(await third.getAttribute('aria-current'),'true');
    await guestPreview.getByText('3 / 13',{exact:true}).waitFor();
    await guestPreview.locator('.photo-compare img').waitFor();
    assert.deepEqual(await guestPreview.evaluate(el=>[
      getComputedStyle(el).backgroundColor,getComputedStyle(el).backgroundImage,
      getComputedStyle(el.querySelector('.viewer-thumbnails')).backgroundColor
    ]),['rgb(255, 255, 255)','none','rgb(255, 255, 255)']);
    const arrow=guestPreview.getByRole('button',{name:'Photo suivante',exact:true});
    assert.deepEqual(await arrow.evaluate(el=>[getComputedStyle(el).borderWidth,getComputedStyle(el).backgroundColor]),['0px','rgba(0, 0, 0, 0)']);
    await capture(visitor,'04-visionneuse-evenements',false);
    assert.equal(await guestPreview.getByRole('button',{name:/^(Fermer|Télécharger)$/}).count(),2);
    await guestPreview.getByRole('button',{name:'Fermer',exact:true}).click();
    await firstPhoto.click();
    const download=guestPreview.getByRole('button',{name:'Télécharger',exact:true});
    await download.waitFor();
    const [file]=await Promise.all([visitor.waitForEvent('download'),download.click()]);
    assert.equal(file.suggestedFilename(),'loeil-de-chris.jpg');
    await visitor.evaluate(()=>{
      Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
      Object.defineProperty(navigator,'share',{configurable:true,value:({files})=>{
        window.sharedPhoto=files.map(file=>[file.name,file.type,file.size]);
        return Promise.resolve();
      }});
    });
    await download.click();
    await visitor.waitForFunction(()=>window.sharedPhoto?.[0]?.[2]>0);
    assert.deepEqual(await visitor.evaluate(()=>window.sharedPhoto[0].slice(0,2)),['loeil-de-chris.jpg','image/jpeg']);
    state.expired=true;
    await download.click();
    await visitor.locator('#guestGalleryStatus').filter({hasText:'La période d’accès à cette galerie est terminée.'}).waitFor();
    assert.equal(await visitor.locator('#guestGrid img').count(),0);
    assert.equal(await guestPreview.isVisible(),false);
    assert.equal(await visitor.locator('#guestGrid figure').count(),0);
    await visitor.goto(origin+'/');
    await visitor.goto(origin+'/#evenements');
    await visitor.locator('#guestCode').fill('AB2345');

    await visitor.locator('#guestCodeStatus').filter({hasText:'La période d’accès à cette galerie est terminée.'}).waitFor();
    console.log((useWebKit ? 'WebKit' : 'Chromium')+' simulé : création, QR, retour, changement de mode, import, téléchargement et refus 410 OK');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
