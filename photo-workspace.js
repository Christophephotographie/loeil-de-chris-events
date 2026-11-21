(() => {
  const $ = id => document.getElementById(id);
  const delay = () => new Promise(resolve => setTimeout(resolve, 0));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const formats = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif'};
  function format(file) {
    return formats[file.type] || file.name?.match(/\.(jpe?g|png|webp|heic|heif)$/i)?.[1].toLowerCase().replace('jpeg','jpg');
  }
  function mime(extension) {
    return Object.keys(formats).find(key => formats[key] === extension);
  }
  let heicModule;
  function heicDecoder(){
    heicModule??=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='./assets/vendor/heic-to-1.4.2.js';
      script.onload=()=>resolve(window.HeicTo);
      script.onerror=()=>{heicModule=null;script.remove();reject(Error('Décodeur HEIC indisponible.'));};
      document.head.append(script);
    });
    return heicModule;
  }

  async function decode(file, converted = false) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.src = url;
      await image.decode();
      return image;
    } catch {
      if(!converted&&['heic','heif'].includes(format(file))){
        try {
          const decoder=await heicDecoder();
          return await decode(await decoder({blob:file,type:'image/jpeg',quality:1}),true);
        } catch {
          throw Error('Fichier HEIC illisible ou non pris en charge. Essayez un export JPEG.');
        }
      }
      throw Error('Le fichier image est illisible.');
    } finally { URL.revokeObjectURL(url); }
  }
  function canvasFor(image, max = Infinity) {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,max/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
    const context = canvas.getContext('2d',{willReadFrequently:true});
    if (!context) throw Error('Mémoire insuffisante pour cette photo.');
    context.drawImage(image,0,0,canvas.width,canvas.height);
    return {canvas,context};
  }
  function encode(canvas, quality) {
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
      if (blob?.size) resolve(blob);
      else reject(Error('Conversion JPEG impossible.'));
    },'image/jpeg',quality));
  }
  async function jpeg(file, max = 2400) {
    const {canvas} = canvasFor(await decode(file),max);
    try { return await encode(canvas,.88); }
    finally { canvas.width=canvas.height=0; }
  }
  function bindImport(form, action) {
    const field=form.querySelector('input[type=file]'), label=form.querySelector('span');
    const reset=()=>{field.value='';label.textContent='Choisir les fichiers';};
    field.addEventListener('change',()=>{
      const count=field.files.length;
      label.textContent=count ? count+' fichier(s) sélectionné(s)' : 'Choisir les fichiers';
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=form.querySelector('button');
      if(button.disabled)return;
      button.disabled=true;
      try {
        await action(Array.from(field.files));
        reset();
      } finally { button.disabled=false; }
    });
    return reset;
  }
  function validate(files) {
    if (!files.length || files.length>100 || files.some(file=>!format(file)||file.size>50*1024*1024)) {
      throw Error('Choisissez 1 à 100 photos JPEG, HEIC, PNG ou WebP de 50 Mio maximum.');
    }
  }
  function explain(error) {
    if ([401,403,'401','403','42501'].includes(error.statusCode ?? error.status ?? error.code) ||
        /jwt|row.level|permission|not authorized|unauthorized/i.test(error.message || '')) {
      return 'Accès refusé ou session expirée. Rouvrez le mode photographe avec votre code.';
    }
    return error.message || 'Erreur de stockage ou de connexion.';
  }
  const luminance=(pixels,i)=>.213*pixels[i]+.715*pixels[i+1]+.072*pixels[i+2];

  async function enhance(file, signal, progress) {
    const image=await decode(file);
    signal.throwIfAborted();
    if (image.naturalWidth*image.naturalHeight>32e6) throw Error('Image trop grande pour une retouche pleine résolution sur cet appareil.');
    const {canvas,context}=canvasFor(image);
    try {
      const frame=context.getImageData(0,0,canvas.width,canvas.height), pixels=frame.data;
      let light=0, dark=0, bright=0, count=0, neutral=0, colorNoise=0, edges=0;
      const balance=[0,0,0];
      const step=4*Math.max(1,Math.floor(pixels.length/4/20000));
      for(let i=0;i<pixels.length;i+=step){
        const [r,g,b]=[pixels[i],pixels[i+1],pixels[i+2]];
        const l=luminance(pixels,i);
        if(i+4<pixels.length&&i/4%canvas.width!==canvas.width-1){
          const delta=Math.abs(l-luminance(pixels,i+4));
          edges+=delta>=12&&delta<38;
          colorNoise+=l<105&&delta<6&&Math.abs((r-b)-(pixels[i+4]-pixels[i+6]))>15;
        }
        light+=l; count++; dark+=l<45; bright+=l>225;
        if(l>45&&l<225&&Math.max(r,g,b)-Math.min(r,g,b)<28){
          balance[0]+=r-l;balance[1]+=g-l;balance[2]+=b-l;neutral++;
        }
      }
      const mean=light/count, exposure=clamp((116-mean)*.32,-18,22);
      const shadow=clamp((dark/count-.17)*42,0,12);
      const highlight=clamp((bright/count-.14)*37,0,10);
      const gain=neutral>count*.18?balance.map(value=>clamp(-value/neutral*.27,-5,5)):[0,0,0];
      const detailBudget=pixels.length<=48e6;
      const denoise=detailBudget&&mean<110&&colorNoise/count>.07;
      const sharpen=detailBudget&&!denoise&&edges/count>.025&&edges/count<.25;
      if(!denoise&&!sharpen&&Math.abs(exposure)+shadow+highlight+gain.reduce((n,x)=>n+Math.abs(x),0)<4)return null;
      const source=denoise||sharpen?new Uint8ClampedArray(pixels):pixels;
      const rowBytes=canvas.width*4;
      const chunks=canvas.width*4*24;
      let changed=false;
      for(let start=0;start<pixels.length;start+=chunks){
        signal.throwIfAborted();
        for(let i=start;i<Math.min(start+chunks,pixels.length);i+=4){
          const lightness=luminance(source,i), value=lightness/255;
          const x=i%rowBytes;
          const hasSides=x>=4&&x+4<rowBytes;
          let detail=0, chroma=false, neighborLight=0;
          if(sharpen&&hasSides&&i>=rowBytes&&i+rowBytes<pixels.length){
            const local=(luminance(source,i-4)+luminance(source,i+4)+
              luminance(source,i-rowBytes)+luminance(source,i+rowBytes))/4;
            const edge=lightness-local;
            if(Math.abs(edge)>=6&&Math.abs(edge)<=27)detail=clamp(edge*.11,-2.5,2.5);
          }
          if(denoise&&hasSides&&lightness<105){
            const left=luminance(source,i-4),right=luminance(source,i+4);
            chroma=Math.max(Math.abs(left-lightness),Math.abs(right-lightness))<6;
            neighborLight=(left+right)/2;
          }
          const mid=4*value*(1-value);
          const amount=exposure*mid+shadow*mid*(1-value)-highlight*mid*value;
          for(let c=0;c<3;c++){
            const original=pixels[i+c];
            // Chroma-only correction leaves brightness and fine texture intact.
            const color=chroma?clamp(((source[i+c-4]+source[i+c+4])/2-neighborLight-
              (source[i+c]-lightness))*.17,-3,3):0;
            pixels[i+c]+=amount+gain[c]*mid+detail+color;
            changed ||= pixels[i+c]!==original;
          }
        }
        progress(Math.round(90*start/pixels.length));
        await delay();
      }
      if(!changed)return null;
      context.putImageData(frame,0,0);
      for(const quality of [.92,.82,.68]){
        signal.throwIfAborted();
        const result=await encode(canvas,quality);
        signal.throwIfAborted();
        if(result.size<=10*1024*1024)return result;
      }
      throw Error('Le JPEG pleine résolution dépasse 10 Mio.');
    } finally {canvas.width=canvas.height=0;}
  }

  let activeDialog=null;
  function closePreview(){
    activeDialog?.close();
  }
  function preview(photo, versions){
    closePreview();
    const dialog=document.createElement('dialog');
    dialog.className='photo-preview-dialog';
    dialog.innerHTML='<form method="dialog"><button>Fermer</button></form><h2></h2><div class="photo-compare"></div><p role="status"></p><button type="button" data-enhance>✨ Sublimer avec IA</button><button type="button" data-cancel hidden>Annuler le traitement</button><div class="photo-choices" hidden><button type="button" class="secondary" data-compare>Agrandir Après</button><button type="button" data-original>Conserver l’original</button><button type="button" data-use>Utiliser la version sublimée</button></div>';
    activeDialog=dialog;
    dialog.querySelector('h2').textContent=photo.name;
    const comparison=dialog.querySelector('.photo-compare'), status=dialog.querySelector('[role=status]');
    const retouch=dialog.querySelector('[data-enhance]'), cancel=dialog.querySelector('[data-cancel]');
    const choices=dialog.querySelector('.photo-choices');
    const zoom=dialog.querySelector('[data-compare]');
    const urls=new Set();
    let job, file, enhanced, compareMode=0;
    zoom.onclick=()=>{
      compareMode=(compareMode+1)%3;
      comparison.children[0].hidden=compareMode===1;
      comparison.children[1].hidden=compareMode===2;
      comparison.classList.toggle('photo-compare-single',compareMode!==0);
      zoom.textContent=['Agrandir Après','Agrandir Avant','Afficher côte à côte'][compareMode];
    };
    function show(blob,label){
      const figure=document.createElement('figure'), image=new Image(), caption=document.createElement('figcaption');
      const url=URL.createObjectURL(blob);
      urls.add(url);
      image.src=url;
      image.alt=label;
      caption.textContent=label;
      figure.append(caption,image);
      comparison.append(figure);
    }
    dialog.addEventListener('close',()=>{
      job?.abort();
      for(const url of urls)URL.revokeObjectURL(url);
      if(activeDialog===dialog)activeDialog=null;
      dialog.remove();
    },{once:true});
    document.body.append(dialog);
    dialog.showModal();
    retouch.hidden=!photo.editable;
    retouch.disabled=true;
    status.textContent='Chargement de l’aperçu…';
    Promise.resolve().then(photo.original).then(async original=>{
      // Normalize HEIC only for display; the original bytes remain in private storage.
      file=original;
      const display=['heic','heif'].includes(format(original))?await jpeg(original,Infinity):original;
      if(!dialog.open)return;
      show(display,'Avant');
      status.textContent='';
      retouch.disabled=false;
    }).catch(error=>{status.textContent=explain(error);});
    retouch.onclick=async()=>{
      retouch.disabled=true;
      cancel.hidden=false;
      choices.hidden=true;
      enhanced=null;
      if(comparison.children.length>1){
        const url=comparison.lastChild.querySelector('img').src;
        URL.revokeObjectURL(url);urls.delete(url);comparison.lastChild.remove();
      }
      compareMode=0;
      comparison.children[0].hidden=false;
      comparison.classList.remove('photo-compare-single');
      zoom.textContent='Agrandir Après';
      job=new AbortController();
      const timeout=setTimeout(()=>job.abort(),45000);
      try {
        status.textContent='Analyse de la photo…';
        enhanced=await enhance(file,job.signal,value=>{status.textContent='Traitement local · '+value+' %';});
        if(enhanced){show(enhanced,'Après');choices.hidden=false;}
        status.textContent=enhanced?'Choisissez la version à publier.':'Aucune amélioration significative proposée.';
      } catch(error) {
        status.textContent=job.signal.aborted?'Traitement annulé ou délai dépassé.':explain(error);
      } finally {
        clearTimeout(timeout);cancel.hidden=true;retouch.disabled=false;
      }
    };
    cancel.onclick=()=>job?.abort();
    dialog.querySelector('[data-original]').onclick=()=>{
      versions.set(photo.id,{original:true});
      dialog.close();
      photo.chosen?.('Original choisi.');
    };
    dialog.querySelector('[data-use]').onclick=()=>{
      versions.set(photo.id,{blob:enhanced});
      dialog.close();
      photo.chosen?.('Version sublimée choisie. Publiez la sélection pour l’enregistrer.');
    };
  }

  function grid(root, {selected, versions, changed}) {
    const urls=new Set();
    const observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        if(!isIntersecting)continue;
        observer.unobserve(target);
        void target.loadPhoto();
      }
    });
    function clear(){
      observer.disconnect();
      for(const url of urls)URL.revokeObjectURL(url);
      urls.clear();
      root.replaceChildren();
    }
    function render(photos){
      clear();
      const ids=new Set(photos.filter(photo=>photo.editable||photo.removable).map(photo=>photo.id));
      for(const id of selected)if(!ids.has(id))selected.delete(id);
      for(const photo of photos){
        const item=document.createElement(root.tagName==='UL'?'li':'figure');
        const title=document.createElement('p'), caption=document.createElement('p');
        title.textContent=photo.name;
        caption.textContent=photo.status+(versions.get(photo.id)?.blob?' · Version sublimée':'');
        if(photo.thumbnail){
          const open=document.createElement('button'), image=new Image();
          open.type='button';open.className='photo-thumbnail';open.setAttribute('aria-label','Agrandir '+photo.name);
          image.alt='Aperçu de '+photo.name;
          open.append(image);item.append(open);
          open.onclick=()=>preview({...photo,chosen:message=>{
          caption.textContent=photo.status+(versions.get(photo.id)?.blob?' · Version sublimée':'');
          photo.chosen?.(message);
        }},versions);
          open.loadPhoto=async()=>{
            try {
              const value=await photo.thumbnail();
              if(!open.isConnected)return;
              if(typeof value==='string')image.src=value;
              else {const url=URL.createObjectURL(value);urls.add(url);image.src=url;}
            } catch {if(open.isConnected)image.alt='Aperçu indisponible';}
          };
          observer.observe(open);
        }
        item.append(title,caption);
        if(photo.editable||photo.removable){
          const label=document.createElement('label'), input=document.createElement('input');
          input.type='checkbox';input.checked=selected.has(photo.id);
          item.classList.toggle('photo-selected',input.checked);
          input.onchange=()=>{
            if(input.checked)selected.add(photo.id);else selected.delete(photo.id);
            item.classList.toggle('photo-selected',input.checked);
            changed();
          };
          label.append(input,' Sélectionner');
          item.append(label);
        }
        if(photo.action){
          const button=document.createElement('button');
          button.type='button';button.className='secondary';
          button.textContent=photo.action.label;button.onclick=photo.action.run;
          item.append(button);
        }
        root.append(item);
      }
      changed();
    }
    return {render,clear};
  }
  window.photoWorkspace={format,mime,jpeg,validate,bindImport,explain,grid,closePreview};
})();
