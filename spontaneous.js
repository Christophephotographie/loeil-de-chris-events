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
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      credentials: 'omit',
      cache: 'no-store'
    });
    return { response, data: await response.json() };
  }

  const table = 'spontaneous_photos';
  const originals = 'spontaneous-originals';
  const downloads = 'spontaneous-downloads';
  const maxFiles = 100;
  const maxFileSize = 50 * 1024 * 1024;
  const status = $('spontaneousStatus');
  const video = $('spontaneousVideo');
  const canvas = $('spontaneousCapture');
  const consent = $('spontaneousConsent');
  let cameraAttempt = 0;

  function clearSelfie() {
    cameraAttempt += 1;
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    canvas.width = canvas.height = 0;
    canvas.hidden = true;
    $('spontaneousTake').disabled = true;
    $('spontaneousCamera').disabled = !consent.checked;
    $('spontaneousClear').disabled = true;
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
  consent.onchange = clearSelfie;
  $('spontaneousClear').onclick = clearSelfie;
  $('spontaneousCamera').onclick = async () => {
    if (!hasAccess() || !consent.checked) return;
    clearSelfie();
    const attempt = cameraAttempt;
    $('spontaneousCamera').disabled = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (attempt !== cameraAttempt || !hasAccess() || !consent.checked) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      $('spontaneousTake').disabled = false;
      $('spontaneousClear').disabled = false;
    } catch {
      if (attempt !== cameraAttempt) return;
      clearSelfie();
      status.textContent = 'Caméra indisponible. Vérifiez les permissions de votre navigateur.';
    }
  };
  $('spontaneousTake').onclick = () => {
    if (!hasAccess() || !consent.checked || !video.srcObject || !video.videoWidth) return;
    canvas.width = Math.min(640, video.videoWidth);
    canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.hidden = false;
    video.srcObject.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    $('spontaneousTake').disabled = true;
    $('spontaneousCamera').disabled = false;
    status.textContent = 'Selfie capturé sur cet appareil.';
  };
  window.addEventListener('pagehide', () => lockAccess());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetVisitor();
    else if (!selfiePanel.hidden && !hasAccess()) lockAccess('Saisissez le nouveau code du jour.');
  });

  if (!$('spontaneousAdmin') || !(location.pathname.replace(/\/$/, '') === '/photographe' ||
      new URLSearchParams(location.search).has('admin'))) return;

  const backend = config && window.supabase.createClient(config.url, config.key, {
    auth: { storageKey: 'loeil-spontaneous-auth', flowType: 'pkce' }
  });

  const adminPanel = $('spontaneousAdmin');
  const adminStatus = $('spontaneousAdminStatus');
  const manage = $('spontaneousManage');

  let photographer = null;
  let eventOwner = document.body.dataset.eventsOwner === 'true';
  function updateAdminVisibility() {
    const view = location.hash;
    adminPanel.hidden = view.startsWith('#admin-evenement') || view === '#admin-qr' ||
      (view !== '#admin-photos' && (Boolean(photographer) || eventOwner));
  }
  document.addEventListener('events:auth', event => {
    eventOwner = event.detail.authorized;
    updateAdminVisibility();
  });
  window.addEventListener('hashchange', updateAdminVisibility);
  updateAdminVisibility();
  if (!backend) {
    adminStatus.textContent = 'Espace de validation à configurer.';
    return;
  }
  let signedIn = false;
  let busy = false;
  let adminLoad = 0;
  let adminPage = 0;
  const pageSize = 50;

  function requireSuccess(result) {
    if (result.error) throw result.error;
    return result.data;
  }

  async function makeDownload(file) {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    try {
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(Error('Conversion JPEG impossible.')), 'image/jpeg', 0.86);
      });
    } finally {
      bitmap.close();
      canvas.width = canvas.height = 0;
    }
  }

  async function changeState(id, from, to) {
    requireSuccess(await backend.from(table).update({ status: to }).eq('id', id)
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
      adminStatus.textContent = 'Opération interrompue. ' + error.message;
    } finally {
      busy = false;
      await loadAdmin();
      manage.disabled = false;
    }
  }

  function photoRow(row) {
    const entry = document.createElement('li');
    const label = document.createElement('p');
    const names = { staging: 'Import incomplet', draft: 'Brouillon', published: 'Publiée', withdrawn: 'Retirée', deleting: 'Suppression à terminer' };
    const deadline = Date.parse(row.taken_at) + 86400000;
    const expired = deadline <= Date.now();
    label.textContent = row.filename + ' · ' + (expired && row.status === 'published' ? 'Expirée' : names[row.status]) +
      ' · jusqu’au ' + new Date(deadline).toLocaleString('fr-FR');
    entry.append(label);
    const addAction = (label, fn) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = fn;
      entry.append(button, ' ');
    };
    if (!expired && ['draft', 'withdrawn'].includes(row.status)) {
      addAction('Publier', () => runAdmin(async () => {
        await changeState(row.id, row.status, 'published');
        return 'Photo publiée.';
      }));
    }
    if (row.status === 'published') {
      addAction('Retirer', () => runAdmin(async () => {
        await changeState(row.id, row.status, 'withdrawn');
        return 'Photo retirée.';
      }));
    }
    addAction(row.status === 'deleting' ? 'Terminer la suppression' : 'Supprimer', () => {
      if (!confirm('Supprimer définitivement cette photo et son original ?')) return;
      void runAdmin(async () => {
        await removePhoto(row);
        return 'Photo supprimée.';
      });
    });
    return entry;
  }

  async function loadAdmin() {
    const attempt = ++adminLoad;
    manage.hidden = !photographer;
    $('spontaneousLogin').hidden = Boolean(photographer);
    $('spontaneousLogout').hidden = !signedIn;
    if (!photographer) {
      $('spontaneousRows').replaceChildren();
      return;
    }
    try {
      const from = pageSize * adminPage;
      const rows = requireSuccess(await backend.from(table)
        .select('id,photographer_id,filename,status,taken_at')
        .order('created_at', { ascending: false }).order('id').range(from, from + pageSize));
      if (attempt !== adminLoad) return;
      if (!rows.length && adminPage > 0) {
        adminPage -= 1;
        return loadAdmin();
      }
      $('spontaneousRows').replaceChildren(...rows.slice(0, pageSize).map(photoRow));
      $('spontaneousPrev').disabled = adminPage === 0;
      $('spontaneousNext').disabled = rows.length <= pageSize;
    } catch (error) {
      if (attempt === adminLoad) adminStatus.textContent = 'Liste indisponible. ' + error.message;
    }
  }

  $('spontaneousPrev').onclick = () => { adminPage -= 1; void loadAdmin(); };
  $('spontaneousNext').onclick = () => { adminPage += 1; void loadAdmin(); };
  $('spontaneousLogin').onsubmit = async (event) => {
    event.preventDefault();
    const redirect = new URL(location.pathname, location.origin);
    redirect.searchParams.set('admin', '1');
    const { error } = await backend.auth.signInWithOtp({
      email: $('spontaneousEmail').value.trim(),
      options: { emailRedirectTo: redirect.href, shouldCreateUser: false }
    });
    adminStatus.textContent = error
      ? 'Envoi de l’e-mail de connexion indisponible.'
      : 'Ouvrez le lien reçu ou saisissez le code e-mail dans cette application.';
  };
  $('spontaneousVerifyEmail').onclick = async (event) => {
    const email = $('spontaneousEmail');
    const input = $('spontaneousEmailCode');
    const token = input.value.trim();
    if (!email.reportValidity()) return;
    if (!/^[0-9]{6,10}$/.test(token)) {
      adminStatus.textContent = 'Saisissez le code de connexion reçu par e-mail.';
      input.focus();
      return;
    }
    const button = event.currentTarget;
    button.disabled = true;
    input.value = '';
    try {
      const { error } = await backend.auth.verifyOtp({ email: email.value.trim(), token, type: 'email' });
      adminStatus.textContent = error ? 'Code de connexion invalide ou expiré.' : '';
    } catch {
      adminStatus.textContent = 'Connexion indisponible.';
    } finally {
      button.disabled = false;
    }
  };
  $('spontaneousLogout').onclick = async () => {
    hideDailyCode();
    const { error } = await backend.auth.signOut({ scope: 'local' });
    adminStatus.textContent = error ? error.message : '';
  };

  $('spontaneousImport').onsubmit = (event) => {
    event.preventDefault();
    const fileInput = $('spontaneousFiles');
    const files = Array.from(fileInput.files);
    const taken = new Date($('spontaneousDate').value);
    if (!files.length || files.length > maxFiles || !Number.isFinite(taken.getTime()) || taken > new Date() ||
        files.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > maxFileSize)) {
      adminStatus.textContent = 'Choisissez 1 à 100 photos JPEG, PNG ou WebP (50 Mio maximum par photo) et indiquez leur date réelle de prise de vue.';
      return;
    }
    const owner = photographer;
    void runAdmin(async () => {
      let imported = 0;
      const failed = [];
      for (const file of files) {
        if (photographer !== owner) break;
        const id = crypto.randomUUID();
        const prefix = owner + '/' + id;
        try {
          const derivative = await makeDownload(file);
          requireSuccess(await backend.from(table).insert({
            id, photographer_id: owner, filename: file.name, taken_at: taken.toISOString()
          }));
          requireSuccess(await backend.storage.from(originals).upload(prefix, file, { contentType: file.type }));
          requireSuccess(await backend.storage.from(downloads).upload(prefix + '.jpg', derivative, { contentType: 'image/jpeg' }));
          await changeState(id, 'staging', 'draft');
          imported += 1;
        } catch {
          failed.push(file.name);
        }
      }
      fileInput.value = '';
      adminPage = 0;
      return imported + ' photo(s) importée(s) en brouillon. ' +
        (failed.length ? 'Échecs : ' + failed.join(', ') + '. Supprimez les imports incomplets avant de réessayer.' : '');
    });
  };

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

  backend.auth.onAuthStateChange((_event, session) => {
    const next = session?.user?.app_metadata?.spontaneous_photographer === true ? session.user.id : null;
    if (next !== photographer) {
      hideDailyCode();
      adminPage = 0;
      $('spontaneousRows').replaceChildren();
    }
    photographer = next;
    updateAdminVisibility();
    document.dispatchEvent(new CustomEvent('spontaneous:auth', { detail: { authorized: Boolean(next) } }));
    if (session && !photographer) adminStatus.textContent = 'Compte sans accès à cet espace.';
    signedIn = Boolean(session);
    setTimeout(() => {
      void showDailyCode(session);
      void loadAdmin();
    }, 0);
  });
})();
