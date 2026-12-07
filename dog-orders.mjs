import {dogTermsVersion} from './dog-show-terms.mjs';

import {createDogOrder} from './jobs.mjs';

const previews = 'dog-preview/';
export const dogOriginals = 'private-dog-original/';
const uuid = /^[a-f0-9-]{36}$/;
const reply = (value,status=200) => Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const jpeg = bytes => bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
const clean = (value,max) => typeof value==='string' ? value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max) : '';
const attempts = new Map();

export async function uploadDogPhoto(request,env) {
 if(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin)return reply({error:'Neplatný požadavek.'},403);
 const length=Number(request.headers.get('content-length'));
 if(!length||length>30*1024*1024)return reply({error:'Soubor je příliš velký.'},413);
 try {
  const form=await request.formData();
  const original=form.get('original'),preview=form.get('preview');
  const detail=form.get('detail');
  const id=form.get('id'),showId=form.get('showId'),date=form.get('date');
  const event=clean(form.get('event'),160),folder=clean(form.get('folder'),180),name=clean(form.get('name'),180);
  if(!uuid.test(id)||(!uuid.test(showId)&&showId!=='brno-demo')||!/^\d{4}-\d\d-\d\d$/.test(date)||!event||!folder||!name||!(original instanceof File)||!(preview instanceof File)||original.size>25*1024*1024||preview.size>1024*1024)return reply({error:'Neplatné údaje nebo soubor.'},400);
  const bytes=new Uint8Array(await original.arrayBuffer()),small=new Uint8Array(await preview.arrayBuffer());
  if(!jpeg(bytes)||!jpeg(small))return reply({error:'Pro online prodej nahraj JPG.'},415);
  if(await env.MEDIA.head(previews+id))return reply({ok:true});
  if(detail){if(!(detail instanceof File)||detail.size>3*1024*1024)return reply({error:'Neplatný detail.'},400);const large=new Uint8Array(await detail.arrayBuffer());if(!jpeg(large))return reply({error:'Neplatný detail.'},400);await env.MEDIA.put('dog-detail/'+id,large);}
  await env.MEDIA.put(dogOriginals+id,bytes,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{name,type:'image/jpeg',preview:'true'}});
  await env.MEDIA.put(previews+id,small,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'image/jpeg'},customMetadata:{event,folder,name,date,showId,originalSize:String(bytes.length)}});
  return reply({ok:true});
 }catch{return reply({error:'Fotku se nepodařilo uložit.'},503);}
}

export async function handleDogOrders(request,env,url,context) {
 if(!env.MEDIA)return reply({error:'Galerie není dostupná.'},503);
 try {
  if(url.pathname==='/api/dog-catalog'&&request.method==='GET'){
   const cursor=url.searchParams.get('cursor');
   const page=await env.MEDIA.list({prefix:previews,limit:500,include:['customMetadata'],...(cursor?{cursor}:{})});
   return reply({photos:page.objects.map(o=>({id:o.key.slice(previews.length),...o.customMetadata})),cursor:page.truncated?page.cursor:null});
  }
  if(url.pathname==='/api/dog-preview'&&request.method==='GET'){
   const id=url.searchParams.get('id');
   if(!uuid.test(id))return reply({},404);
   const meta = (await env.MEDIA.head(previews+id))?.customMetadata;
   if (meta?.date === '2026-12-05' && /border collie/i.test(meta.folder || '') && /^Boc_4\.12_praha(?:-\d+)?\.jpg$/i.test(meta.name || '')) {
     const folder = url.searchParams.get('size') === 'detail' ? 'show-dec5' : 'show-dec5-small';
     const path = '/assets/gallery-proof-v2/'+folder+'/'+encodeURIComponent(meta.name.replace(/\.jpg$/i,'.webp'));
     const response = await env.ASSETS.fetch(new Request(new URL(path,url)));
     if (!response.ok) return reply({},404);
     return new Response(response.body,{headers:{'content-type':'image/webp','cache-control':'no-store','x-content-type-options':'nosniff'}});
   }
   const detail=url.searchParams.get('size')==='detail'?await env.MEDIA.get('dog-detail/'+id):null;
   const item=detail||await env.MEDIA.get(previews+id);
   if(!item)return reply({},404);
   return new Response(item.body,{headers:{'content-type':'image/jpeg','cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  }
  if(url.pathname!=='/api/dog-order'||request.method!=='POST')return reply({},405);
  if(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.startsWith('application/json'))return reply({},403);
  const length=Number(request.headers.get('content-length'));
  if(!length||length>8192)return reply({error:'Objednávka je příliš dlouhá.'},413);
  const data=await request.json();
  if(data?.terms!==dogTermsVersion)return reply({error:'Potvrďte aktuální obchodní podmínky. Pokud je stránka otevřená delší dobu, obnovte ji.'},400);
  if(!uuid.test(data.id)||data.website||!Array.isArray(data.photos)||!data.photos.length||data.photos.length>50||data.photos.some(id=>!uuid.test(id)))return reply({error:'Vyberte 1 až 50 skutečných fotografií.'},400);
  const name=clean(data.name,120),email=clean(data.email,254).toLowerCase(),billing=clean(data.billing,500);
  if(!name||!billing||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return reply({error:'Vyplňte jméno, e-mail a fakturační adresu.'},400);
  const ip=request.headers.get('cf-connecting-ip')||'unknown',now=Date.now();
  for(const [key,item] of attempts)if(item.until<=now)attempts.delete(key);
  if(attempts.size>=5000)attempts.delete(attempts.keys().next().value);
  const rate=attempts.get(ip)||{count:0,until:now+600000};
  if(rate.count>=5)return reply({error:'Příliš mnoho objednávek. Zkuste to za deset minut.'},429);
  rate.count++;attempts.set(ip,rate);
  const photos=[];
  for(const id of new Set(data.photos)){
   const object=await env.MEDIA.head(previews+id);
   if(!object?.customMetadata?.showId)return reply({error:'Některá fotografie už není v nabídce.'},400);
   const {originalSize,...details}=object.customMetadata;
   photos.push({id,size:Number(originalSize)||object.size,...details});
  }
  const n=photos.length,price=n*(n>=10?89:n>=5?119:n>=2?149:179);
  await createDogOrder(env,{id:data.id,name,email,billing,photos,price},context);
  return reply({ok:true,reference:data.id,price},201);
 }catch(error){return reply({error:error.status?error.message:'Objednávku se nepodařilo potvrdit. Zkuste ji odeslat znovu.'},error.status||503);}
}
