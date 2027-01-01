const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright-core');

(async () => {
  const useWebKit = process.env.V10_BROWSER === 'webkit';
  const browser = useWebKit ? await webkit.launch() :
    await chromium.launch({executablePath:process.env.CHROME_BIN || undefined,args:['--no-sandbox']});
  try {
    const profiles = [devices['iPhone 13'],devices['Pixel 7'],{viewport:{width:1100,height:900}},
      {viewport:{width:320,height:760},isMobile:true,hasTouch:true}];
    for (const profile of useWebKit ? profiles.slice(0,1) : profiles) {
      const page = await browser.newPage(profile);
      const submissions = [];
      await page.route('**/assets/vendor/supabase-js-2.89.0.min.js', route => route.fulfill({
        contentType:'application/javascript', path:process.env.V10_SDK_JS
      }));
      await page.route('**/assets/vendor/qrcodejs-1.0.0.min.js', route => route.fulfill({
        contentType:'application/javascript', path:process.env.V10_QR_JS
      }));
      await page.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
        contentType:'application/javascript',
        path:route.request().url().includes('supabase-js')?process.env.V10_SDK_JS:process.env.V10_QR_JS
      }));
      await page.route('**/spontaneous-config.js', route => route.fulfill({
        contentType:'application/javascript',
        body:"window.spontaneousConfig={url:'https://validation.invalid',key:'test',accessUrl:'https://validation.invalid/spontaneous-access'};"
      }));
      const respond = async route => {
        const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
        if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
        if(route.request().url().endsWith('/v10_diffusion_state')) return route.fulfill({json:false,headers});
        submissions.push(route.request().postDataJSON());
        return route.fulfill({status:403,json:{error:'Code incorrect.'},headers});
      };
      await page.route('https://validation.invalid/**', respond);
      await page.route('**/event-guest', respond);
      const assertValidationAlignment=async (entry,button)=>{
        const slots=await entry.boundingBox();
        const action=await button.boundingBox();
        assert.ok(Math.abs((slots.x+slots.width/2)-(action.x+action.width/2))<1);
        assert.ok(action.y-slots.y-slots.height>=16&&action.y-slots.y-slots.height<=20);
      };
      for (const [hash,id,count] of [['#photos-spontanees','spontaneousPin',4],['#evenements','guestCode',6]]) {
        await page.goto((process.env.V10_TEST_ORIGIN || 'http://127.0.0.1:8766')+'/'+hash);
        const input=page.locator('#'+id), entry=input.locator('..');
        await entry.waitFor();
        await assertValidationAlignment(entry,page.getByRole('button',{name:'Vérifier le code',exact:true}));
        const stats=await entry.evaluate(node=>{
          const bounds=node.getBoundingClientRect();
          const cell=node.querySelector('.code-entry-slots span').getBoundingClientRect();
          const footer=document.querySelector('#guestHome .foot9').getBoundingClientRect();
          const layout=document.getElementById('guestHome').getBoundingClientRect();
          const nav=document.querySelector('#guestNav > div').getBoundingClientRect();
          const [back,home]=[...document.querySelectorAll('#guestNav button,#guestNav a')].map(el=>el.getBoundingClientRect());
          const controls=[back.height,home.height];
          const aligned=Math.abs(back.left-nav.left)<8&&Math.abs(home.right-nav.right)<8;
          return {center:bounds.left+bounds.width/2, viewport:innerWidth, portrait:cell.height>cell.width,
            footer:footer.bottom,form:bounds.bottom,layout:layout.height, height:innerHeight, controls, aligned,
            background:getComputedStyle(document.getElementById('guestHome')).backgroundImage,
            overflow:document.documentElement.scrollWidth>innerWidth};
        });
        assert.ok(Math.abs(stats.center-stats.viewport/2)<1);
        assert.ok(stats.portrait&&stats.controls.every(h=>h>=44)&&stats.aligned&&!stats.overflow);
        assert.ok(stats.layout>=stats.height-1&&stats.footer>stats.form);
        assert.match(stats.background,/marseille-vieux-port\.jpg/);
        assert.equal(await input.getAttribute('inputmode'),'text');
        assert.equal(await entry.locator('.code-entry-slots span').count(),count);
        await input.pressSequentially('a2b');
        assert.equal(await input.inputValue(),'A2B');
        await input.press('Backspace');
        assert.equal(await input.inputValue(),'A2');
        await input.evaluate(el=>{
          el.select();
          const clipboard=new DataTransfer();
          clipboard.setData('text','ab-23 cd');
          el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,bubbles:true,cancelable:true}));
        });
        await page.waitForFunction(() => document.querySelector('#guestCodeStatus')?.textContent==='Code incorrect.' ||
          document.querySelector('#spontaneousAccessStatus')?.textContent==='Code incorrect.');
      }
      assert.deepEqual(submissions,[{action:'verify',pin:'AB23'},{action:'access',code:'AB23CD'}]);
      await page.goto((process.env.V10_TEST_ORIGIN || 'http://127.0.0.1:8766')+'/?admin=1');
      const photographerPin=page.locator('#photographerPin');
      const photographerEntry=photographerPin.locator('..');
      await photographerPin.waitFor();
      await assertValidationAlignment(photographerEntry,page.getByRole('button',{name:'Ouvrir le mode photographe',exact:true}));
      const geometry=await photographerEntry.evaluate(entry=>{
        const bounds=entry.getBoundingClientRect();
        const slots=[...entry.querySelectorAll('.code-entry-slots span')].map(cell=>cell.getBoundingClientRect());
        return {offset:Math.abs(bounds.left+bounds.width/2-innerWidth/2), slots:slots.length,
          aligned:slots.every(cell=>cell.top===slots[0].top&&cell.height>cell.width)};
      });
      assert.ok(geometry.offset<1&&geometry.slots===6&&geometry.aligned,JSON.stringify(geometry));
      assert.equal(await photographerPin.getAttribute('inputmode'),'numeric');
      assert.equal(await photographerPin.getAttribute('type'),'password');
      await photographerPin.pressSequentially('0a3');
      assert.equal(await photographerPin.inputValue(),'03');
      assert.equal(await photographerEntry.locator('.code-entry-slots').textContent(),'••');

      await page.close();
    }
    console.log((useWebKit ? 'WebKit, profil iPhone' : 'Chromium, profils iPhone, Pixel, ordinateur et 320 px') +
      ' : centrage, tactile, saisie, collage et requête unique OK');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
