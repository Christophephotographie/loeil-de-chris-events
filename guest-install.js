(() => {
  const standalone = matchMedia('(display-mode: standalone)');
  const isStandalone = () => standalone.matches || navigator.standalone === true;
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(navigator.userAgent);
  let promptEvent;
  const dialog=document.getElementById('guestInstallDialog');
  if(!dialog)return;
  const help=document.getElementById('guestInstallHelp');
  const transfer=document.getElementById('guestInstallTransfer');
  const status=document.getElementById('guestInstallStatus');
  const fallback=document.getElementById('guestInstallTransferFallback');
  const field=document.getElementById('guestInstallTicket');
  if(field)dialog.addEventListener('close',()=>{field.value='';fallback.hidden=true;});
  const action=document.getElementById('guestInstallNow');
  const homeButtons=[...document.querySelectorAll('[data-home-install]')];
  const buttons=[...homeButtons,...['installGuestApp','installFromEvent'].map(id=>document.getElementById(id)).filter(Boolean)];
  let eventId, prompting=false;

  function updateVisibility(){
    for(const entry of buttons)entry.hidden=isStandalone();
    for(const entry of homeButtons){
      entry.querySelector('span').textContent=apple||(android&&!promptEvent)
        ? 'Comment installer l’appli' : 'Installer l’appli';
    }
    action.hidden=apple||!promptEvent;
  }

  function showInstructions(){
    if(apple){
      help.innerHTML='<ol class="install-steps">'+
        '<li><span aria-hidden="true">🧭</span> Ouvrez cette page dans Safari.</li>'+
        '<li><span aria-hidden="true">⇧</span> Touchez le bouton Partager.</li>'+
        '<li><span aria-hidden="true">⊞</span> Choisissez « Sur l’écran d’accueil ».</li>'+
        '<li><span aria-hidden="true">✓</span> Confirmez en touchant « Ajouter ».</li></ol>';
    }else{
      help.textContent=android
        ? 'Ouvrez le menu ⋮ du navigateur et choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Si cette option est absente, ouvrez la page dans Chrome.'
        : 'Ouvrez le menu du navigateur et choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil » si cette option est proposée.';
    }
    if(transfer&&eventId){
      const note=document.createElement('p');
      note.textContent='Si vos événements n’apparaissent pas dans l’appli après l’installation, copiez un code de transfert pour récupérer l’accès depuis « Mes événements en cours ».';
      help.append(note);
      transfer.hidden=false;
    }
    help.hidden=false;
  }

  async function requestInstallation(){
    if(prompting||apple||!promptEvent)return;
    const native=promptEvent;
    promptEvent=null;
    prompting=true;
    action.disabled=true;
    status.textContent='Ouverture de l’installation…';
    try{
      await native.prompt();
      if((await native.userChoice).outcome==='accepted'){dialog.close();return;}
    }catch{}
    finally{
      prompting=false;
      action.disabled=false;
      status.textContent='';
      updateVisibility();
    }
    if(dialog.open)showInstructions();
  }

  function show(id,automatic=false){
    if(isStandalone()||dialog.open)return;
    if(automatic){
      try{
        if(localStorage.getItem('v10-install-offered'))return;
        localStorage.setItem('v10-install-offered','1');
      }catch{}
    }
    eventId=id;
    if(transfer)transfer.hidden=true;
    help.hidden=true;status.textContent='';
    updateVisibility();
    dialog.showModal();
    if(apple||!promptEvent)showInstructions();
    else if(!automatic)void requestInstallation();
  }

  window.guestInstall={show};
  for(const entry of homeButtons)entry.onclick=()=>show();
  updateVisibility();
  action.onclick=requestInstallation;
  standalone.addEventListener('change',updateVisibility);
  window.addEventListener('pageshow',updateVisibility);
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    if(!apple){
      promptEvent=event;
      updateVisibility();
    }
  });
  window.addEventListener('appinstalled',()=>{
    promptEvent=null;
    dialog.close();
    updateVisibility();
  });
  if(transfer)transfer.onclick=async()=>{
    transfer.disabled=true;
    try{
      const response=await fetch('./event-guest',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'transfer',eventId}),cache:'no-store'});
      const data=await response.json();
      if(!response.ok)throw Error(data.error);
      if(!dialog.open)return;
      let instruction;
      try{
        await navigator.clipboard.writeText(data.ticket);
        instruction='Code de transfert copié.';
      }catch{
        fallback.hidden=false;field.value=data.ticket;
        field.focus();field.select();
        instruction='Copiez le code affiché.';
      }
      status.textContent=instruction+' Ouvrez le raccourci, choisissez « Invité », puis « Mes événements » et « Récupérer mon accès ». Collez le code dans les 10 minutes.';
    }catch(error){status.textContent=error.message||'Impossible de copier le code de transfert.';}
    finally{transfer.disabled=false;}
  };
})();
