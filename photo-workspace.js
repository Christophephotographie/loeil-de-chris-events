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
    const reset=()=>{field.value='';label.textContent='Choisir les photos';};
    field.addEventListener('change',()=>{
      const count=field.files.length;
      label.textContent=count ? count+' photo(s) sélectionnée(s)' : 'Choisir les photos';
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

  const retouchMaxEdge = 2400;

  async function enhance(file, signal, progress, reportSize = () => {}) {
    const image=await decode(file);
    signal.throwIfAborted();
    const {canvas,context}=canvasFor(image,retouchMaxEdge);
    reportSize(canvas.width,canvas.height,canvas.width<image.naturalWidth||canvas.height<image.naturalHeight);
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
      throw Error('Le JPEG retouché dépasse 10 Mio.');
    } finally {canvas.width=canvas.height=0;}
  }

  let activeDialog=null;
  function closePreview(){
    activeDialog?.close();
  }
  function lightbox({name,load,label,caption,original,download,guest=false,sequence}){
    closePreview();
    const dialog=document.createElement('dialog');
    dialog.className='photo-preview-dialog';
    dialog.innerHTML='<header><h2></h2><form method="dialog"><button>Fermer</button></form></header><div class="photo-compare"></div><footer><p role="status"></p></footer>';
    const heading=dialog.querySelector('h2'), comparison=dialog.querySelector('.photo-compare');
    dialog.setAttribute('aria-labelledby','photo-lightbox-heading');
    heading.id='photo-lightbox-heading';
    const footer=dialog.querySelector('footer'), status=footer.querySelector('[role=status]');
    heading.textContent=name;
    const urls=[];
    let shown, compare;
    function show(blob,text,first=false){
      const figure=document.createElement('figure'),image=new Image();
      const url=URL.createObjectURL(blob);
      urls.push(url);
      image.src=url;image.alt=text||name;
      if(text){
        const legend=document.createElement('figcaption');
        legend.textContent=text;figure.append(legend);
      }
      figure.append(image);
      if(first)comparison.prepend(figure);else comparison.append(figure);
      return figure;
    }
    function action(text,run){
      const button=document.createElement('button');
      button.type='button';button.textContent=text;button.onclick=run;
      footer.append(button);
      return button;
    }
    let tag;
    if(caption||sequence?.details){
      tag=document.createElement('p');
      tag.className='published-photo-label';tag.textContent=caption;
      heading.after(tag);
    }
    let before;
    if(original||sequence?.details){
      compare=action('Comparer avec l’original',async()=>{
        if(before){
          before.remove();before=null;
          URL.revokeObjectURL(urls.pop());
          compare.textContent='Comparer avec l’original';
          return;
        }
        if(!shown)return;
        compare.disabled=true;
        try{
          const selected=position;
          const source=await (sequence?.details?.(selected).original||original)();
          const display=['heic','heif'].includes(format(source))?await jpeg(source):source;
          if(!dialog.open||selected!==position)return;
          before=show(display,'Avant',true);
          compare.textContent='Afficher la version publiée';
          status.textContent='';
        }catch(error){status.textContent=explain(error);}
        finally{compare.disabled=false;}
      });
      compare.disabled=true;
    }
    let downloadButton;
    let position=sequence?.index, navigationVersion=0, prefetched=new Map();
    const counts=document.createElement('p');
    let strip, frames, thumbnailObserver, previous, nextButton, transitionDirection=0;
    const thumbnailUrls=[];
    const thumbnails=[];
    function syncSequence(){
      if(!sequence)return;
      counts.textContent=(position+1)+' / '+sequence.length();
      previous.disabled=position===0;
      nextButton.disabled=position+1>=sequence.length()&&!sequence.more?.();
      while(thumbnails.length<sequence.length()){
        const index=thumbnails.length;
        const button=document.createElement('button'),image=new Image();
        button.type='button';
        button.setAttribute('aria-label','Afficher la photo '+(index+1));
        image.alt='';
        button.append(image);strip.append(button);thumbnails.push(button);
        button.onclick=()=>select(index);
        thumbnailObserver.observe(button);
      }
      for(const [index,button] of thumbnails.entries()){
        if(index===position)button.setAttribute('aria-current','true');
        else button.removeAttribute('aria-current');
      }
      const active=thumbnails[position];
      if(active)strip.scrollLeft+=active.getBoundingClientRect().left-strip.getBoundingClientRect().left-
        (strip.clientWidth-active.offsetWidth)/2;
    }
    function showCurrent(){
      const version=++navigationVersion;
      const selected=position;
      const direction=transitionDirection;
      const details=sequence?.details?.(selected);
      if(details){heading.textContent=details.name;tag.textContent=details.caption;}
      syncSequence();
      status.textContent='Chargement de la photo…';
      if(downloadButton)downloadButton.disabled=true;
      for(const url of urls.splice(0))URL.revokeObjectURL(url);
      comparison.replaceChildren();
      before=null;
      if(compare){compare.disabled=true;compare.textContent='Comparer avec l’original';}
      const cached=prefetched.get(selected);
      Promise.resolve().then(async()=>{
        if(!sequence)return load();
        const blob=await cached;
        if(!blob)return sequence.load(selected);
        await sequence.verify?.(selected);
        return blob;
      }).then(blob=>{
        if(!dialog.open||version!==navigationVersion)return;
        shown=show(blob,details?.label||label);
        if(direction&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
          shown.animate([{transform:'translateX('+(direction*32)+'px)',opacity:.65},{transform:'none',opacity:1}],{duration:150,easing:'ease-out'});
        }
        status.textContent='';
        if(compare){compare.disabled=false;compare.hidden=details?!details.original:false;}
        if(downloadButton){
          downloadButton.disabled=false;
        }
        if(sequence){
          const adjacent=new Map();
          for(const next of [selected-1,selected+1]){
            if(next>=0&&next<sequence.length())adjacent.set(next,
              prefetched.get(next)||sequence.load(next).catch(()=>null));
          }
          prefetched=adjacent;
        }
      }).catch(error=>{
        if(dialog.open&&version===navigationVersion)status.textContent=explain(error);
      });
    }
    function select(index){
      if(index===position||index<0||index>=sequence.length())return;
      transitionDirection=Math.sign(index-position);
      position=index;showCurrent();
    }
    async function step(direction){
      const initial=position;
      const next=initial+direction;
      if(next>=sequence.length())await sequence.extend?.();
      if(!dialog.open||initial!==position)return;
      select(next);
      syncSequence();
    }
    if(sequence){
      dialog.classList.add('photo-sequence');
      counts.setAttribute('aria-live','polite');
      frames=document.createElement('div');frames.className='viewer-frames';
      strip=document.createElement('div');strip.className='viewer-thumbnails';
      strip.setAttribute('role','group');strip.setAttribute('aria-label','Miniatures des photos');
      strip.tabIndex=0;
      frames.append(counts,strip);footer.prepend(frames);
      strip.addEventListener('wheel',event=>{
        if(event.ctrlKey||Math.abs(event.deltaX)>Math.abs(event.deltaY)||strip.scrollWidth<=strip.clientWidth)return;
        event.preventDefault();
        strip.scrollLeft+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?strip.clientWidth:1);
      },{passive:false});
      thumbnailObserver=new IntersectionObserver(entries=>{
        for(const {target,isIntersecting} of entries){
          if(!isIntersecting)continue;
          thumbnailObserver.unobserve(target);
          const index=thumbnails.indexOf(target);
          Promise.resolve().then(()=>sequence.thumbnail?.(index)||sequence.load(index)).then(value=>{
            if(!dialog.open)return;
            const url=typeof value==='string'?value:URL.createObjectURL(value);
            if(typeof value!=='string')thumbnailUrls.push(url);
            target.firstChild.src=url;
          }).catch(()=>{});
        }
      },{root:strip});
      function arrow(label,direction){
        const button=document.createElement('button');
        button.type='button';button.className='viewer-arrow '+(direction<0?'viewer-previous':'viewer-next');
        button.setAttribute('aria-label',label);
        button.onclick=()=>void step(direction);
        comparison.after(button);
        return button;
      }
      previous=arrow('Photo précédente',-1);
      nextButton=arrow('Photo suivante',1);
      let start;
      const reset=()=>{
        start=null;
        comparison.style.removeProperty('--viewer-drag');
      };
      comparison.addEventListener('pointerdown',event=>{
        if(!event.isPrimary){reset();return;}
        if(event.pointerType==='mouse'||(window.visualViewport?.scale||1)>1.01)return;
        start={x:event.clientX,y:event.clientY,id:event.pointerId};
        if(event.isTrusted)comparison.setPointerCapture(event.pointerId);
      });
      comparison.addEventListener('pointermove',event=>{
        if(!start||event.pointerId!==start.id)return;
        const dx=event.clientX-start.x,dy=event.clientY-start.y;
        if(Math.abs(dx)>Math.abs(dy))comparison.style.setProperty('--viewer-drag',dx*.7+'px');
        else comparison.style.removeProperty('--viewer-drag');
      });
      comparison.addEventListener('pointercancel',reset);
      comparison.addEventListener('pointerup',event=>{
        if(!start||event.pointerId!==start.id)return;
        const dx=event.clientX-start.x,dy=event.clientY-start.y;
        reset();
        if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy))void step(dx<0?1:-1);
      });
      comparison.classList.add('photo-swipe');
      dialog.addEventListener('keydown',event=>{
        if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
        event.preventDefault();void step(event.key==='ArrowRight'?1:-1);
      });
    }
    if(guest){
      dialog.classList.add('guest-photo-lightbox');
      footer.append(dialog.querySelector('form'));
      status.textContent='';
    }
    if(download||sequence){
      const button=downloadButton=action('Télécharger',async()=>{
        button.disabled=true;
        const version=navigationVersion;
        status.textContent='Préparation du téléchargement…';
        try{
          const message=await (sequence?sequence.download(position):download());
          if(dialog.open&&version===navigationVersion)status.textContent=message||'';
        }catch(error){
          if(dialog.open&&version===navigationVersion)status.textContent=explain(error);
        }finally{
          if(dialog.open&&version===navigationVersion&&shown?.isConnected)button.disabled=false;
        }
      });
    }
    if(downloadButton)downloadButton.disabled=true;
    dialog.addEventListener('close',()=>{
      thumbnailObserver?.disconnect();
      for(const url of [...urls,...thumbnailUrls])URL.revokeObjectURL(url);
      if(activeDialog===dialog)activeDialog=null;
      dialog.remove();
      sequence?.closed();
    },{once:true});
    activeDialog=dialog;
    document.body.append(dialog);
    dialog.showModal();
    showCurrent();
  }

  function publishedPreview(photo,photos,open,gridImages){
    function details(index){
      const item=photos[index],version=item.publishedVersion;
      return {name:item.name,
        label:version==='enhanced'?'Après':version==='original'?'Avant':'JPEG publié',
        caption:version?'Version publiée':'Version publiée · choix historique non renseigné',
        original:version==='original'?null:item.original};
    }
    const scroll=window.scrollY;
    lightbox({name:photo.name,guest:true,sequence:{
      index:photos.indexOf(photo),length:()=>photos.length,details,
      load:index=>photos[index].thumbnail(),
      thumbnail:index=>gridImages.get(photos[index].id)?.getAttribute('src'),
      async download(index){
        const blob=await photos[index].thumbnail();
        const url=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=url;link.download=photos[index].name.replace(/\.[^.]+$/, '')+'.jpg';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
        return 'Téléchargement lancé.';
      },
      closed:()=>{open.focus({preventScroll:true});window.scrollTo(0,scroll);}
    }});
  }

  function preview(photo, versions){
    closePreview();
    const dialog=document.createElement('dialog');
    dialog.className='photo-preview-dialog';
    dialog.innerHTML='<header><h2></h2><form method="dialog"><button>Fermer</button></form></header><div class="photo-compare"></div><footer><p role="status"></p><button type="button" data-enhance>✨ Sublimer avec IA</button><button type="button" data-cancel hidden>Annuler le traitement</button><div class="photo-choices" hidden><button type="button" class="secondary" data-compare>Agrandir Après</button><button type="button" data-original>Conserver l’original</button><button type="button" data-use>Utiliser la version sublimée</button></div></footer>';
    activeDialog=dialog;
    dialog.querySelector('h2').textContent=photo.name;
    const comparison=dialog.querySelector('.photo-compare'), status=dialog.querySelector('[role=status]');
    const retouch=dialog.querySelector('[data-enhance]'), cancel=dialog.querySelector('[data-cancel]');
    const choices=dialog.querySelector('.photo-choices');
    const zoom=dialog.querySelector('[data-compare]');
    const urls=new Set();
    let job, file, enhanced, outputNote, compareMode=0;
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
      const display=['heic','heif'].includes(format(original))?await jpeg(original):original;
      if(!dialog.open)return;
      show(display,'Avant');
      const saved=versions.get(photo.id);
      if(saved?.blob){
        enhanced=saved.blob;show(enhanced,'Après');choices.hidden=false;
      }
      outputNote=saved?.outputNote;
      status.textContent=saved?.pending?['Choisissez la version à publier.',outputNote].filter(Boolean).join(' '):outputNote||'';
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
        outputNote='';
        enhanced=await enhance(file,job.signal,value=>{status.textContent='Traitement local · '+value+' %';},(width,height,reduced)=>{
          if(reduced)outputNote='JPEG retouché de '+width+' × '+height+' px pour la galerie. Original conservé pour l’impression.';
        });
        if(enhanced){
          versions.set(photo.id,{pending:true,blob:enhanced,outputNote});
          photo.chosen?.('Choisissez la version de '+photo.name+' avant publication.');
          show(enhanced,'Après');choices.hidden=false;
        }
        status.textContent=enhanced?['Choisissez la version à publier.',outputNote].filter(Boolean).join(' '):'Aucune amélioration significative proposée.';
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
      versions.set(photo.id,{blob:enhanced,outputNote});
      dialog.close();
      photo.chosen?.('Version sublimée choisie. Publiez la sélection pour l’enregistrer.');
    };
  }

  const versionLabel=version=>version?.pending?' · Version à choisir':version?.blob?' · Version sublimée':'';
  const groupOrder=['draft','pending','published','withdrawn','staging','deleting'];
  const groupTitles={draft:'Brouillons',pending:'Brouillons',published:'Photos publiées',withdrawn:'Photos retirées',staging:'Imports incomplets',deleting:'Suppressions à terminer'};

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
      const ids=new Set(photos.filter(photo=>photo.editable).map(photo=>photo.id));
      for(const id of selected)if(!ids.has(id))selected.delete(id);
      const grouped=photos.some(photo=>photo.group);
      if(grouped)photos=[...photos].sort((a,b)=>groupOrder.indexOf(a.group)-groupOrder.indexOf(b.group));
      const published=photos.filter(photo=>photo.published&&photo.thumbnail);
      const gridImages=new Map();
      let group;
      for(const photo of photos){
        if(photo.group&&photo.group!==group){
          group=photo.group;
          const heading=document.createElement(root.tagName==='UL'?'li':'div');
          heading.className='photo-group-heading';
          heading.setAttribute('role','heading');heading.setAttribute('aria-level','3');
          heading.textContent=groupTitles[group];
          root.append(heading);
        }
        const item=document.createElement(root.tagName==='UL'?'li':'figure');
        const title=document.createElement('p'), caption=document.createElement('p');
        title.textContent=title.title=photo.name;
        title.className='photo-filename';
        caption.textContent=photo.status+versionLabel(versions.get(photo.id));
        if(photo.thumbnail){
          const open=document.createElement('button'), image=new Image();
          open.type='button';open.className='photo-thumbnail';open.setAttribute('aria-label','Agrandir '+photo.name);
          image.alt='Aperçu de '+photo.name;
          open.append(image);item.append(open);
          gridImages.set(photo.id,image);
          open.onclick=()=>photo.published?publishedPreview(photo,published,open,gridImages):preview({...photo,chosen:message=>{
          caption.textContent=photo.status+versionLabel(versions.get(photo.id));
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
        if(photo.editable){
          const label=document.createElement('label'), input=document.createElement('input');
          input.type='checkbox';input.checked=selected.has(photo.id);
          item.classList.toggle('photo-selected',input.checked);
          input.onchange=()=>{
            if(input.checked)selected.add(photo.id);else selected.delete(photo.id);
            item.classList.toggle('photo-selected',input.checked);
            changed();
          };
          input.setAttribute('aria-label','Sélectionner '+photo.name);
          label.className='photo-selection';
          label.append(input);
          item.append(label);
        }
        for(const action of [photo.action,photo.deleteAction].filter(Boolean)){
          const button=document.createElement('button');
          button.type='button';button.className='secondary';
          button.textContent=action.label;button.onclick=action.run;
          if(action===photo.deleteAction)button.classList.add('photo-delete');
          item.append(button);
        }
        root.append(item);
      }
      changed();
    }
    return {render,clear};
  }
    async function publishBatch(rows,{target,versions,status,available,apply,onSuccess}){
    const errors=[];
    let count=0;
    for(const [index,row] of rows.entries()){
      if(!available()){errors.push('Session expirée.');break;}
      status.textContent=(target==='published'?'Publication':'Retrait')+' · '+(index+1)+' / '+rows.length;
      try{
        await apply(row,versions.get(row.id));
        count++;onSuccess(row.id);
      }catch(error){errors.push(row.name+' : '+explain(error));}
    }
    return count+' photo(s) '+(target==='published'?'publiée(s)':'retirée(s)')+'. '+errors.join(' | ');
  }
  function confirmBatch(rows,target,versions,status){
    if(!rows.length)return false;
    if(target==='published'&&rows.some(row=>versions.get(row.id)?.pending)){
      status.textContent='Ouvrez les photos marquées « Version à choisir », puis choisissez l’original ou la version sublimée.';
      return false;
    }
    return confirm((target==='published'?'Publier ':'Retirer ')+rows.length+' photo(s) ?');
  }
  window.photoWorkspace={format,mime,jpeg,validate,bindImport,explain,grid,closePreview,lightbox,publishBatch,confirmBatch};
})();
