(() => {
  const root=document.getElementById('partnersEditor');if(!root)return;
  const list=document.getElementById('partnerAdminList'),status=document.getElementById('partnersStatus');
  const add=document.getElementById('addPartnerLogos'),picker=document.getElementById('partnerLogoInput');
  const save=document.getElementById('savePartners'),reload=document.getElementById('reloadPartners');
  const channel='BroadcastChannel'in window?new BroadcastChannel('md-visuals-partners'):null;
  let items=[],version='',ready=false,busy=false,dirty=false;
  const notify=(message,error=false)=>{status.textContent=message;status.dataset.error=String(error);};
  function controls(){
    add.disabled=!ready||busy||items.length>=24;save.disabled=!ready||busy||!dirty;reload.disabled=busy;
    list.inert=busy;save.textContent=busy?'Pracuji…':'Uložit loga na web';
  }
  function changed(message){dirty=true;controls();notify(message||'Změny jsou připravené. Zveřejni je tlačítkem Uložit loga na web.');}
  function button(text,handler,label){
    const node=document.createElement('button');node.type='button';node.className='secondary';node.textContent=text;
    if(label)node.setAttribute('aria-label',label);node.addEventListener('click',handler);return node;
  }
  function field(item,property,label,type,placeholder){
    const box=document.createElement('div'),id='partner-'+property+'-'+item.id;
    const title=document.createElement('label');title.htmlFor=id;title.textContent=label;
    const input=document.createElement('input');input.id=id;input.type=type;input.value=item[property];input.placeholder=placeholder;
    input.maxLength=property==='name'?100:2048;input.required=property==='name';
    input.addEventListener('input',()=>{item[property]=input.value;changed();});
    box.append(title,input);return box;
  }
  function focusName(id){document.getElementById('partner-name-'+id)?.focus({preventScroll:true});}
  function move(item,direction){
    const from=items.indexOf(item),to=from+direction;if(to<0||to>=items.length)return;
    [items[from],items[to]]=[items[to],items[from]];changed('Pořadí log je připravené k uložení.');render();focusName(item.id);
  }
  function render(){
    list.replaceChildren();
    if(!items.length){
      const empty=document.createElement('div');empty.className='partner-admin-empty';
      empty.textContent=ready?'Zatím tu nejsou žádná loga. Nahraj první logo firmy, se kterou spolupracuješ. Prázdný proužek se na webu nezobrazuje.':'Načítám loga…';
      list.append(empty);
    }
    items.forEach((item,position)=>{
      const card=document.createElement('article');card.className='partner-admin-card';
      const preview=document.createElement('div');preview.className='partner-admin-preview';
      const image=document.createElement('img');image.className='partner-admin-image';image.src='/media/'+item.key;image.alt=item.name||'Nahrané logo';
      const replace=button('Vyměnit logo',()=>{
        const input=document.createElement('input');input.type='file';input.accept=picker.accept;
        input.addEventListener('change',()=>{if(input.files?.[0])upload([input.files[0]],item);});input.click();
      },'Vyměnit logo firmy '+(item.name||position+1));
      preview.append(image,replace);
      const fields=document.createElement('div');fields.className='partner-admin-fields';
      fields.append(field(item,'name','Název firmy','text','Např. název společnosti'),field(item,'url','Web firmy (nepovinné)','url','https://…'));
      const actions=document.createElement('div');actions.className='partner-admin-actions';
      const count=document.createElement('span');count.className='partner-admin-position';count.textContent='Pozice '+(position+1)+' z '+items.length;
      const earlier=button('Dříve',()=>move(item,-1),'Posunout dříve: '+item.name);earlier.disabled=position===0;
      const later=button('Později',()=>move(item,1),'Posunout později: '+item.name);later.disabled=position===items.length-1;
      const remove=button('Odebrat z proužku',()=>{
        items=items.filter(logo=>logo.id!==item.id);changed('Logo je odebrané z výběru. Ulož změny, aby zmizelo i z webu.');render();
        if(items.length)focusName(items[Math.min(position,items.length-1)].id);else add.focus();
      },'Odebrat logo firmy '+item.name);remove.classList.add('partner-remove');
      actions.append(count,earlier,later,remove);fields.append(actions);card.append(preview,fields);list.append(card);
    });
    controls();
  }
  async function upload(files,replacement=null){
    if(busy||!ready||!files.length)return;
    if(!replacement&&items.length+files.length>24){notify('Do proužku můžeš přidat nejvýše 24 log.',true);return;}
    busy=true;controls();let uploaded=0;
    try{
      for(const file of files){
        if(!file.size||file.size>5*1024*1024)throw new Error('Logo musí být neprázdný obrázek o velikosti nejvýše 5 MB.');
        notify('Nahrávám logo '+(uploaded+1)+' z '+files.length+'…');
        // Raw uploads preserve the logo's transparent background.
        const record=await uploadSitePhoto(file,message=>notify(message));siteMediaRecords.push(record);
        if(replacement)replacement.key=record.key;
        else items.push({id:crypto.randomUUID(),name:file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').slice(0,100),key:record.key,url:''});
        uploaded++;dirty=true;
      }
      notify('Logo je nahrané. Zkontroluj název firmy a klikni na Uložit loga na web.');
    }catch(error){notify(error.message+(uploaded?' Úspěšně nahraná loga zůstala připravená k uložení.':''),true);}
    finally{busy=false;picker.value='';render();}
  }
  async function load(){
    if(busy)return;busy=true;controls();notify('Načítám uložená loga…');
    try{
      const data=await siteApi(location.pathname+'?api=partners');
      if(!Array.isArray(data.items)||typeof data.version!=='string')throw new Error('Seznam log se nepodařilo načíst.');
      items=data.items;version=data.version;ready=true;dirty=false;notify('');
    }catch(error){notify(error.message,true);}
    finally{busy=false;render();}
  }
  add.addEventListener('click',()=>picker.click());
  picker.addEventListener('change',()=>upload([...picker.files]));
  reload.addEventListener('click',()=>{
    if(dirty&&!confirm('Obnovit uložený seznam a zahodit neuložené úpravy log?'))return;
    load();
  });
  save.addEventListener('click',async()=>{
    if(!ready||busy||!dirty)return;
    for(const input of list.querySelectorAll('input'))if(!input.reportValidity())return;
    busy=true;controls();notify('Ukládám loga na web…');
    try{
      const data=await siteApi(location.pathname+'?api=partners',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({items,version})});
      if(!Array.isArray(data.items)||typeof data.version!=='string'||data.ok!==true)throw new Error('Server nepotvrdil uložení log.');
      items=data.items;version=data.version;dirty=false;
      const message=items.length?'Uloženo. Proužek s logy je zveřejněný na hlavní stránce.':'Uloženo. Proužek s logy je skrytý.';
      notify(message);showSaveFeedback(message);channel?.postMessage('reload');
    }catch(error){notify(error.message,true);showSaveFeedback(error.message,true);}
    finally{busy=false;render();}
  });
  window.addEventListener('beforeunload',event=>{if(dirty||busy){event.preventDefault();event.returnValue='';}});
  load();
})();
