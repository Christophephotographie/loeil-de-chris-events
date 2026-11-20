(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.spontaneousConfig;
  const backend = config && window.supabase.createClient(config.url, config.key, {
    auth: { storageKey: 'loeil-spontaneous-auth', flowType: 'pkce' }
  });
  const table = 'spontaneous_photos';
  const originals = 'spontaneous-originals';
  const downloads = 'spontaneous-downloads';
  const maxFiles = 100;
  const maxFileSize = 50 * 1024 * 1024;
  const codePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const guest = $('spontaneousGuest');
  const status = $('spontaneousStatus');
  const video = $('spontaneousVideo');
  const canvas = $('spontaneousCapture');
  const consent = $('spontaneousConsent');
  let cameraAttempt = 0;
  let searchAttempt = 0;
  let galleryCode = '';
  let expiryTimers = [];

  function clearSelfie() {
    cameraAttempt += 1;
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    canvas.width = canvas.height = 0;
    canvas.hidden = true;
    $('spontaneousTake').disabled = true;
    $('spontaneousCamera').disabled = !consent.checked;
  }

  function clearGallery() {
    searchAttempt += 1;
    galleryCode = '';
    expiryTimers.forEach(clearTimeout);
    expiryTimers = [];
    $('spontaneousResults').replaceChildren();
  }

  $('spontaneous').addEventListener('click', () => {
    $('guestMessage').textContent = '';
    guest.hidden = false;
    $('spontaneousCode').focus();
  });
  $('eventGuest').addEventListener('click', () => {
    guest.hidden = true;
    consent.checked = false;
    $('spontaneousCode').value = '';
    clearSelfie();
    clearGallery();
    status.textContent = '';
  });
  consent.onchange = clearSelfie;
  consent.closest('details').addEventListener('toggle', (event) => {
    if (!event.currentTarget.open) {
      consent.checked = false;
      clearSelfie();
    }
  });
  $('spontaneousClear').onclick = clearSelfie;
  $('spontaneousCamera').onclick = async () => {
    if (!consent.checked) return;
    clearSelfie();
    const attempt = cameraAttempt;
    $('spontaneousCamera').disabled = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (attempt !== cameraAttempt || !consent.checked) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      video.hidden = false;
      $('spontaneousTake').disabled = false;
      status.textContent = '';
    } catch {
      if (attempt !== cameraAttempt) return;
      clearSelfie();
      status.textContent = 'Caméra indisponible. Vérifiez les permissions ou utilisez votre code.';
    }
  };
  $('spontaneousTake').onclick = () => {
    if (!consent.checked || !video.videoWidth) return;
    canvas.width = Math.min(640, video.videoWidth);
    canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.hidden = false;
    video.srcObject.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.hidden = true;
    $('spontaneousTake').disabled = true;
    $('spontaneousCamera').disabled = false;
    status.textContent = 'Selfie capturé sur cet appareil. Il sera effacé à la recherche.';
  };
  function resetVisitor() {
    consent.checked = false;
    clearSelfie();
    clearGallery();
    $('spontaneousCode').value = '';
    status.textContent = '';
  }
  window.addEventListener('pagehide', resetVisitor);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearSelfie();
  });

  async function galleryRequest(code, id) {
    const response = await fetch(new URL('/functions/v1/spontaneous-gallery', config.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, id }),
      cache: 'no-store',
      credentials: 'omit'
    });
    if (!response.ok) throw Error(response.status === 404 ? 'Cette photo est indisponible.' : 'La galerie est temporairement indisponible.');
    return response;
  }

  function showPhoto(photo, attempt) {
    const card = document.createElement('figure');
    const caption = document.createElement('figcaption');
    caption.textContent = 'Disponible jusqu’au ' + new Date(photo.expires_at).toLocaleString('fr-FR');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Télécharger gratuitement';
    button.onclick = async () => {
      button.disabled = true;
      try {
        const response = await galleryRequest(galleryCode, photo.id);
        const blob = await response.blob();
        if (attempt !== searchAttempt || !card.isConnected) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'loeil-de-chris-' + photo.id + '.jpg';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        if (attempt === searchAttempt) status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.className = 'secondary';
    preview.textContent = 'Afficher la photo';
    let previewUrl;
    preview.onclick = async () => {
      preview.disabled = true;
      try {
        const response = await galleryRequest(galleryCode, photo.id);
        const blob = await response.blob();
        if (attempt !== searchAttempt || !card.isConnected) return;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        const image = document.createElement('img');
        image.alt = 'Photo de votre galerie';
        const url = URL.createObjectURL(blob);
        previewUrl = url;
        image.onload = image.onerror = () => URL.revokeObjectURL(url);
        image.src = url;
        preview.replaceWith(image);
      } catch (error) {
        if (attempt === searchAttempt) status.textContent = error.message;
      } finally {
        preview.disabled = false;
      }
    };
    card.append(caption, preview, button);
    const delay = Date.parse(photo.expires_at) - Date.now();
    if (delay <= 0) return;
    $('spontaneousResults').append(card);
    expiryTimers.push(setTimeout(() => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      card.remove();
      if (!$('spontaneousResults').children.length) status.textContent = 'Les photos de cette galerie ont expiré.';
    }, delay));
  }

  $('spontaneousSearch').onsubmit = async (event) => {
    event.preventDefault();
    clearSelfie();
    clearGallery();
    if (!backend) {
      status.textContent = 'La galerie Photos spontanées est en préparation.';
      return;
    }
    const code = $('spontaneousCode').value.trim();
    $('spontaneousCode').value = '';
    if (!codePattern.test(code)) {
      status.textContent = 'Saisissez le code privé remis par le photographe.';
      return;
    }
    const attempt = searchAttempt;
    status.textContent = 'Recherche des photos prises dans les dernières 24 heures…';
    try {
      const response = await galleryRequest(code);
      const { photos } = await response.json();
      if (attempt !== searchAttempt) return;
      galleryCode = code;
      photos.forEach((photo) => showPhoto(photo, attempt));
      status.textContent = $('spontaneousResults').children.length
        ? 'Votre galerie personnelle'
        : 'Aucune photo publiée et disponible pour ce code.';
    } catch (error) {
      if (attempt === searchAttempt) status.textContent = error.message;
    }
  };

  if (!$('spontaneousAdmin') || !(location.pathname.replace(/\/$/, '') === '/photographe' ||
      new URLSearchParams(location.search).has('admin'))) return;

  const adminPanel = $('spontaneousAdmin');
  const adminStatus = $('spontaneousAdminStatus');
  const manage = $('spontaneousManage');
  adminPanel.hidden = false;
  if (!backend) {
    adminStatus.textContent = 'Espace de validation à configurer.';
    return;
  }

  let photographer = null;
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
    const code = document.createElement('code');
    code.textContent = row.gallery_code;
    entry.append(label, 'Code privé ', code, document.createElement('br'));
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
        .select('id,photographer_id,filename,status,taken_at,gallery_code')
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
    adminStatus.textContent = error ? 'Connexion indisponible. ' + error.message : 'Ouvrez le lien reçu par e-mail.';
  };
  $('spontaneousLogout').onclick = async () => {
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
      const code = crypto.randomUUID();
      let imported = 0;
      const failed = [];
      for (const file of files) {
        if (photographer !== owner) break;
        const id = crypto.randomUUID();
        const prefix = owner + '/' + id;
        try {
          const derivative = await makeDownload(file);
          requireSuccess(await backend.from(table).insert({
            id, gallery_code: code, photographer_id: owner, filename: file.name, taken_at: taken.toISOString()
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

  backend.auth.onAuthStateChange((_event, session) => {
    const next = session?.user?.app_metadata?.spontaneous_photographer === true ? session.user.id : null;
    if (next !== photographer) {
      adminPage = 0;
      $('spontaneousRows').replaceChildren();
    }
    photographer = next;
    if (session && !photographer) adminStatus.textContent = 'Compte sans accès à cet espace.';
    signedIn = Boolean(session);
    setTimeout(loadAdmin, 0);
  });
})();
