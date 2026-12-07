import {dogTermsText,dogTermsVersion} from './dog-show-terms.mjs';
import { gmailStatus, sendGmailNotification } from './gmail.mjs';
// Private client jobs. All keys below are outside the public /media/ namespace.
const JOBS = 'private-jobs/';
const ACCESS = 'private-client-access/';
const FILES = 'private-job-files/';
const ID = /^[a-zA-Z0-9-]{8,80}$/;
const MAX_FILE = 25 * 1024 * 1024;
const COOKIE = '__Host-md-client';
const LABELS = {new:'Nová zakázka',agreed:'Domluveno s klientem',scheduled:'Termín potvrzen',active:'Probíhá focení / realizace',editing:'Zpracování',review:'Předáno klientovi',invoiced:'Faktura odeslána',paid:'Faktura zaplacena',cancelled:'Zrušená zakázka'};
const attempts = new Map();
const encoder = new TextEncoder();
const reply = (data,status=200,extra={}) => new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff',...extra}});
const fail = (message,status=400) => Object.assign(new Error(message),{status});
const now = () => new Date().toISOString();
const key = id => JOBS+id+'.json';
const hex = bytes => Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async text => hex(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
const codeFor = async job => 'MD-'+(await hash(job.accessSecret+':'+job.id)).slice(0,job.shortCode?16:32).toUpperCase().match(/.{4}/g).join('-');
const normalizeCode = code => String(code||'').toUpperCase().replace(/[\s-]/g,'');
const sameOrigin = request => request.headers.get('origin') === new URL(request.url).origin;
async function provider(env){if(env.JOB_EMAIL_PROVIDER==='gmail')return (await gmailStatus(env)).connected?'gmail':'unconfigured';return env.RESEND_API_KEY?'resend':env.JOB_EMAIL_PROVIDER==='cloudflare'&&env.JOB_EMAIL?.send?'cloudflare':'unconfigured';}
function text(value,max,required=false) { const result=typeof value==='string'?value.trim():''; if(result.length>max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result) || (required&&!result)) throw fail('Zkontroluj vyplněné údaje.'); return result; }
async function readJson(request,max=32768) {
 if(!request.headers.get('content-type')?.startsWith('application/json')) throw fail('Neplatný formát požadavku.',415);
 const reader=request.body?.getReader(); if(!reader) throw fail('Chybí údaje.'); const chunks=[]; let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw fail('Požadavek je příliš dlouhý.',413);}chunks.push(value);}
 const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
 try{const result=JSON.parse(new TextDecoder().decode(data));if(!result||Array.isArray(result)||typeof result!=='object')throw 0;return result;}catch{throw fail('Neplatné údaje.');}
}
async function readJob(env,id) {if(!ID.test(id||''))throw fail('Zakázka nebyla nalezena.',404);const object=await env.MEDIA.get(key(id));if(!object)throw fail('Zakázka nebyla nalezena.',404);const job=await object.json();if(job.deleted)throw fail('Zakázka nebyla nalezena.',404);return {job,etag:object.etag};}
async function putJob(env,job,etag) {return env.MEDIA.put(key(job.id),JSON.stringify(job),{onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'},customMetadata:{pending:String(job.notifications.some(n=>['pending','sending','blocked'].includes(n.state)))}});}
async function mutateJob(env,id,fn) {for(let n=0;n<6;n++){const {job,etag}=await readJob(env,id);await fn(job);if(await putJob(env,job,etag))return job;}throw fail('Zakázku právě mění jiné okno. Obnov přehled a zkus to znovu.',409);}
function adminJob(job){const {accessSecret,notifications,...data}=job;return {...data,notifications:notifications.map(({id,kind,state,createdAt,sentAt,error,to})=>({id,kind,state,createdAt,sentAt,error,to}))};}
async function indexAccess(env,job){const digest=await hash(normalizeCode(await codeFor(job)));await env.MEDIA.put(ACCESS+digest+'.json',JSON.stringify({jobId:job.id,epoch:job.accessEpoch}));}
async function addNotification(job,kind,invoiceKey) {
 const code=await codeFor(job);const label=LABELS[job.status];const intro=kind==='created'?'Potvrzujeme založení vaší zakázky.':kind==='files'?'Ve vaší klientské galerii jsou připravené soubory.':kind==='access'?'Posíláme vám přístup do klientské galerie.':'Stav vaší zakázky se změnil.';
 const subject=kind==='created'?'Potvrzení zakázky':kind==='files'?'Soubory k zakázce':kind==='access'?'Přístup ke klientské galerii':'Změna stavu zakázky';
 const notification={id:crypto.randomUUID(),kind,to:job.email,state:'pending',createdAt:now(),attempts:0,subject:`MD Visuals · ${subject} · ${job.title}`,body:`Dobrý den, ${job.clientName},\n\n${intro}\n\nZakázka: ${job.title}\nStav: ${label}${job.dueDate?'\nTermín: '+job.dueDate.split('-').reverse().join('. '):''}\n\nVaše zakázka na jednom místě:\nhttps://mdvisuals.cz/#klientska-zona\n\nPřístupový kód: ${code}\n\nKód uchovejte v soukromí. V galerii najdete stav zakázky a soubory, jakmile je pro vás připravím.\n\nMáte-li dotaz, odpovězte přímo na tento e-mail.\n\nMilan Diška · MD Visuals\ndiskamilan@gmail.com\nhttps://mdvisuals.cz/`};
 if(invoiceKey){
  notification.invoiceKey=invoiceKey;
  notification.subject='MD Visuals · Faktura k úhradě · '+job.title;
  const instructions='V příloze Vám zasílám fakturu k úhradě. Platební údaje a datum splatnosti najdete ve faktuře.';
  const next=job.dogPhotos?'\n\nPo připsání platby Vám objednané fotografie zpřístupním ke stažení v klientské galerii.':'';
  notification.body=notification.body.replace(intro,()=>instructions+next);
 }
 job.notifications.push(notification);
 // Keep pending messages and recent receipts; internal notes never enter client emails.
 job.notifications=job.notifications.filter(n=>n.state==='pending'||n.state==='blocked'||n.state==='uncertain'||n.state==='sending').concat(job.notifications.filter(n=>n.state==='sent'||n.state==='cancelled').slice(-30));
 return notification.id;
}
async function deliver(env,notification,selectedProvider) {
 if(selectedProvider==='gmail'){
  if(notification.invoiceKey){const file=await env.MEDIA.get(notification.invoiceKey);if(!file)throw Object.assign(new Error('Příloha faktury není dostupná.'),{blocked:true});notification={...notification,invoiceBytes:new Uint8Array(await file.arrayBuffer())};}
  return sendGmailNotification(env,notification);
 }
 if(notification.invoiceKey)throw Object.assign(new Error('Odesílání faktur vyžaduje připojený Gmail.'),{blocked:true});
 if(selectedProvider==='unconfigured')throw Object.assign(new Error('E-mailová služba čeká na aktivaci. Zpráva není odeslaná.'),{blocked:true});
 if(notification.termsAttachment) notification={...notification,body:notification.body+'\n\nObchodní podmínky:\n\n'+notification.termsAttachment};
 if(selectedProvider==='resend') {
  let response;try{response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+env.RESEND_API_KEY,'content-type':'application/json','idempotency-key':'md-job-'+notification.id},body:JSON.stringify({from:'MD Visuals <kontakt@mdvisuals.cz>',to:[notification.to],reply_to:'diskamilan@gmail.com',subject:notification.subject,text:notification.body}),signal:AbortSignal.timeout(20000)});}catch{throw Object.assign(new Error('Přijetí zprávy nelze potvrdit. Zkontroluj ji u e-mailové služby před dalším odesláním.'),{uncertain:true});}
  const data=await response.json().catch(()=>({}));if(!response.ok||!data.id)throw Object.assign(new Error([401,403,422].includes(response.status)?'Odesílání není povolené. Zkontroluj účet e-mailové služby a ověření domény.':'E-mail se nepodařilo předat službě. Zkusíme ho odeslat znovu.'),{blocked:[401,403,422].includes(response.status)});return data.id;
 }
 try { const result=await env.JOB_EMAIL.send({from:{email:'kontakt@mdvisuals.cz',name:'MD Visuals'},to:notification.to,replyTo:'diskamilan@gmail.com',subject:notification.subject,text:notification.body});return result?.messageId||'accepted'; }
 catch(error){const blocked=/PLAN_RESTRICTED|NOT_ALLOWED|NOT_VERIFIED/.test(error?.code||'');throw Object.assign(new Error(blocked?'Tarif nebo ověření adresy nepovoluje odeslání tomuto klientovi. Zpráva není odeslaná.':'E-mail se nepodařilo předat službě. Zkusíme ho odeslat znovu.'),{blocked});}
}
async function sendPending(env,id,force=false) {
 let processed=0;
 const selectedProvider=await provider(env);
 const gmailConnectedAt=selectedProvider==='gmail'?Date.parse((await gmailStatus(env)).connectedAt||''):0;
 const lockKey='private-job-mail-locks/'+id;let lock=await env.MEDIA.get(lockKey);let oldLock=lock?await lock.json():null;
 if(oldLock?.until>Date.now())return;
 const token=crypto.randomUUID();const held=await env.MEDIA.put(lockKey,JSON.stringify({token,until:Date.now()+120000}),{onlyIf:lock?{etagMatches:lock.etag}:{etagDoesNotMatch:'*'}});if(!held)return;
 try {
  await mutateJob(env,id,job=>{for(const n of job.notifications){if(n.state==='sending'&&n.sendingAt<Date.now()-180000){n.state='uncertain';n.error='Výsledek odeslání nelze potvrdit. Před novým odesláním zkontroluj zprávu u poskytovatele.';}if(n.state==='blocked'&&(force||(n.blockedProvider==='unconfigured'&&selectedProvider!=='unconfigured')||(n.blockedProvider==='gmail'&&gmailConnectedAt>Number(n.blockedAt||0)))){n.state='pending';n.nextAttempt=0;}}});
  let {job}=await readJob(env,id);
  await indexAccess(env,job);
  for(const item of job.notifications.filter(n=>n.state==='pending'&&(force||!n.nextAttempt||n.nextAttempt<=Date.now())).slice(0,3)) {
   // Claim before sending. A crash after provider acceptance is shown as uncertain, not silently resent.
   const claim=crypto.randomUUID();await mutateJob(env,id,j=>{const n=j.notifications.find(n=>n.id===item.id);if(n?.state!=='pending')return;n.state='sending';n.claim=claim;n.sendingAt=Date.now();n.attempts++;});
   const current=(await readJob(env,id)).job.notifications.find(n=>n.id===item.id);if(current?.claim!==claim||current.state!=='sending')continue;
   processed++;
   try {const messageId=await deliver(env,current,selectedProvider);await mutateJob(env,id,j=>{const n=j.notifications.find(n=>n.id===item.id);if(n?.claim!==claim)return;n.state='sent';n.sentAt=now();n.messageId=messageId;delete n.body;delete n.termsAttachment;delete n.error;});}
   catch(error){await mutateJob(env,id,j=>{const n=j.notifications.find(n=>n.id===item.id);if(n?.claim!==claim)return;n.state=error.blocked?'blocked':error.uncertain||selectedProvider==='cloudflare'?'uncertain':'pending';n.blockedProvider=selectedProvider;n.blockedAt=Date.now();n.error=error.message;n.nextAttempt=Date.now()+Math.min(21600000,60000*2**Math.min(n.attempts,8));});if(error.blocked)break;}
  }
  await mutateJob(env,id,j=>{for(const n of j.notifications)if(n.state==='sending'&&n.sendingAt<Date.now()-180000){n.state='uncertain';n.error='Výsledek odeslání nelze potvrdit. Před novým odesláním zkontroluj zprávu u poskytovatele.';}});
  return processed;
 } finally {const current=await env.MEDIA.get(lockKey);if(current&&(await current.json()).token===token)await env.MEDIA.delete(lockKey);}
}
export async function retryJobEmails(env) {
 if(!env.MEDIA||(await provider(env))==='unconfigured')return;
 let cursor;let handled=0;do {const page=await env.MEDIA.list({prefix:JOBS,limit:100,include:['customMetadata'],...(cursor?{cursor}:{})});for(const object of page.objects){if(object.customMetadata?.pending==='true'){const processed=await sendPending(env,object.key.slice(JOBS.length,-5)).catch(()=>0);if(processed&&++handled>=3)return;}}cursor=page.truncated?page.cursor:null;}while(cursor);
}
function validateJob(input) {
 const email=text(input.email,254,true).toLowerCase();if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||/[\r\n]/.test(email))throw fail('Vyplň platný e-mail klienta pro potvrzení a přístup do galerie.');
 const dueDate=text(input.dueDate,10);if(dueDate&&!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))throw fail('Neplatný termín.');
 if(!Object.hasOwn(LABELS,input.status))throw fail('Neplatný stav zakázky.');
 const price=input.price===null||input.price===''?null:Number(input.price);if(price!==null&&(!Number.isFinite(price)||price<0||price>1e9))throw fail('Zkontroluj cenu.');
 return {title:text(input.title,160,true).replace(/[\r\n]/g,' '),clientName:text(input.clientName,120,true).replace(/[\r\n]/g,' '),email,phone:text(input.phone,50),service:text(input.service,80,true),price,dueDate,status:input.status,notes:text(input.notes,5000)};
}
async function filesFor(env,id) {
 let cursor;const files=[];do {const page=await env.MEDIA.list({prefix:FILES+id+'/',limit:500,include:['customMetadata'],...(cursor?{cursor}:{})});for(const object of page.objects){files.push({id:object.key.split('/').pop(),name:object.customMetadata?.name||'Soubor',size:object.size,type:object.customMetadata?.type||'application/octet-stream',uploadedAt:object.uploaded.toISOString(),preview:object.customMetadata?.preview==='true'});}cursor=page.truncated?page.cursor:null;}while(cursor&&files.length<10000);return files.sort((a,b)=>a.name.localeCompare(b.name,'cs',{numeric:true}));
}
async function serveFile(env,jobId,fileId,preview=false, dogPhotos=[]) {
 if(!ID.test(fileId||''))return reply({error:'Soubor nebyl nalezen.'},404);const object=await env.MEDIA.get(dogPhotos.some(photo=>photo.id===fileId)?'private-dog-original/'+fileId:FILES+jobId+'/'+fileId);if(!object)return reply({error:'Soubor nebyl nalezen.'},404);
 const isImage=preview&&object.customMetadata?.preview==='true';const filename=(object.customMetadata?.name||'soubor').split('/').pop();
 const headers={'content-type':isImage?object.customMetadata.type:'application/octet-stream','content-disposition':`${isImage?'inline':'attachment'}; filename="soubor"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}`,'content-length':String(object.size),'cache-control':'private, no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'none'; sandbox",'vary':'Cookie'};
 return new Response(object.body,{headers});
}
export async function handleJobsAdmin(request,env,url,context) {
 try {
  if(!env.MEDIA)throw fail('Online úložiště není připojené.',503);
  if(request.method!=='GET'&&!sameOrigin(request))throw fail('Otevři administraci přímo na této doméně.',403);
  const action=url.searchParams.get('api');const id=url.searchParams.get('id');
  if(action==='jobs'&&request.method==='GET') {
   const page=await env.MEDIA.list({prefix:JOBS,limit:20,...(url.searchParams.get('cursor')?{cursor:url.searchParams.get('cursor')}:{})});const jobs=[],deletedIds=[];
   for(const object of page.objects){const stored=await env.MEDIA.get(object.key);if(stored){const job=await stored.json();if(job.deleted)deletedIds.push(job.id);else jobs.push(adminJob(job));}}
   return reply({jobs,deletedIds,cursor:page.truncated?page.cursor:null,emailProvider:await provider(env)});
  }
  if(action==='job-save'&&request.method==='POST') {
   const input=await readJson(request);const data=validateJob(input);if(!ID.test(input.id||''))throw fail('Neplatné označení zakázky.');
   let old=null;try{old=await readJob(env,input.id);}catch(error){if(error.status!==404)throw error;}
   if(input.import&&old)return reply({job:adminJob(old.job),imported:false});
   if(old&&old.job.version!==input.version)throw fail('Zakázku změnilo jiné okno. Obnov přehled před dalším uložením.',409);
   const created=!old;const changedEmail=old&&old.job.email!==data.email;const job={...(old?.job||{}),...data,shortCode:old ? !!old.job.shortCode : true,id:input.id,version:(old?.job.version||0)+1,createdAt:old?.job.createdAt||(input.import&&/^\d{4}-\d{2}-\d{2}T/.test(input.createdAt||'')?input.createdAt:now()),updatedAt:now(),accessSecret:created||changedEmail?random():old.job.accessSecret,accessEpoch:created||changedEmail?crypto.randomUUID():old.job.accessEpoch,notifications:old?.job.notifications||[]};
   if(changedEmail)for(const n of job.notifications)if(n.state!=='sent'&&!n.kind.startsWith('withdrawal-')){n.state='cancelled';delete n.body;}
   if(job.notifications.filter(n=>n.state==='pending'||n.state==='blocked').length>=200)throw fail('Nejdřív vyřiď čekající e-maily této zakázky.',409);
   if(old&&old.job.status!=='invoiced'&&data.status==='invoiced'&&!input.invoiceKey)throw fail('Pro odeslání faktury nejdřív přilož PDF.');
   if(input.invoiceKey){if(!old||data.status!=='invoiced'||!/^private-invoices\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.pdf$/.test(input.invoiceKey)||!input.invoiceKey.startsWith('private-invoices/'+input.id+'/')||!await env.MEDIA.head(input.invoiceKey))throw fail('Fakturu se nepodařilo ověřit.');}
   let invoiceNotificationId;
   if(input.invoiceKey&&!input.import){
    invoiceNotificationId=await addNotification(job,'invoice',input.invoiceKey);
   }else if(!input.import){
    if(created)await addNotification(job,'created');
    else if(changedEmail)await addNotification(job,'access');
    else if(old.job.status!==job.status)await addNotification(job,'status');
   }
   if(!await putJob(env,job,old?.etag))throw fail('Zakázku změnilo jiné okno. Obnov přehled.',409);
   await indexAccess(env,job); // Index after commit; cannot grant access before the job exists.
   // Mail runs in the request so the response can report the provider result honestly.
   await sendPending(env,job.id).catch(()=>{});
   return reply({job:adminJob((await readJob(env,job.id)).job),created,invoiceNotificationId,emailProvider:await provider(env)});
  }
  if(action==='job-delete'&&request.method==='POST') {
   const input=await readJson(request);const lockKey='private-job-mail-locks/'+id;const lock=await env.MEDIA.get(lockKey);const previous=lock?await lock.json():null;
   if(previous?.until>Date.now())throw fail('Zakázka se právě zpracovává. Zkus smazání za chvíli.',409);
   const token=crypto.randomUUID();const held=await env.MEDIA.put(lockKey,JSON.stringify({token,until:Date.now()+120000}),{onlyIf:lock?{etagMatches:lock.etag}:{etagDoesNotMatch:'*'}});
   if(!held)throw fail('Zakázka se právě zpracovává. Zkus to znovu.',409);
   try {
    const {job,etag}=await readJob(env,id);if(job.version!==input.version)throw fail('Zakázka se mezitím změnila. Obnov přehled a zkus to znovu.',409);
    const digest=await hash(normalizeCode(await codeFor(job)));
    const tombstone={id,deleted:true,deletedAt:now(),notifications:[]};
    if(!await putJob(env,tombstone,etag))throw fail('Zakázka se mezitím změnila. Obnov přehled a zkus to znovu.',409);
    await env.MEDIA.delete(ACCESS+digest+'.json');
    for(const prefix of [FILES+id+'/', 'private-invoices/'+id+'/']) {let cursor;do{const page=await env.MEDIA.list({prefix,limit:500,...(cursor?{cursor}:{})});if(page.objects.length)await env.MEDIA.delete(page.objects.map(item=>item.key));cursor=page.truncated?page.cursor:null;}while(cursor);}
    return reply({ok:true});
   } finally {const current=await env.MEDIA.get(lockKey);if(current&&(await current.json()).token===token)await env.MEDIA.delete(lockKey);}
  }
  const {job}=await readJob(env,id);
  if(action==='job-access'&&request.method==='POST') {const input=await readJson(request);if(input.rotate){const oldDigest=await hash(normalizeCode(await codeFor(job)));const changed=await mutateJob(env,id,async j=>{j.accessSecret=random();j.accessEpoch=crypto.randomUUID();j.version++;for(const n of j.notifications)if(n.state!=='sent'&&!n.kind.startsWith('withdrawal-')){n.state='cancelled';delete n.body;}await addNotification(j,'access');});await indexAccess(env,changed);await env.MEDIA.delete(ACCESS+oldDigest+'.json');await sendPending(env,id).catch(()=>{});const final=(await readJob(env,id)).job;return reply({code:await codeFor(final),job:adminJob(final)});}await indexAccess(env,job);return reply({code:await codeFor(job)});}
  if(action==='job-notify'&&request.method==='POST') {const input=await readJson(request);if(input.kind==='files'||input.kind==='access'){if(input.kind==='files'&&!(await filesFor(env,id)).length)throw fail('Nejdřív nahraj soubory zakázky.');await mutateJob(env,id,async j=>{if(j.notifications.some(n=>n.kind===input.kind&&['pending','blocked','sending'].includes(n.state)))return;await addNotification(j,input.kind);});}await sendPending(env,id,true).catch(()=>{});return reply({job:adminJob((await readJob(env,id)).job)});}
  if(action==='job-invoice'&&request.method==='POST'){
   const length=Number(request.headers.get('content-length'));if(!Number.isInteger(length)||length<5||length>5*1024*1024)throw fail('Faktura musí být PDF do 5 MB.',413);
   const bytes=new Uint8Array(await request.arrayBuffer());if(bytes.length!==length||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw fail('Vyber platný PDF soubor.');
   const invoiceKey='private-invoices/'+id+'/'+crypto.randomUUID()+'.pdf';try{await env.MEDIA.put(invoiceKey,bytes,{httpMetadata:{contentType:'application/pdf'}});}catch(error){console.error('Invoice storage failed',error);throw fail('Fakturu se nepodařilo uložit do úložiště.',503);}return reply({invoiceKey});
  }
  if(action==='job-files'&&request.method==='GET')return reply({files:await jobFiles(env,job,true)});
  if(action==='job-file'&&request.method==='GET')return serveFile(env,id,url.searchParams.get('file'),url.searchParams.get('preview')==='1',job.dogPhotos);
  if(action==='job-file'&&request.method==='DELETE'){const file=url.searchParams.get('file');if(!ID.test(file||''))throw fail('Neplatný soubor.');await env.MEDIA.delete(FILES+id+'/'+file);return reply({ok:true});}
  if(action==='job-file'&&request.method==='POST') {
   const length=Number(request.headers.get('content-length'));if(!Number.isInteger(length)||length<=0||length>MAX_FILE)throw fail('Soubor musí mít nejvýše 25 MB a nesmí být prázdný.',413);
   let name;try{name=decodeURIComponent(request.headers.get('x-file-name')||'');}catch{throw fail('Neplatný název souboru.');}name=text(name,500,true).replace(/\\/g,'/');if(encoder.encode(name).length>1500||name.split('/').some(part=>!part||part==='.'||part==='..')||/[\r\n]/.test(name))throw fail('Neplatný název souboru.');
   const bytes=new Uint8Array(await request.arrayBuffer());if(bytes.length!==length)throw fail('Soubor se nenačetl celý.');
   const type=(request.headers.get('content-type')||'').split(';')[0];const preview=(type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||(type==='image/png'&&bytes.slice(0,8).every((v,i)=>v===[137,80,78,71,13,10,26,10][i])&&bytes.length>8)||(type==='image/webp'&&new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP');
   const fileId=crypto.randomUUID();await env.MEDIA.put(FILES+id+'/'+fileId,bytes,{httpMetadata:{contentType:'application/octet-stream'},customMetadata:{name,type:preview?type:'application/octet-stream',preview:String(preview)}});return reply({ok:true,fileId});
  }
  throw fail('Neplatný požadavek.',405);
 } catch(error){console.error('Job operation failed',error);return reply({error:error.status?error.message:'Operaci se nepodařilo dokončit. Uložené údaje zůstávají zachované.'},error.status||503);}
}
async function signature(secret,payload) {const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(payload)));}
async function clientJob(request,env) {
 const cookie=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);if(!cookie||cookie.length>500)return null;
 const [id,epoch,expires,nonce,sig]=cookie.split('.');if(!ID.test(id||'')||!ID.test(epoch||'')||!/^\d+$/.test(expires||'')||Number(expires)<Date.now()||Number(expires)>Date.now()+28860000||!/^[a-f0-9]{64}$/.test(sig||'')||!/^[a-f0-9]{64}$/.test(nonce||''))return null;
 let job;try{job=(await readJob(env,id)).job;}catch{return null;}if(job.accessEpoch!==epoch)return null;
 const expected=await signature(job.accessSecret,[id,epoch,expires,nonce].join('.'));let different=0;for(let i=0;i<64;i++)different|=sig.charCodeAt(i)^expected.charCodeAt(i);return different?null:job;
}

const withdrawalAttempts = new Map();

export async function handleDogWithdrawal(request, env) {
  try {
    if (request.method !== 'POST') return reply({error:'Použijte formulář pro odstoupení.'}, 405);
    if (!sameOrigin(request)) throw fail('Otevřete formulář přímo na MD Visuals.',403);
    if (!env.MEDIA) throw fail('Formulář je dočasně nedostupný.',503);
    const input = await readJson(request,4096);
    const name = text(input.name,120,true);
    const email = text(input.email,254,true).toLowerCase();
    const reference = text(input.reference,100);
    const received = now();
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const currentTime = Date.now();
    for (const [key,attempt] of withdrawalAttempts) {
      if (attempt.until <= currentTime) withdrawalAttempts.delete(key);
    }
    const rate = withdrawalAttempts.get(ip) || {count:0,until:currentTime+600000};
    if (rate.count >= 10 || withdrawalAttempts.size >= 5000) throw fail('Příliš mnoho pokusů. Zkuste to za deset minut.',429);
    rate.count++;
    withdrawalAttempts.set(ip,rate);

    let job = await clientJob(request,env);
    if (reference) {
      const code = normalizeCode(reference);
      if (/^MD(?:[A-F0-9]{16}|[A-F0-9]{32})$/.test(code)) {
        const match = await env.MEDIA.get(ACCESS+await hash(code)+'.json');
        const access = match && await match.json();
        job = access && (await readJob(env,access.jobId)).job;
        if (job?.accessEpoch !== access?.epoch) job = null;
      } else {
        job = ID.test(reference) ? (await readJob(env,reference)).job : null;
      }
    }
    const expectedEpoch = job?.accessEpoch;
    const matchesOrder = record => record?.dogPhotos && record.email === email && record.accessEpoch === expectedEpoch;
    if (!matchesOrder(job)) throw fail('Objednávku se nepodařilo přiřadit. Zkontrolujte kód a e-mail z objednávky.',400);

    const receiptId = crypto.randomUUID();
    const saved = await mutateJob(env,job.id,record => {
      if (!matchesOrder(record)) throw fail('Údaje objednávky se změnily. Zkuste to znovu.',409);
      if (record.withdrawal) return;
      const date = new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',dateStyle:'long',timeStyle:'long'}).format(new Date(received));
      const declaration = 'Odstupuji od smlouvy o poskytnutí digitálních fotografií z objednávky Dog Shows.';
      const content = ['Prohlášení: '+declaration,'Jméno: '+name,'Objednávka: '+record.id,'E-mail: '+email,'Přijato: '+date].join('\n');
      record.withdrawal = {name,email,received,receiptId};
      record.version++;
      record.updatedAt = received;
      record.notes = ('Doručeno odstoupení od smlouvy: '+date+'\n'+(record.notes || '')).slice(0,5000);
      record.notifications.unshift(
        {id:receiptId,kind:'withdrawal-receipt',state:'pending',to:email,createdAt:received,attempts:0,subject:'MD Visuals · Potvrzení přijetí odstoupení',body:'Potvrzujeme přijetí vašeho odstoupení.\n\n'+content},
        {id:crypto.randomUUID(),kind:'withdrawal-owner',state:'pending',to:'diskamilan@gmail.com',createdAt:received,attempts:0,subject:'MD Visuals · Odstoupení od objednávky Dog Shows',body:content}
      );
    });
    await sendPending(env,saved.id).catch(()=>{});
    const latest = (await readJob(env,saved.id)).job;
    const sent = latest.notifications.some(item => item.id === latest.withdrawal.receiptId && item.state === 'sent');
    return reply({ok:true,received:latest.withdrawal.received,emailSent:sent});
  } catch (error) {
    return reply({error:error.status===404?'Objednávku se nepodařilo přiřadit. Zkontrolujte kód a e-mail z objednávky.':error.status?error.message:'Přijetí nelze potvrdit. Zkuste to znovu nebo napište na diskamilan@gmail.com.'},error.status===404?400:error.status||503);
  }
}

export async function handleClientApi(request,env,url) {
 try {
  if(!env.MEDIA)throw fail('Klientská galerie je dočasně nedostupná.',503);
  if(request.method!=='GET'&&!sameOrigin(request))throw fail('Přihlaste se přímo na webu MD Visuals.',403);
  if(url.pathname==='/api/client-login'&&request.method==='POST') {
   const ip=request.headers.get('cf-connecting-ip')||'unknown';for(const [k,v]of attempts)if(v.until<Date.now())attempts.delete(k);if(attempts.size>5000)attempts.delete(attempts.keys().next().value);let rate=attempts.get(ip);if(rate?.count>=10)throw fail('Příliš mnoho pokusů. Zkuste to za deset minut.',429);rate=rate||{count:0,until:Date.now()+600000};rate.count++;attempts.set(ip,rate);
   const input=await readJson(request,2048);const code=normalizeCode(input.code);if(!/^MD(?:[A-F0-9]{16}|[A-F0-9]{32})$/.test(code))throw fail('Přístupový kód nesouhlasí. Zkopírujte celý kód z e-mailu.',401);
   const found=await env.MEDIA.get(ACCESS+await hash(code)+'.json');if(!found)throw fail('Přístupový kód nesouhlasí nebo už neplatí.',401);const access=await found.json();const {job}=await readJob(env,access.jobId);if(access.epoch!==job.accessEpoch)throw fail('Tento přístupový kód už neplatí.',401);
   const payload=[job.id,job.accessEpoch,Date.now()+28800000,random()].join('.');const value=payload+'.'+await signature(job.accessSecret,payload);attempts.delete(ip);return reply({ok:true},200,{'set-cookie':`${COOKIE}=${value}; Path=/; Max-Age=28800; HttpOnly; Secure; SameSite=Strict`});
  }
  if(url.pathname==='/api/client-logout'&&request.method==='POST')return reply({ok:true},200,{'set-cookie':`${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`});
  const job=await clientJob(request,env);if(!job)throw fail('Pro otevření zakázky zadejte přístupový kód.',401);
  if(url.pathname==='/api/client-job'&&request.method==='GET')return reply({job:{title:job.title,status:job.dogPhotos&&job.status==='new'?'Čeká na fakturu':LABELS[job.status],service:job.service,dueDate:job.dueDate},files:await jobFiles(env,job)});
  if(url.pathname==='/api/client-file'&&request.method==='GET'){
   if(job.status==='cancelled')throw fail('Zakázka byla zrušena.',403);
   if(job.dogPhotos&&job.status!=='paid')throw fail('Soubory budou dostupné po úhradě.',403);
   return serveFile(env,job.id,url.searchParams.get('file'),url.searchParams.get('preview')==='1',job.dogPhotos);
  }
  throw fail('Stránka nebyla nalezena.',404);
 }catch(error){return reply({error:error.status?error.message:'Klientská galerie je dočasně nedostupná. Zkuste to prosím později.'},error.status||503);}
}

export async function createDogOrder(env,order,context) {
 const {id,name,email,billing,photos,price}=order;
 const groups=[...new Set(photos.map(p=>p.event+' · '+p.folder))];
 const data=validateJob({title:('Dog Shows · '+groups.join(' / ')).slice(0,160),clientName:name,email,service:'Dog Shows',status:'new',price,notes:'Fakturační údaje: '+billing+'\n'+groups.join('\n').slice(0,4000)});
 const job={...data,shortCode:true,id,version:1,dogTermsVersion,dogPhotos:photos,createdAt:now(),updatedAt:now(),accessSecret:random(),accessEpoch:crypto.randomUUID(),notifications:[]};
 await addNotification(job,'created');
 job.notifications[0].body='Potvrzujeme přijetí objednávky Dog Shows na '+photos.length+' fotografií. Celková cena je '+price+' Kč. Fakturu s údaji k převodu zašleme e-mailem. Vybrané fotografie budou dostupné po připsání platby.\n\n'+job.notifications[0].body+'\n\nObjednané fotografie:\n'+photos.map(p=>p.event+' · '+p.folder+' · '+p.name).join('\n')+'\n\nČíslo objednávky: '+id+'\n\nObchodní podmínky jsou přiložené k tomuto e-mailu.';
 job.notifications[0].termsAttachment=dogTermsText;
 job.notifications.push({id:crypto.randomUUID(),kind:'dog-order',to:'diskamilan@gmail.com',state:'pending',createdAt:now(),attempts:0,subject:'Nová objednávka Dog Shows',body:name+' · '+email+'\nFakturační údaje: '+billing+'\nCelkem: '+price+' Kč\n'+photos.map(p=>p.event+' · '+p.folder+' · '+p.name).join('\n')+'\nZakázku najdeš v https://mdvisuals.cz/admin'});
 if(!await putJob(env,job,null)){
  const existing=(await readJob(env,id)).job;
  if(!existing.dogPhotos||existing.email!==email||existing.clientName!==name||existing.dogPhotos.map(p=>p.id).join()!==photos.map(p=>p.id).join())throw fail('Objednávka má jiné údaje.',409);
 }
 context.waitUntil(sendPending(env,id).catch(()=>{}));
}

async function jobFiles(env,job,admin=false){
 if(!admin&&job.status==='cancelled')return [];
 if(!job.dogPhotos)return filesFor(env,job.id);
 if(!admin&&job.status!=='paid')return [];
 const selected=job.dogPhotos.map(p=>({id:p.id,name:p.folder+' / '+p.name,size:p.size,type:'image/jpeg',preview:true,dogPreview:'/api/dog-preview?id='+p.id}));
 return [...selected,...await filesFor(env,job.id)];
}

