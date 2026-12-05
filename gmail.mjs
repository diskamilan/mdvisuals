// Gmail credentials and refresh tokens stay in the private R2 namespace.
// This integration requests gmail.send plus the basic account email; it cannot read messages.
const CONFIG_KEY = 'private-mail/gmail-config.json';
const TOKEN_KEY = 'private-mail/gmail-connection.json';
const STATE_PREFIX = 'private-mail/oauth-state/';
const SENDER = 'diskamilan@gmail.com';
const ORIGIN = 'https://mdvisuals.cz';
const REDIRECT = ORIGIN + '/api/gmail-callback';
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const SCOPES = 'openid email ' + SCOPE;
const STATE_COOKIE = '__Host-md-gmail-state';
const encode = new TextEncoder();
const headers = {'cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'};
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{...headers,'content-type':'application/json; charset=utf-8'}});
const error = (message,status=400) => Object.assign(new Error(message),{status});
const blocked = message => Object.assign(new Error(message),{blocked:true});
const hex = bytes => Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
function base64(bytes){let text='';for(const byte of new Uint8Array(bytes))text+=String.fromCharCode(byte);return btoa(text);}
const base64url = bytes => base64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(text)));
let cachedAccess;
let refreshInProgress;
async function record(env,key){const object=await env.MEDIA.get(key);return object?{data:await object.json(),etag:object.etag}:null;}
async function save(env,key,data,etag){return env.MEDIA.put(key,JSON.stringify(data),{httpMetadata:{contentType:'application/json'},...(etag?{onlyIf:{etagMatches:etag}}:{})});}
async function config(env){const stored=await record(env,CONFIG_KEY);return stored?.data||null;}
async function connection(env){const stored=await record(env,TOKEN_KEY);return stored?.data||null;}
export async function gmailStatus(env){
 if(!env.MEDIA)return {configured:false,connected:false,sender:SENDER,redirectUri:REDIRECT,error:'Online úložiště není dostupné.'};
 const settings=await config(env);const token=await connection(env);
 const connected=Boolean(settings&&token?.refreshToken&&token.clientId===settings.clientId&&token.email===SENDER&&token.state==='connected');
 return {configured:Boolean(settings?.clientId&&settings?.clientSecret),connected,sender:SENDER,redirectUri:REDIRECT,clientId:settings?.clientId||'',connectedAt:connected?token.connectedAt:null,error:token?.state==='needs_reconnect'?token.lastError||'Gmail je potřeba znovu připojit.':''};
}
async function inputJson(request){
 if(!request.headers.get('content-type')?.startsWith('application/json'))throw error('Neplatný formát údajů.',415);
 const reader=request.body?.getReader();if(!reader)throw error('Chybí údaje.');const chunks=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();throw error('Údaje jsou příliš dlouhé.',413);}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 try{const data=JSON.parse(new TextDecoder().decode(bytes));if(!data||typeof data!=='object'||Array.isArray(data))throw 0;return data;}catch{throw error('Údaje se nepodařilo načíst.');}
}
async function googleToken(parameters){
 let response;try{response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(parameters),signal:AbortSignal.timeout(15000)});}catch{throw blocked('Google je dočasně nedostupný. Zkus připojení znovu.');}
 const data=await response.json().catch(()=>({}));if(!response.ok||!data.access_token)throw Object.assign(blocked(data.error==='invalid_grant'?'Připojení ke Googlu už neplatí. Připoj Gmail znovu.':'Google připojení nepotvrdil. Zkontroluj nastavení aplikace a připoj Gmail znovu.'),{googleCode:String(data.error||'token_error')});return data;
}
async function revoke(token){if(!token)return;try{await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token}),signal:AbortSignal.timeout(15000)});}catch{/* Local disconnect still prevents any further send by this website. */}}
async function cleanStates(env){const page=await env.MEDIA.list({prefix:STATE_PREFIX,limit:100,include:['customMetadata']});const stale=page.objects.filter(object=>Number(object.customMetadata?.expires||0)<Date.now()).map(object=>object.key);if(stale.length)await env.MEDIA.delete(stale);}
export async function handleGmailAdmin(request,env,url){
 try{
  if(!env.MEDIA)throw error('Online úložiště není dostupné.',503);
  const action=url.searchParams.get('api');
  if(action==='mail-status'&&request.method==='GET')return json(await gmailStatus(env));
  if(request.method!=='POST'||request.headers.get('origin')!==ORIGIN||url.origin!==ORIGIN)throw error('Propojení nastav přímo na https://mdvisuals.cz/admin.',403);
  const input=await inputJson(request);
  if(action==='mail-config'){
   if((await gmailStatus(env)).connected)throw error('Před změnou aplikace nejdřív odpoj Gmail.',409);
   const clientId=typeof input.clientId==='string'?input.clientId.trim():'';const clientSecret=typeof input.clientSecret==='string'?input.clientSecret.trim():'';
   if(clientId.length>300||!/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId)||!/^[a-zA-Z0-9_-]{10,256}$/.test(clientSecret))throw error('Vlož platné ID a tajný klíč webové aplikace z Google Cloud.');
   await save(env,CONFIG_KEY,{clientId,clientSecret,sender:SENDER,updatedAt:new Date().toISOString()});cachedAccess=null;
   return json({ok:true,...await gmailStatus(env)});
  }
  if(action==='mail-connect'){
   const settings=await config(env);if(!settings)throw error('Nejdřív vlož nastavení aplikace Google.');
   await cleanStates(env);
   const state=random(),verifier=random(),expires=Date.now()+600000;
   await env.MEDIA.put(STATE_PREFIX+hex(await digest(state))+'.json',JSON.stringify({verifier,clientId:settings.clientId,expires,used:false}),{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{expires:String(expires)}});
   const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');auth.search=new URLSearchParams({client_id:settings.clientId,redirect_uri:REDIRECT,response_type:'code',scope:SCOPES,access_type:'offline',prompt:'consent',login_hint:SENDER,state,code_challenge:base64url(await digest(verifier)),code_challenge_method:'S256',include_granted_scopes:'false'}).toString();
   return new Response(JSON.stringify({url:auth.toString()}),{headers:{...headers,'content-type':'application/json; charset=utf-8','set-cookie':`${STATE_COOKIE}=${state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`}});
  }
  if(action==='mail-disconnect'){
   const stored=await record(env,TOKEN_KEY);cachedAccess=null;
   if(stored){const disconnected={...stored.data,state:'disconnected',refreshToken:'',disconnectedAt:new Date().toISOString()};if(!await save(env,TOKEN_KEY,disconnected,stored.etag))throw error('Nastavení se právě mění. Obnov stránku a zkus to znovu.',409);await revoke(stored.data.refreshToken);}
   return json({ok:true,...await gmailStatus(env)});
  }
  throw error('Neplatný požadavek.',405);
 }catch(err){return json({error:err.status?err.message:'Propojení se nepodařilo uložit. Zkus to prosím znovu.'},err.status||503);}
}
function callbackRedirect(result){return new Response(null,{status:303,headers:{...headers,location:ORIGIN+'/admin?gmail='+result+'#mail-settings','set-cookie':`${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`}});}
export async function handleGmailCallback(request,env,url){
 if(request.method!=='GET'||url.origin!==ORIGIN||!env.MEDIA)return json({error:'Neplatná návratová adresa.'},400);
 const state=url.searchParams.get('state')||'';const cookie=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(STATE_COOKIE+'='))?.slice(STATE_COOKIE.length+1);
 if(!/^[a-f0-9]{64}$/.test(state)||cookie!==state)return callbackRedirect('expired');
 const stateKey=STATE_PREFIX+hex(await digest(state))+'.json';let stored;try{stored=await record(env,stateKey);}catch{return callbackRedirect('error');}
 if(!stored||stored.data.used||stored.data.expires<Date.now())return callbackRedirect('expired');
 // Atomically consume the single-use state before exchanging a Google authorization code.
 const consumed=await save(env,stateKey,{...stored.data,used:true},stored.etag);if(!consumed)return callbackRedirect('expired');
 if(url.searchParams.has('error'))return callbackRedirect('cancelled');
 let issued;
 try{
  const settings=await config(env);if(!settings||settings.clientId!==stored.data.clientId)throw error('Nastavení aplikace se změnilo.');
  const code=url.searchParams.get('code');if(!code||code.length>4096)throw error('Google nevrátil přihlašovací kód.');
  issued=await googleToken({client_id:settings.clientId,client_secret:settings.clientSecret,code,code_verifier:stored.data.verifier,redirect_uri:REDIRECT,grant_type:'authorization_code'});
  const granted=String(issued.scope||'').split(' ');if(!granted.includes(SCOPE))throw error('Chybí oprávnění odesílat e-maily.');
  const response=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{authorization:'Bearer '+issued.access_token},signal:AbortSignal.timeout(15000)});const identity=await response.json();
  if(!response.ok||identity.email_verified!==true||String(identity.email||'').toLowerCase()!==SENDER){await revoke(issued.refresh_token||issued.access_token);return callbackRedirect('wrong-account');}
  const previous=await connection(env);const refreshToken=issued.refresh_token||(previous?.clientId===settings.clientId&&previous?.email===SENDER?previous.refreshToken:null);if(!refreshToken)throw error('Google neposkytl trvalé připojení. Připoj účet znovu.');
  const connectionId=crypto.randomUUID();await save(env,TOKEN_KEY,{clientId:settings.clientId,email:SENDER,refreshToken,connectionId,state:'connected',scope:granted,connectedAt:new Date().toISOString()});
  cachedAccess={connectionId,accessToken:issued.access_token,expires:Date.now()+Math.max(0,Number(issued.expires_in||3600)-120)*1000};
  return callbackRedirect('connected');
 }catch{if(issued?.refresh_token)await revoke(issued.refresh_token);return callbackRedirect('error');}
}
async function accessToken(env){
 const settings=await config(env);const stored=await record(env,TOKEN_KEY);const linked=stored?.data;
 if(!settings||!linked?.refreshToken||linked.clientId!==settings.clientId||linked.email!==SENDER||linked.state!=='connected')throw blocked('Gmail zatím není připojený. V administraci dokonči přihlášení Google.');
 if(cachedAccess?.connectionId===linked.connectionId&&cachedAccess.expires>Date.now())return cachedAccess.accessToken;
 if(refreshInProgress?.connectionId===linked.connectionId)return refreshInProgress.promise;
 const promise=(async()=>{
  try{
   const data=await googleToken({client_id:settings.clientId,client_secret:settings.clientSecret,refresh_token:linked.refreshToken,grant_type:'refresh_token'});
   const current=await record(env,TOKEN_KEY);if(current?.data.connectionId!==linked.connectionId||current.data.state!=='connected')throw blocked('Gmail byl odpojený.');
   if(data.refresh_token&&data.refresh_token!==linked.refreshToken)await save(env,TOKEN_KEY,{...current.data,refreshToken:data.refresh_token},current.etag);
   cachedAccess={connectionId:linked.connectionId,accessToken:data.access_token,expires:Date.now()+Math.max(0,Number(data.expires_in||3600)-120)*1000};return data.access_token;
  }catch(err){cachedAccess=null;if(err.googleCode==='invalid_grant'||err.googleCode==='invalid_client'){const current=await record(env,TOKEN_KEY);if(current?.data.connectionId===linked.connectionId)await save(env,TOKEN_KEY,{...current.data,state:'needs_reconnect',lastError:'Google připojení zrušil nebo vypršelo. Připoj Gmail znovu.'},current.etag);}throw err;
  }
 })();refreshInProgress={connectionId:linked.connectionId,promise};try{return await promise;}finally{if(refreshInProgress?.promise===promise)refreshInProgress=null;}
}
function encodedHeader(value){
 const chunks=[];let chunk='';let length=0;
 for(const character of String(value).replace(/[\r\n]/g,' ')){const bytes=encode.encode(character).length;if(length+bytes>42){chunks.push(chunk);chunk='';length=0;}chunk+=character;length+=bytes;}if(chunk)chunks.push(chunk);
 return chunks.map(part=>'=?UTF-8?B?'+base64(encode.encode(part))+'?=').join('\r\n ');
}
export async function sendGmailNotification(env,notification){
 const token=await accessToken(env);if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(notification.to)||/[\r\n]/.test(notification.to))throw blocked('E-mail klienta má neplatný formát.');

 const headers=[`From: MD Visuals <${SENDER}>`,`To: ${notification.to}`,`Reply-To: ${SENDER}`,`Subject: ${encodedHeader(notification.subject)}`,`Date: ${new Date().toUTCString()}`,`Message-ID: <${notification.id}@mdvisuals.cz>`,'MIME-Version: 1.0'];
 const mimeBase64=value=>(base64(encode.encode(value)).match(/.{1,76}/g)||[]).join('\r\n');
 const plain=['Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',mimeBase64(notification.body)];
 const escapeHtml=value=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const highlight=notification.body.includes('https://mdvisuals.cz/#klientska-zona') && notification.body.includes('Přístupový kód:');
 let body=plain;
 if(highlight){
  const html=notification.body.split('\n').map(line=>{
   if(line==='https://mdvisuals.cz/#klientska-zona')return '<strong><a href="https://mdvisuals.cz/#klientska-zona">https://mdvisuals.cz/#klientska-zona</a></strong>';
   if(line.startsWith('Přístupový kód:'))return '<strong>'+escapeHtml(line)+'</strong>';
   return escapeHtml(line);
  }).join('<br>');
  const alternative='mdvisuals-alt-'+crypto.randomUUID();
  body=['Content-Type: multipart/alternative; boundary="'+alternative+'"','','--'+alternative,...plain,'--'+alternative,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',mimeBase64('<!doctype html><html><body style="font-family:Arial,sans-serif;line-height:1.55">'+html+'</body></html>'),'--'+alternative+'--'];
 }
 const boundary='mdvisuals-'+crypto.randomUUID();
 const attachments=[];
 if(notification.termsAttachment)attachments.push(['text/plain; charset=UTF-8','obchodni-podminky-dog-shows.txt',mimeBase64(notification.termsAttachment)]);
 if(notification.invoiceBytes)attachments.push(['application/pdf','faktura.pdf',(base64(notification.invoiceBytes).match(/.{1,76}/g)||[]).join('\r\n')]);
 const parts=attachments.length
  ? ['Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,...body,...attachments.flatMap(([type,name,data])=>['--'+boundary,'Content-Type: '+type,'Content-Disposition: attachment; filename="'+name+'"','Content-Transfer-Encoding: base64','',data]),'--'+boundary+'--','']
  : body;
 const mime=[...headers,...parts].join('\r\n');
 let response;try{response=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({raw:base64url(encode.encode(mime))}),signal:AbortSignal.timeout(20000)});}catch{throw Object.assign(new Error('Google nevrátil potvrzení odeslání. Před opakováním zkontroluj složku Odeslané v Gmailu.'),{uncertain:true});}
 const data=await response.json().catch(()=>({}));if(response.ok&&data.id)return data.id;
 if(response.ok||response.status>=500)throw Object.assign(new Error('Výsledek odeslání nelze potvrdit. Zkontroluj složku Odeslané v Gmailu.'),{uncertain:true});
 if(response.status===401){cachedAccess=null;throw blocked('Google připojení odmítl. Připoj Gmail znovu.');}
 const reason=data.error?.errors?.[0]?.reason||'';if(response.status===429||/quota|rateLimit|dailyLimit/i.test(reason))throw new Error('Byl dosažen limit odesílání Gmailu. Zpráva zůstává připravená na další pokus.');
 throw blocked('Google odeslání nepovolil. Zkontroluj, že je v projektu zapnuté Gmail API a udělené oprávnění odesílat zprávy.');
}
