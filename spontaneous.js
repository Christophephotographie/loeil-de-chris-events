(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.spontaneousConfig;
  const accessForm = $('spontaneousAccess');
  const accessStatus = $('spontaneousAccessStatus');
  const pinInput = $('spontaneousPin');
  const selfiePanel = $('spontaneousSelfie');
  let accessAttempt = 0;
  let accessDeadline = 0;
  let accessWallDeadline = 0;
  let accessTimer;

  async function dailyAccess(payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const endpoint = token ? new URL('/functions/v1/spontaneous-access', config.url) : config.accessUrl;
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          credentials: 'omit',
          cache: 'no-store',
          signal: controller.signal
        });
        break;
      } catch (error) {
        if (attempt === 1) throw error;
      } finally {
        clearTimeout(timeout);
      }
    }
    if (!response) throw Error('La vérification du code est indisponible.');
    return { response, data: await response.json() };
  }

  const table = 'spontaneous_photos';
  const originals = 'spontaneous-originals';
  const downloads = 'spontaneous-downloads';
  const status = $('spontaneousStatus');
  const video = $('spontaneousVideo');
  const canvas = $('spontaneousCapture');
  const consent = $('spontaneousConsent');
  const take = $('spontaneousTake');
  const clear = $('spontaneousClear');
  const validate = $('spontaneousValidate');
  let cameraAttempt = 0;

  function stopSelfiePreview() {
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    validate.hidden = validate.disabled = true;
    take.hidden = false;
    take.disabled = !hasAccess() || !consent.checked;
    clear.textContent = 'Effacer le selfie';
  }

  function clearSelfie() {
    cameraAttempt += 1;
    stopSelfiePreview();
    canvas.width = canvas.height = 0;
    canvas.hidden = true;
    clear.disabled = true;
    status.textContent = '';
  }

  function resetVisitor() {
    consent.checked = false;
    clearSelfie();
  }

  function lockAccess(message = '') {
    accessAttempt += 1;
    clearTimeout(accessTimer);
    accessDeadline = accessWallDeadline = 0;
    accessForm.hidden = false;
    accessForm.querySelector('button').disabled = false;
    pinInput.value = '';
    pinInput.dispatchEvent(new Event('input'));
    accessStatus.textContent = message;
    selfiePanel.hidden = true;
    resetVisitor();
  }

  function hasAccess() {
    return performance.now() < accessDeadline && Date.now() < accessWallDeadline;
  }

  accessForm.onsubmit = async (event) => {
    event.preventDefault();
    const button = accessForm.querySelector('button');
    if (button.disabled || $('spontaneousGuest').hidden || !/^[A-Z0-9]{4}$/.test(pinInput.value)) return;
    if (!config?.accessUrl) {
      accessStatus.textContent = 'La vérification du code est indisponible.';
      return;
    }
    const attempt = ++accessAttempt;
    const sentAt = performance.now();
    const sentWall = Date.now();
    button.disabled = true;
    const pin = pinInput.value;
    pinInput.value = '';
    pinInput.dispatchEvent(new Event('input'));
    accessStatus.textContent = 'Vérification…';
    try {
      const { response, data } = await dailyAccess({ action: 'verify', pin });
      if (attempt !== accessAttempt) return;
      if (response.status === 423) {
        accessStatus.textContent = 'Diffusion temporairement suspendue';
        return;
      }
      if (response.status === 429) {
        accessStatus.textContent = 'Trop de tentatives depuis ce réseau. Réessayez dans ' +
          Math.max(1, Math.ceil(data.retry_after / 60)) + ' min.';
        return;
      }
      if (!response.ok || !Number.isFinite(data.valid_for_ms)) {
        accessStatus.textContent = response.status === 403
          ? 'Code incorrect.' : 'La vérification du code est indisponible.';
        return;
      }
      accessDeadline = sentAt + data.valid_for_ms;
      accessWallDeadline = sentWall + data.valid_for_ms;
      if (!hasAccess()) {
        lockAccess('Le code a expiré. Saisissez le nouveau code du jour.');
        return;
      }
      accessStatus.textContent = '';
      accessForm.hidden = true;
      selfiePanel.hidden = false;
      consent.focus();
      accessTimer = setTimeout(() => lockAccess('Saisissez le nouveau code du jour.'),
        accessDeadline - performance.now());
    } catch {
      if (attempt === accessAttempt) accessStatus.textContent = 'La vérification du code est indisponible.';
    } finally {
      if (attempt === accessAttempt) button.disabled = false;
    }
  };

  pinInput.addEventListener('code:complete', () => accessForm.requestSubmit());
  document.addEventListener('guest:viewchange', ({detail}) => {
    if (detail.previous === '#photos-spontanees') lockAccess();
  });
  document.addEventListener('guest:diffusion', ({detail}) => {
    if (detail) lockAccess('Diffusion temporairement suspendue');
    else if (accessStatus.textContent === 'Diffusion temporairement suspendue') accessStatus.textContent = '';
  });
  consent.onchange = clearSelfie;
  clear.onclick = clearSelfie;
  take.onclick = async () => {
    if (take.disabled || !hasAccess() || !consent.checked) return;
    clearSelfie();
    const attempt = cameraAttempt;
    const current = () => attempt === cameraAttempt && hasAccess() && consent.checked;
    take.disabled = true;
    clear.disabled = false;
    clear.textContent = 'Annuler';
    status.textContent = 'Ouverture de la caméra…';
    let stream, timeout, previewReady = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (!current()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      await Promise.race([
        video.play(),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(Error('Caméra trop lente.')), 8000);
        }),
      ]);
      if (!current()) return;
      if (!video.videoWidth || !video.videoHeight) throw Error();
      previewReady = true;
      take.hidden = true;
      validate.hidden = validate.disabled = false;
      status.textContent = 'Cadrez votre visage, puis validez le selfie.';
    } catch {
      if (current()) {
        clear.disabled = true;
        status.textContent = 'Caméra indisponible. Vérifiez les permissions de votre navigateur.';
      }
    } finally {
      clearTimeout(timeout);
      if (!previewReady) {
        if (attempt === cameraAttempt) stopSelfiePreview();
        else stream?.getTracks().forEach((track) => track.stop());
      }
    }
  };
  validate.onclick = () => {
    if (validate.disabled || !hasAccess() || !consent.checked ||
        !video.srcObject || !video.videoWidth || !video.videoHeight) return;
    try {
      canvas.width = Math.min(640, video.videoWidth);
      canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.hidden = false;
      status.textContent = 'Selfie capturé sur cet appareil.';
      stopSelfiePreview();
    } catch {
      clearSelfie();
      status.textContent = 'La capture a échoué. Vous pouvez réessayer.';
    }
  };
  window.addEventListener('pagehide', () => lockAccess());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetVisitor();
    else if (!selfiePanel.hidden && !hasAccess()) lockAccess('Saisissez le nouveau code du jour.');
  });

  if (!$('spontaneousAdmin') || !(location.pathname.replace(/\/$/, '') === '/photographe' ||
      new URLSearchParams(location.search).has('admin'))) return;

  const backend = window.loeilPhotographerClient;
  const adminPanel = $('spontaneousAdmin');
  const adminStatus = $('spontaneousAdminStatus');
  const manage = $('spontaneousManage');

  let photographer = null;
  function updateAdminVisibility() {
    adminPanel.hidden = !photographer || location.hash !== '#admin-photos';
  }
  window.addEventListener('hashchange', updateAdminVisibility);
  updateAdminVisibility();
  if (!backend) return;

  let busy = false;
  let adminLoad = 0;
  let adminPage = 0;
  const pageSize = 50;

  function requireSuccess(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  async function changeState(id, from, to, attributes={}) {
    requireSuccess(await backend.from(table).update({ status: to, ...attributes }).eq('id', id)
      .eq('status', from).select('id').single());
  }

  async function removePhoto(row) {
    if (row.status !== 'deleting') await changeState(row.id, row.status, 'deleting');
    const prefix = row.photographer_id + '/' + row.id;
    requireSuccess(await backend.storage.from(downloads).remove([prefix + '.jpg']));
    requireSuccess(await backend.storage.from(originals).remove([prefix]));
    requireSuccess(await backend.from(table).delete().eq('id', row.id)
      .eq('status', 'deleting').select('id').single());
  }

  async function runAdmin(action) {
    if (busy || !photographer) return;
    busy = true;
    manage.disabled = true;
    adminStatus.textContent = 'Opération en cours…';
    try {
      adminStatus.textContent = await action();
    } catch (error) {
      adminStatus.textContent = 'Opération interrompue. ' + workspace.explain(error);
    } finally {
      busy = false;
      await loadAdmin();
      manage.disabled = false;
    }
  }

  const workspace=window.photoWorkspace;
  const selected=new Set(), versions=new Map();
  let photoRows=[];
  const publishButton=$('publishInstantSelection');
  const photoGrid=workspace.grid($('spontaneousRows'),{selected,versions,changed:updateSelection});
  const editable=row=>row.status==='draft'&&Date.parse(row.taken_at)+86400000>Date.now();
  function updateSelection(){
    publishButton.disabled=busy||!photoRows.some(row=>selected.has(row.id)&&editable(row));
  }
  async function original(row){
    const data=requireSuccess(await backend.storage.from(originals).download(row.photographer_id+'/'+row.id));
    return new File([data],row.filename,{type:data.type});
  }
  function photoCard(row){
    const key=row.photographer_id+'/'+row.id+'.jpg';
    const statuses={staging:'Import incomplet',draft:'Brouillon',published:'Publiée',withdrawn:'Retirée',deleting:'Suppression à terminer'};
    const expired=Date.parse(row.taken_at)+86400000<=Date.now();
    return {
      id:row.id,name:row.filename,status:expired&&row.status==='published'?'Expirée':statuses[row.status],
      editable:editable(row),published:row.status==='published',publishedVersion:row.published_version,group:row.status,
      thumbnail:['draft','published','withdrawn'].includes(row.status)
        ? async()=>requireSuccess(await backend.storage.from(downloads).download(key)) : null,
      original:()=>original(row),
      chosen:message=>{adminStatus.textContent=message;},
      action:row.status==='withdrawn'&&!expired?{label:'Remettre en brouillon',run:()=>{
        void runAdmin(async()=>{await changeState(row.id,'withdrawn','draft');return 'Photo remise en brouillon.';});
      }}:row.status==='published'?{label:'Retirer',run:()=>publishSelection('withdrawn',row)}:null,
      deleteAction:{label:row.status==='deleting'?'Terminer la suppression':'Supprimer',run:()=>{
        if(!confirm('Supprimer définitivement cette photo et son original ?'))return;
        void runAdmin(async()=>{await removePhoto(row);versions.delete(row.id);return 'Photo supprimée.';});
      }}
    };
  }
  function publishSelection(target,photo=null){
    if(busy||!photographer)return;
    const rows=target==='published'?photoRows.filter(row=>selected.has(row.id)&&editable(row)):[photo].filter(row=>row?.status==='published');
    const batch=rows.map(row=>({...row,name:row.filename}));
    if(!workspace.confirmBatch(batch,target,versions,adminStatus))return;
    const owner=photographer;
    void runAdmin(()=>workspace.publishBatch(batch,{
      target,versions,status:adminStatus,available:()=>photographer===owner,
      apply:async (row,version)=>{
        if(target==='published'&&version){
          const blob=version.blob||await workspace.jpeg(await original(row));
          requireSuccess(await backend.storage.from(downloads).update(owner+'/'+row.id+'.jpg',blob,{contentType:'image/jpeg',cacheControl:'0'}));
        }
        const attributes=target==='published'?{
          published_version:version?(version.blob?'enhanced':'original'):row.published_version??null
        }:{};
        await changeState(row.id,row.status,target,attributes);
      },
      onSuccess:id=>{selected.delete(id);versions.delete(id);}
    }));
  }
  publishButton.onclick=()=>publishSelection('published');
  updateSelection();

  async function loadAdmin() {
    const attempt = ++adminLoad;
    manage.hidden = !photographer;
    if (!photographer) {
      photoRows=[];photoGrid.clear();updateSelection();
      return;
    }
    try {
      const from = pageSize * adminPage;
      const rows = requireSuccess(await backend.from(table)
        .select('id,photographer_id,filename,status,taken_at,published_version')
        .order('created_at', { ascending: false }).order('id').range(from, from + pageSize));
      if (attempt !== adminLoad) return;
      if (!rows.length && adminPage > 0) {
        adminPage -= 1;
        return loadAdmin();
      }
      photoRows=rows.slice(0,pageSize);
      photoGrid.render(photoRows.map(photoCard));
      $('spontaneousPrev').disabled = adminPage === 0;
      $('spontaneousNext').disabled = rows.length <= pageSize;
    } catch (error) {
      if (attempt === adminLoad) adminStatus.textContent = 'Liste indisponible. ' + error.message;
    }
  }

  $('spontaneousPrev').onclick = () => { adminPage -= 1; void loadAdmin(); };
  $('spontaneousNext').onclick = () => { adminPage += 1; void loadAdmin(); };
  const resetImport=workspace.bindImport($('spontaneousImport'),async files=>{
    const owner=photographer;
    await runAdmin(async()=>{
      workspace.validate(files);
      let imported=0;
      const failed=[];
      for(const [index,file] of files.entries()){
        if(photographer!==owner){failed.push('Session expirée.');break;}
        const id=crypto.randomUUID(),prefix=owner+'/'+id;
        adminStatus.textContent='Import · '+(index+1)+' / '+files.length+' · '+file.name;
        try{
          const derivative=await workspace.jpeg(file);
          requireSuccess(await backend.from(table).insert({id,photographer_id:owner,filename:file.name}));
          requireSuccess(await backend.storage.from(originals).upload(prefix,file,{contentType:workspace.mime(workspace.format(file))}));
          requireSuccess(await backend.storage.from(downloads).upload(prefix+'.jpg',derivative,{contentType:'image/jpeg',cacheControl:'0'}));
          await changeState(id,'staging','draft');
          imported++;
        }catch(error){failed.push(file.name+' : '+workspace.explain(error));}
      }
      adminPage=0;
      return imported+' photo(s) importée(s) en brouillon. '+failed.join(' | ');
    });
  });

  const dailyCode = $('spontaneousDailyCode');
  let codeRefresh;
  let codeRequest = 0;

  function hideDailyCode() {
    clearTimeout(codeRefresh);
    codeRequest += 1;
    dailyCode.textContent = '';
    dailyCode.hidden = true;
  }

  async function showDailyCode(session) {
    hideDailyCode();
    const attempt = codeRequest;
    dailyCode.hidden = !photographer;
    if (!photographer || !session) return;

    const sentAt = performance.now();
    try {
      const { response, data } = await dailyAccess({ action: 'photographer' }, session.access_token);
      if (attempt !== codeRequest) return;
      if (!response.ok || !Number.isFinite(data.valid_for_ms) || !/^[A-Z0-9]{4}$/.test(data.pin)) throw Error();
      const remaining = data.valid_for_ms - (performance.now() - sentAt);
      if (remaining > 0) dailyCode.textContent = 'Code du jour · ' + data.pin;
      codeRefresh = setTimeout(() => showDailyCode(session), Math.max(1000, remaining));
    } catch {
      if (attempt !== codeRequest) return;
      dailyCode.textContent = 'Code du jour indisponible.';
      codeRefresh = setTimeout(() => showDailyCode(session), 30000);
    }
  }

  document.addEventListener('photographer:session', ({ detail: session }) => {
    const next = session?.user_id || null;
    if (next !== photographer) {
      hideDailyCode();
      photoGrid.clear();
      photoRows=[];selected.clear();versions.clear();resetImport();
      workspace.closePreview();
      adminPage = 0;
      updateSelection();
    }
    photographer = next;
    updateAdminVisibility();
    setTimeout(() => {
      void showDailyCode(session);
      void loadAdmin();
    }, 0);
  });
})();
