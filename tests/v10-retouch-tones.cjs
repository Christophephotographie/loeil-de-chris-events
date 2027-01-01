const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright-core');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined,args:['--no-sandbox']});
 try {
  const page=await browser.newPage();
  await page.setContent('<main id="photos"></main>');
  await page.addScriptTag({path:'photo-workspace.js'});
  const asset=readFileSync('assets/marseille-vieux-port.jpg').toString('base64');
  const results=await page.evaluate(async asset=>{
    function solid(rgb,width=32,height=24){
      const canvas=document.createElement('canvas'), cx=canvas.getContext('2d');
      canvas.width=width;canvas.height=height;
      cx.fillStyle='rgb('+rgb.join(',')+')';cx.fillRect(0,0,width,height);
      return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    }
    async function read(img){
      await img.decode();
      const canvas=document.createElement('canvas'),cx=canvas.getContext('2d');
      canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;cx.drawImage(img,0,0);
      return [canvas.width,canvas.height,...cx.getImageData(0,0,1,1).data.slice(0,3)];
    }
    const root=document.getElementById('photos');
    const grid=window.photoWorkspace.grid(root,{selected:new Set(),versions:new Map(),changed:()=>{}});
    const tests=[
      ['sous-exposé',await solid([35,35,35])],
      ['surexposé avec nuances',await solid([226,226,226])],
      ['hautes lumières écrêtées',await solid([255,255,255])],
      ['correctement exposé',await solid([116,116,116])],
      ['haute résolution',await solid([35,35,35],4000,3000)],
      ['Marseille noir et blanc',new Blob([Uint8Array.from(atob(asset),c=>c.charCodeAt(0))],{type:'image/jpeg'})]
    ];
    const results=[];
    for(const [name,blob] of tests){
      grid.render([{id:name,name,status:'Brouillon',original:()=>blob,thumbnail:()=>blob,editable:true}]);
      root.querySelector('button').click();
      const dialog=document.querySelector('dialog[open]'),button=dialog.querySelector('[data-enhance]');
      for(let n=0;button.disabled&&n<100;n++)await new Promise(r=>setTimeout(r,10));
      button.click();
      for(let n=0;button.disabled&&n<4600;n++)await new Promise(r=>setTimeout(r,10));
      if(button.disabled)throw Error('Timed out waiting for photo retouching.');
      results.push([name,await Promise.all([...dialog.querySelectorAll('img')].map(read)),dialog.querySelector('[role=status]').textContent]);
      dialog.close();
      await new Promise(r=>setTimeout(r,0));
    }
    return results;
  },asset);
  const byName=new Map(results);
  const [under,broughtUp]=byName.get('sous-exposé');
  assert.ok(broughtUp[2]>under[2]);
  const [over,broughtDown]=byName.get('surexposé avec nuances');
  assert.ok(broughtDown[2]<over[2]);
  assert.equal(byName.get('hautes lumières écrêtées').length,1);
  assert.equal(byName.get('correctement exposé').length,1);
  const [,wide,notice]=results.find(([name])=>name==='haute résolution');
  assert.deepEqual(wide.map(view=>view.slice(0,2)),[[4000,3000],[2400,1800]]);
  assert.match(notice,/2400 × 1800 px.*Original conservé pour l’impression/);
  assert.ok(wide[1][2]>wide[0][2]);
  for(const [name,views] of results){
    if(name==='haute résolution')continue;
    for(const view of views){
      assert.deepEqual(view.slice(0,2),views[0].slice(0,2));
      assert.equal(view[2],view[3]);assert.equal(view[3],view[4]);
    }
  }
  console.log('OK : sous-exposition, surexposition, écrêtage, exposition correcte, fichier réel Marseille noir et blanc.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
