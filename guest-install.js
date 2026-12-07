(() => {
  const standalone = matchMedia('(display-mode: standalone)');
  const isStandalone = () => standalone.matches || navigator.standalone === true;
  let promptEvent;
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    promptEvent=event;
  });
  const dialog=document.getElementById('guestInstallDialog');
  if(!dialog)return;
  const help=document.getElementById('guestInstallHelp');
  const transfer=document.getElementById('guestInstallTransfer');
  const status=document.getElementById('guestInstallStatus');
  const fallback=document.getElementById('guestInstallTransferFallback');
  const field=document.getElementById('guestInstallTicket');
  if(field)dialog.addEventListener('close',()=>{field.value='';fallback.hidden=true;});
  let eventId;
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
    dialog.showModal();
    if(!automatic)document.getElementById("guestInstallNow").click();
  }
  window.guestInstall={show};
  const homeButtons=[...document.querySelectorAll('[data-home-install]')];
  for(const entry of homeButtons)entry.onclick=()=>show();
  const buttons=[...homeButtons,...['installGuestApp','installFromEvent'].map(id=>document.getElementById(id)).filter(Boolean)];
  function updateVisibility(){
    const hidden=isStandalone();
    for(const entry of buttons)entry.hidden=hidden;
  }
  updateVisibility();
  standalone.addEventListener('change',updateVisibility);
  window.addEventListener('pageshow',updateVisibility);
  window.addEventListener('appinstalled',()=>{
    promptEvent=null;
    dialog.close();
    updateVisibility();
  });
  document.getElementById('guestInstallNow').onclick=async event=>{
    const action=event.currentTarget;
    if(action.disabled)return;
    if(promptEvent){
      const native=promptEvent;promptEvent=null;
      action.disabled=true;
      status.textContent='Ouverture de l’installation…';
      try{
        await native.prompt();
        if((await native.userChoice).outcome==='accepted'){dialog.close();return;}
      }catch{}
      finally{action.disabled=false;status.textContent='';}
    }
    const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||
      (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    help.textContent=apple
      ? 'Dans Safari, touchez Partager ↑, puis « Sur l’écran d’accueil » et « Ajouter ».'
      : 'Ouvrez le menu du navigateur et choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil » si cette option est proposée.';
    help.hidden=false;
    if(transfer)transfer.hidden=!eventId;
  };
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
