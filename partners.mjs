// Stored independently from photo settings and private client files.
const KEY = 'metadata/site-partners.json';
const MEDIA_KEY = /^site-media\/[0-9a-f-]+\.(jpg|png|webp|avif)$/i;
const reply = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'},
});
function normalize(items) {
  if (!Array.isArray(items) || items.length > 24) throw new Error('Do proužku můžeš přidat nejvýše 24 log.');
  const ids = new Set();
  return items.map(item => {
    if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(item.id) || ids.has(item.id)) throw new Error('Neplatné logo. Obnov seznam a zkus to znovu.');
    ids.add(item.id);
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('U každého loga vyplň název firmy (nejvýše 100 znaků).');
    if (typeof item.key !== 'string' || !MEDIA_KEY.test(item.key)) throw new Error('U každé firmy nejdřív nahraj logo.');
    let url = typeof item.url === 'string' ? item.url.trim() : '';
    if (url) {
      let parsed;
      try { parsed = new URL(url); } catch { throw new Error('Odkaz na firmu musí být úplná adresa začínající https://.'); }
      if (url.length > 2048 || parsed.protocol !== 'https:' || parsed.username || parsed.password || /[\u0000-\u001f\u007f]/.test(url)) throw new Error('Odkaz na firmu musí být bezpečná adresa začínající https://.');
      url = parsed.href;
    }
    return {id:item.id, name, key:item.key, url};
  });
}
async function read(bucket) {
  const object = await bucket.get(KEY);
  if (!object) return {items:[], version:'', etag:null};
  const value = await object.json();
  if (typeof value.version !== 'string') throw new Error('Invalid settings');
  return {items:normalize(value.items), version:value.version, etag:object.etag};
}
export async function handlePublicPartners(env) {
  if (!env.MEDIA) return reply({items:[]});
  try {
    const {items} = await read(env.MEDIA);
    return reply({items:items.map(({name,key,url}) => ({name,url,image:'/media/'+key}))});
  } catch { return reply({error:'Loga se nepodařilo načíst.'},503); }
}
// The caller verifies Cloudflare Access before invoking the admin handler.
export async function handlePartnersAdmin(request,env) {
  if (!env.MEDIA) return reply({error:'Online úložiště není dostupné.'},503);
  if (request.method === 'GET') {
    try {const {items,version} = await read(env.MEDIA); return reply({items,version});}
    catch {return reply({error:'Loga se nepodařilo načíst. Obnov administraci.'},503);}
  }
  if (request.method !== 'POST') return reply({error:'Nepodporovaný požadavek.'},405);
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply({error:'Uložení musí přijít přímo z administrace.'},403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({error:'Neplatný formát.'},415);
  let input,items;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error('Chybí nastavení log.');
    const chunks=[]; let size=0;
    while(true) {
      const {done,value}=await reader.read(); if(done)break;
      size+=value.byteLength;
      if(size>65536){await reader.cancel();return reply({error:'Příliš velké nastavení log.'},413);}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    input=JSON.parse(new TextDecoder().decode(bytes));
    if(typeof input?.version!=='string')throw new Error('Nastavení se ještě nenačetlo. Obnov administraci.');
    items=normalize(input.items);
  } catch(error){return reply({error:error.message||'Neplatné údaje.'},400);}
  try {
    const current=await read(env.MEDIA);
    if(input.version!==current.version)return reply({error:'Loga mezitím změnilo jiné okno. Obnov seznam a úpravy zopakuj.'},409);
    for(const item of items)if(!(await env.MEDIA.head(item.key)))return reply({error:'Logo firmy „'+item.name+'“ už není v úložišti. Nahraj ho znovu.'},400);
    const version=crypto.randomUUID();
    const stored=await env.MEDIA.put(KEY,JSON.stringify({items,version,updatedAt:new Date().toISOString()}),{
      onlyIf:current.etag?{etagMatches:current.etag}:{etagDoesNotMatch:'*'},
      httpMetadata:{contentType:'application/json; charset=utf-8',cacheControl:'no-store'},
    });
    if(!stored)return reply({error:'Loga právě ukládá jiné okno. Obnov seznam a úpravy zopakuj.'},409);
    return reply({ok:true,items,version});
  }catch{return reply({error:'Uložení se nezdařilo. Úpravy zůstaly v tomto okně, zkus je uložit znovu.'},503);}
}
