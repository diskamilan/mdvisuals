import { sendGmailNotification } from './gmail.mjs';

const archive = 'BOC-Praha-2026-12-04.zip';
const secretKey = 'private-trial/boc-praha-signing-key';
const limits = new Map();
const json = (body,status=200) => Response.json(body,{status,headers:{'cache-control':'no-store'}});
async function signingKey(bucket) {
  let obj = await bucket.get(secretKey);
  if (!obj) {
    await bucket.put(secretKey, crypto.randomUUID()+crypto.randomUUID(), {onlyIf:{etagDoesNotMatch:'*'}});
    obj = await bucket.get(secretKey);
  }
  return crypto.subtle.importKey('raw',new TextEncoder().encode(await obj.text()),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function handleTrialGallery(request,env,url) {
  try {
    if(request.method==='GET'){
      const expires=url.searchParams.get('expires')||'', sig=url.searchParams.get('sig')||'';
      if(!/^\d{13}$/.test(expires)||Number(expires)<Date.now()||!/^([a-f0-9]{2}){32}$/.test(sig))return json({error:'Odkaz vypršel. Nový získáte na stránce Dog Shows.'},403);
      const valid=await crypto.subtle.verify('HMAC',await signingKey(env.MEDIA),Uint8Array.from(sig.match(/../g),v=>parseInt(v,16)),new TextEncoder().encode(archive+expires));
      if(!valid)return json({},403);
      const file=await env.MEDIA.get(archive);
      if(!file)return json({},404);
      return new Response(file.body,{headers:{'content-type':'application/zip','content-disposition':'attachment; filename="'+archive+'"','cache-control':'private, no-store','referrer-policy':'no-referrer'}});
    }
    if(request.method!=='POST'||request.headers.get('origin')!==url.origin)return json({},403);
    if(!request.headers.get('content-type')?.startsWith('application/json')||Number(request.headers.get('content-length')||9999)>1024)return json({},400);
    const input=await request.json(),email=String(input.email||'').trim();
    if(input.website||email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return json({error:'Zkontrolujte e-mailovou adresu.'},400);
    const now=Date.now(),ip=request.headers.get('cf-connecting-ip')||'local';
    for(const [key,value] of limits)if(value.until<=now)limits.delete(key);
    const rate=limits.get(ip)||{count:0,until:now+600000};
    if(rate.count>=5)return json({error:'Další odkaz si můžete vyžádat za deset minut.'},429);
    rate.count++;limits.set(ip,rate);
    if(!await env.MEDIA.head(archive))return json({error:'Galerii právě připravujeme.'},503);
    const expires=String(now+7*86400000);
    const signature=new Uint8Array(await crypto.subtle.sign('HMAC',await signingKey(env.MEDIA),new TextEncoder().encode(archive+expires)));
    const link='https://mdvisuals.cz/api/boc-praha?expires='+expires+'&sig='+Array.from(signature,n=>n.toString(16).padStart(2,'0')).join('');
    await sendGmailNotification(env,{id:crypto.randomUUID(),to:email,subject:'BOC Praha · galerie zdarma ke stažení',body:'Dobrý den,\n\nzde si můžete stáhnout všech 32 fotografií z výstavy BOC Praha ze 4. prosince v jednom ZIP souboru. Odkaz platí 7 dní.\n\n'+link+'\n\nMilan Diška · MD Visuals'});
    return json({ok:true});
  }catch{return json({error:'Odeslání nebo stažení se nepodařilo potvrdit. Zkuste to prosím později.'},503);}
}