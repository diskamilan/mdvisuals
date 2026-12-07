import { handlePublicPartners, handlePartnersAdmin } from './partners.mjs';
import { handleTrialGallery } from './trial-gallery.mjs';
import {uploadDogPhoto,handleDogOrders} from './dog-orders.mjs';
import { handleGmailAdmin, handleGmailCallback } from './gmail.mjs';
import { handleJobsAdmin, handleClientApi, handleDogWithdrawal, retryJobEmails } from './jobs.mjs';
const GALLERY_DEFAULT_PHOTOS = {"graphics-1":"/assets/grafika-ukazka-1.svg","graphics-2":"/assets/grafika-ukazka-2.svg","graphics-3":"/assets/grafika-ukazka-3.svg","products-1": "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=85", "products-2": "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=900&q=85", "products-3": "https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&w=900&q=85", "sport-1": "https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=900&q=85", "sport-2": "https://images.unsplash.com/photo-1504450758481-7338eba7524a?auto=format&fit=crop&w=900&q=85", "sport-3": "https://images.unsplash.com/photo-1531415074968-036ba1b575da?auto=format&fit=crop&w=900&q=85", "animals-1": "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=900&q=85", "animals-2": "https://images.unsplash.com/photo-1543466835-00a7907e9de1?auto=format&fit=crop&w=900&q=85", "animals-3": "https://images.unsplash.com/photo-1537151625747-768eb6cf92b2?auto=format&fit=crop&w=900&q=85", "snowparks-1": "https://images.unsplash.com/photo-1517299321609-52687d1bc55a?auto=format&fit=crop&w=900&q=85", "snowparks-2": "https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=900&q=85", "snowparks-3": "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=900&q=85"};
const SETTINGS_KEY = "metadata/site-photo-settings.json";
const CATEGORY_GALLERIES_KEY = "metadata/site-category-galleries.json";
const HERO_CAPTION_KEY = "metadata/home-hero-caption.json";
const DEFAULT_HERO_CAPTION = "Zvířata · venkovní portrét";
const MEDIA_PREFIX = "site-media/";
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const GALLERY_CATEGORIES = ["products", "sport", "animals", "snowparks", "graphics"];
const MEDIA_KEY_PATTERN = /^site-media\/[0-9a-f-]+\.(jpg|png|webp|avif)$/i;
const GALLERY_ID_PATTERN = /^[a-z0-9-]{1,80}$/i;
const ALLOWED_SLOTS = new Set([
  "home-graphics", "graphics-hero", "graphics-1", "graphics-2", "graphics-3",
  "home-dog-shows", "home-hero", "home-products", "home-sport", "home-animals", "home-snowparks", "home-about",
  "products-hero", "products-1", "products-2", "products-3",
  "sport-hero", "sport-1", "sport-2", "sport-3",
  "animals-hero", "animals-1", "animals-2", "animals-3",
  "snowparks-hero", "snowparks-1", "snowparks-2", "snowparks-3",
]);

let accessKeysCache;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders },
  });
}

function decodePart(part) {
  try {
    return atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  } catch {
    throw new Error("Invalid token encoding");
  }
}

function decodeJsonPart(part) {
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(decodePart(part), char => char.charCodeAt(0))));
}

async function getAccessKeys(teamDomain, refresh = false) {
  if (!refresh && accessKeysCache?.expiresAt > Date.now()) return accessKeysCache.keys;
  const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Unable to load Access signing keys");
  const payload = await response.json();
  if (!Array.isArray(payload.keys)) throw new Error("Access signing keys are missing");
  accessKeysCache = { keys: payload.keys, expiresAt: Date.now() + 5 * 60 * 1000 };
  return payload.keys;
}

async function verifyAdmin(request, env) {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return false;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return false;
  try {
    const [encodedHeader, encodedPayload, encodedSignature] = token.split(".");
    if (!encodedHeader || !encodedPayload || !encodedSignature) return false;
    const header = decodeJsonPart(encodedHeader);
    const claims = decodeJsonPart(encodedPayload);
    if (header.alg !== "RS256" || !header.kid) return false;
    const expectedIssuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, "");
    const expectedAudience = env.ACCESS_AUD;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== expectedIssuer || !audiences.includes(expectedAudience)) return false;
    if (!Number.isFinite(claims.exp) || claims.exp <= now || (claims.nbf && claims.nbf > now + 60)) return false;
    if (env.ADMIN_EMAIL && String(claims.email || "").toLowerCase() !== env.ADMIN_EMAIL.toLowerCase()) return false;
    let keys = await getAccessKeys(expectedIssuer);
    let jwk = keys.find(key => key.kid === header.kid);
    if (!jwk) {
      keys = await getAccessKeys(expectedIssuer, true);
      jwk = keys.find(key => key.kid === header.kid);
    }
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const signed = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
    const signature = Uint8Array.from(decodePart(encodedSignature), char => char.charCodeAt(0));
    return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
  } catch {
    return false;
  }
}

function missingStorage() {
  return json({ error: "Online úložiště ještě není připojené. Zkus to prosím později." }, 503);
}

async function readSettings(bucket) {
  const object = await bucket.get(SETTINGS_KEY);
  if (!object) return { slots: {} };
  try {
    const value = await object.json();
    return value && typeof value.slots === "object" && value.slots ? value : { slots: {} };
  } catch {
    return { slots: {} };
  }
}

async function readHeroCaption(bucket) {
  const object = await bucket.get(HERO_CAPTION_KEY);
  if (!object) return DEFAULT_HERO_CAPTION;
  const value = await object.json();
  if (!value || typeof value.caption !== "string") throw new Error("Invalid caption");
  return value.caption;
}

function normalizeCategoryGalleries(categories) {
  if (!categories || typeof categories !== "object" || Array.isArray(categories)) throw new Error("Invalid categories");
  if (Object.keys(categories).some(category => !GALLERY_CATEGORIES.includes(category))) throw new Error("Invalid category");
  const result = {};
  for (const category of GALLERY_CATEGORIES) {
    const gallery = categories[category] ?? { hidden: [], added: [] };
    if (!gallery || typeof gallery !== "object" || Array.isArray(gallery) || !Array.isArray(gallery.hidden) || !Array.isArray(gallery.added) || gallery.hidden.length > 3 || gallery.added.length > 100) throw new Error("Invalid gallery");
    const hidden = new Set();
    for (const slot of gallery.hidden) {
      if (typeof slot !== "string" || ![1, 2, 3].some(number => slot === `${category}-${number}`) || hidden.has(slot)) throw new Error("Invalid hidden slot");
      hidden.add(slot);
    }
    const ids = new Set([1, 2, 3].map(number => `${category}-${number}`));
    const added = gallery.added.map(item => {
      if (!item || typeof item !== "object" || typeof item.id !== "string" || !GALLERY_ID_PATTERN.test(item.id) || ids.has(item.id) || typeof item.key !== "string" || !MEDIA_KEY_PATTERN.test(item.key)) throw new Error("Invalid added photo");
      ids.add(item.id);
      return { id: item.id, key: item.key };
    });
    const order = gallery.order ?? [];
    if (!Array.isArray(order) || order.length > 103 || order.some(id => typeof id !== "string" || !ids.has(id)) || new Set(order).size !== order.length) throw new Error("Invalid photo order");
    const cover = gallery.cover ?? null;
    if (cover !== null && (typeof cover !== "string" || !ids.has(cover))) throw new Error("Invalid album cover");
    result[category] = { hidden: [...hidden], added, order: [...order, ...[...ids].filter(id => !order.includes(id))], cover: hidden.has(cover) ? null : cover };
  }
  return result;
}

async function readCategoryGalleries(bucket) {
  const object = await bucket.get(CATEGORY_GALLERIES_KEY);
  if (!object) return normalizeCategoryGalleries({});
  const value = await object.json();
  return normalizeCategoryGalleries(value?.categories);
}

function mimeExtension(type) {
  return ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" })[type] || "";
}

function hasValidImageSignature(bytes, type) {
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  if (type === "image/webp") return String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (type === "image/avif") {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    return String.fromCharCode(...bytes.slice(4, 8)) === "ftyp" && ["avif", "avis"].includes(brand);
  }
  return false;
}

async function listMedia(bucket) {
  const result = await bucket.list({ prefix: MEDIA_PREFIX, limit: 1000 });
  return result.objects.map(object => ({
    key: object.key,
    name: object.customMetadata?.originalName || object.key.split("/").pop(),
    size: object.size,
    type: object.httpMetadata?.contentType || "application/octet-stream",
    uploadedAt: object.customMetadata?.uploadedAt || object.uploaded?.toISOString?.() || "",
    url: `/media/${object.key.split("/").map(encodeURIComponent).join("/")}`,
  }));
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

async function handleAdminApi(request, env, url) {
  if (!env.MEDIA) return missingStorage();
  if (!(await verifyAdmin(request, env))) return json({ error: "Přihlášení vypršelo nebo nemáš oprávnění." }, 403);
  const action = url.searchParams.get("api");

  if (request.method === "GET" && action === "site-media") {
    try { return json({ media: await listMedia(env.MEDIA) }); }
    catch { return missingStorage(); }
  }

  if (request.method === "GET" && action === "site-photos") {
    try { return json(await readSettings(env.MEDIA)); }
    catch { return missingStorage(); }
  }

  if (request.method === "GET" && action === "category-galleries") {
    try { return json({ categories: await readCategoryGalleries(env.MEDIA) }); }
    catch { return json({ error: "Galerie kategorií se nepodařilo načíst." }, 503); }
  }

  if (request.method === "POST" && action === "category-galleries") {
    if (!sameOrigin(request)) return json({ error: "Požadavek musí přijít z tohoto webu." }, 403);
    let categories;
    try {
      const input = await request.json();
      categories = normalizeCategoryGalleries(input?.categories);
    } catch { return json({ error: "Neplatný výběr fotografií v kategoriích." }, 400); }
    try {
      const keys = new Set(Object.values(categories).flatMap(gallery => gallery.added.map(photo => photo.key)));
      for (const key of keys) {
        if (!(await env.MEDIA.head(key))) return json({ error: "Některá vybraná fotka už neexistuje." }, 400);
      }
      await env.MEDIA.put(CATEGORY_GALLERIES_KEY, JSON.stringify({ categories, updatedAt: new Date().toISOString() }), {
        httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
      });
      return json({ ok: true, categories });
    } catch { return missingStorage(); }
  }

  if (request.method === "GET" && action === "hero-caption") {
    try { return json({ caption: await readHeroCaption(env.MEDIA) }); }
    catch { return json({ error: "Popisek se nepodařilo načíst." }, 503); }
  }

  if (request.method === "POST" && action === "hero-caption") {
    if (!sameOrigin(request)) return json({ error: "Požadavek musí přijít z tohoto webu." }, 403);
    let input;
    try { input = await request.json(); } catch { return json({ error: "Neplatná data." }, 400); }
    if (!input || typeof input.caption !== "string" || input.caption.length > 100 || /[\u0000-\u001f\u007f]/.test(input.caption)) {
      return json({ error: "Popisek může mít nejvýše 100 znaků a musí být na jednom řádku." }, 400);
    }
    const caption = input.caption.trim();
    try {
      await env.MEDIA.put(HERO_CAPTION_KEY, JSON.stringify({ caption, updatedAt: new Date().toISOString() }), {
        httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
      });
      return json({ ok: true, caption });
    } catch { return missingStorage(); }
  }

  if (request.method === "POST" && action === "site-media") {
    if (!sameOrigin(request)) return json({ error: "Požadavek musí přijít z tohoto webu." }, 403);
    const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const length = Number(request.headers.get("content-length") || 0);
    if (!ALLOWED_TYPES.has(type)) return json({ error: "Nahraj JPEG, PNG, WebP nebo AVIF." }, 415);
    if (length > MAX_IMAGE_BYTES) return json({ error: "Fotka musí mít nejvýše 25 MB." }, 413);
    if (!request.body) return json({ error: "Soubor se nepodařilo načíst." }, 400);
    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_IMAGE_BYTES) {
          await reader.cancel();
          return json({ error: "Fotka musí mít nejvýše 25 MB." }, 413);
        }
        chunks.push(value);
      }
    } catch {
      return json({ error: "Soubor se nepodařilo načíst." }, 400);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (!bytes.length || !hasValidImageSignature(bytes, type)) {
      return json({ error: "Soubor neodpovídá podporovanému formátu obrázku." }, 415);
    }
    let originalName = "fotografie";
    try { originalName = decodeURIComponent(request.headers.get("x-file-name") || "fotografie"); } catch { /* use fallback */ }
    originalName = originalName.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 180) || "fotografie";
    const key = `${MEDIA_PREFIX}${crypto.randomUUID()}.${mimeExtension(type)}`;
    const uploadedAt = new Date().toISOString();
    try {
      await env.MEDIA.put(key, bytes, {
        httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" },
        customMetadata: { originalName, uploadedAt },
      });
      return json({ media: { key, name: originalName, size: bytes.byteLength, type, uploadedAt, url: `/media/${key}` } }, 201);
    } catch {
      return missingStorage();
    }
  }

  if (request.method === "POST" && action === "site-photos") {
    if (!sameOrigin(request)) return json({ error: "Požadavek musí přijít z tohoto webu." }, 403);
    let input;
    try { input = await request.json(); } catch { return json({ error: "Neplatná data." }, 400); }
    if (!input || typeof input.slots !== "object" || Array.isArray(input.slots)) return json({ error: "Chybí výběr fotek." }, 400);
    const slots = {};
    for (const [slot, key] of Object.entries(input.slots)) {
      if (!ALLOWED_SLOTS.has(slot)) return json({ error: "Neznámé místo pro fotografii." }, 400);
      if (!key) continue;
      if (typeof key !== "string" || !/^site-media\/[0-9a-f-]+\.(jpg|png|webp|avif)$/i.test(key)) return json({ error: "Neplatná fotografie." }, 400);
      try { if (!(await env.MEDIA.head(key))) return json({ error: "Některá vybraná fotka už neexistuje." }, 400); }
      catch { return missingStorage(); }
      slots[slot] = key;
    }
    try {
      await env.MEDIA.put(SETTINGS_KEY, JSON.stringify({ slots, updatedAt: new Date().toISOString() }), {
        httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
      });
      return json({ ok: true, slots });
    } catch {
      return missingStorage();
    }
  }

  return json({ error: "Požadavek nebyl rozpoznán." }, 404);
}

async function handlePublicPhotos(env) {
  if (!env.MEDIA) return json({ slots: {} });
  try {
    const settings = await readSettings(env.MEDIA);
    const slots = {};
    for (const [slot, key] of Object.entries(settings.slots)) {
      if (ALLOWED_SLOTS.has(slot) && typeof key === "string" && key.startsWith(MEDIA_PREFIX)) {
        slots[slot] = `/media/${key.split("/").map(encodeURIComponent).join("/")}`;
      }
    }
    const result = { slots };
    try { result.heroCaption = await readHeroCaption(env.MEDIA); } catch { /* Keep the default caption if storage is unavailable. */ }
    try {
      const categories = await readCategoryGalleries(env.MEDIA);
      result.categoryGalleries = Object.fromEntries(Object.entries(categories).map(([category, gallery]) => [category, {
        hidden: gallery.hidden,
        order: gallery.order,
        cover: gallery.cover,
        added: gallery.added.map(photo => ({ ...photo, url: `/media/${photo.key.split("/").map(encodeURIComponent).join("/")}` })),
      }]));
      for (const [category, gallery] of Object.entries(categories)) {
        if (!gallery.cover) continue;
        const photo = gallery.added.find(item => item.id === gallery.cover);
        const key = photo?.key || settings.slots[gallery.cover];
        const url = key ? `/media/${key.split("/").map(encodeURIComponent).join("/")}` : GALLERY_DEFAULT_PHOTOS[gallery.cover];
        if (url) { slots[`${category}-hero`] = url; slots[`home-${category}`] = url; }
      }
    } catch { /* Keep the original galleries if their settings cannot be read. */ }
    return json(result, 200, { "access-control-allow-origin": "*" });
  } catch {
    return json({ slots: {} });
  }
}

async function handleMedia(request, env, url) {
  if (!env.MEDIA || request.method !== "GET") return new Response("Not found", { status: 404 });
  let key;
  try { key = decodeURIComponent(url.pathname.slice("/media/".length)); } catch { return new Response("Not found", { status: 404 }); }
  if (!key.startsWith(MEDIA_PREFIX) || key.includes("..")) return new Response("Not found", { status: 404 });
  try {
    const object = await env.MEDIA.get(key);
    if (!object) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("cache-control", "public, max-age=31536000, immutable");
    headers.set("x-content-type-options", "nosniff");
    headers.set("cross-origin-resource-policy", "same-origin");
    return new Response(object.body, { status: 200, headers });
  } catch {
    return new Response("Image storage is unavailable", { status: 503 });
  }
}

const CONTACT_DESTINATION = 'diskamilan@gmail.com';
const CONTACT_LIMIT_BYTES = 32768;
const contactAttempts = new Map();

function contactOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return { allowed: true, headers: {} };
  const allowed = ['https://mdvisuals.cz', 'https://www.mdvisuals.cz', 'https://mdvisuals.diskamilan.workers.dev', 'null'].includes(origin);
  return { allowed, headers: allowed ? { 'access-control-allow-origin': origin, 'vary': 'Origin' } : {} };
}

async function handleContact(request, env) {
  const cors = contactOrigin(request);
  const reply = (data, status = 200, extra = {}) => json(data, status, { ...cors.headers, ...extra });
  if (!cors.allowed) return reply({ error: 'Formulář odešlete prosím přímo z webu MD Visuals.' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors.headers, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' } });
  if (request.method !== 'POST') return reply({ error: 'Použijte kontaktní formulář.' }, 405, { allow: 'POST, OPTIONS' });
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return reply({ error: 'Neplatný formát zprávy.' }, 415);
  if (Number(request.headers.get('content-length')) > CONTACT_LIMIT_BYTES) return reply({ error: 'Zpráva je příliš dlouhá.' }, 413);
  let input;
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: 'Vyplňte prosím formulář.' }, 400);
    const chunks = []; let length = 0;
    while (true) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength; if (length > CONTACT_LIMIT_BYTES) { await reader.cancel(); return reply({ error: 'Zpráva je příliš dlouhá.' }, 413); } chunks.push(value); }
    const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    input = JSON.parse(new TextDecoder().decode(bytes));
  } catch { return reply({ error: 'Zprávu se nepodařilo načíst.' }, 400); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reply({ error: 'Vyplňte prosím formulář.' }, 400);
  if (typeof input.website === 'string' && input.website.trim()) return reply({ ok: true });
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim() : '';
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (name.length < 2 || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) return reply({ error: 'Zadejte prosím své jméno (2 až 100 znaků).' }, 400);
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || /[\u0000-\u001f\u007f]/.test(email)) return reply({ error: 'Zadejte prosím platnou e-mailovou adresu.' }, 400);
  if (message.length < 10 || message.length > 5000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message)) return reply({ error: 'Zpráva musí mít 10 až 5 000 znaků.' }, 400);
  const now = Date.now();
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const bucket = contactAttempts.get(ip);
  if (bucket && bucket.until > now && bucket.count >= 3) return reply({ error: 'Odeslali jste několik zpráv za sebou. Zkuste to prosím znovu za minutu.' }, 429, { 'retry-after': '60' });
  for (const [key, value] of contactAttempts) if (value.until <= now) contactAttempts.delete(key);
  if (contactAttempts.size > 2000) contactAttempts.delete(contactAttempts.keys().next().value);
  contactAttempts.set(ip, bucket && bucket.until > now ? { count: bucket.count + 1, until: bucket.until } : { count: 1, until: now + 60000 });
  if (!env.CONTACT_EMAIL?.send) return reply({ error: 'Odesílání zpráv je dočasně nedostupné. Zkuste to prosím později.' }, 503);
  try {
    await env.CONTACT_EMAIL.send({
      from: { email: 'kontakt@mdvisuals.cz', name: 'MD Visuals' },
      to: CONTACT_DESTINATION,
      replyTo: email,
      subject: 'Nový dotaz z webu MD Visuals',
      text: `Nový dotaz z kontaktního formuláře MD Visuals\n\nJméno: ${name}\nE-mail: ${email}\n\n${message}\n\nOdpovědět můžete přímo na tento e-mail.`,
    });
    return reply({ ok: true });
  } catch (error) {
    console.error('Contact email delivery failed', String(error?.code || 'EMAIL_SEND_FAILED'));
    return reply({ error: 'Zprávu se nepodařilo odeslat. Vyplněný text zůstal zachovaný, zkuste to prosím později.' }, 502);
  }
}

function updatedPublicPreview(pathname) {
  const match = pathname.match(/^\/assets\/(show-dec[45](?:-small)?|boc-praha(?:-small)?)\/([\w.-]+)\.(?:webp|jpg)$/i);
  if (!match) return null;
  const folder = match[1].toLowerCase().replace(/^boc-praha/,'show-dec4');
  return '/assets/gallery-proof-v2/'+folder+'/'+match[2]+'.webp';
}

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const updatedPreview = updatedPublicPreview(url.pathname);
    if (updatedPreview && (request.method === 'GET' || request.method === 'HEAD')) {
      const updatedUrl = new URL(updatedPreview,url);
      const response = await env.ASSETS.fetch(new Request(updatedUrl,{method:request.method}));
      if (!response.ok) return new Response('Náhled nebyl nalezen.',{status:404});
      return new Response(response.body,{headers:{'content-type':'image/webp','cache-control':'no-store','x-content-type-options':'nosniff'}});
    }
    if (url.pathname === "/api/gmail-callback") return handleGmailCallback(request, env, url);
    if (url.pathname.startsWith("/api/client-")) return handleClientApi(request, env, url);
    if (url.pathname === "/api/dog-withdrawal") return handleDogWithdrawal(request, env);
    if (url.pathname === "/api/boc-praha") return handleTrialGallery(request, env, url);
    if (["/api/dog-catalog","/api/dog-preview","/api/dog-order"].includes(url.pathname)) return handleDogOrders(request,env,url,context);
    if (url.pathname === "/api/contact") return handleContact(request, env);
    if (url.pathname === "/api/partners" && request.method === "GET") return handlePublicPartners(env);
    if (url.pathname === "/api/site-photos" && request.method === "GET") return handlePublicPhotos(env);
    if (url.pathname.startsWith("/media/")) return handleMedia(request, env, url);
    if (url.pathname === "/admin.html" || url.pathname === "/admin") {
      if (!(await verifyAdmin(request, env))) return new Response("Administrace vyžaduje platné přihlášení přes Cloudflare Access.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
      if ((url.searchParams.get("api") || "").startsWith("mail-")) return handleGmailAdmin(request, env, url);
      if (/^(jobs|job-)/.test(url.searchParams.get("api") || "")) return handleJobsAdmin(request, env, url, context);
      if (url.searchParams.get("api") === "dog-upload") return uploadDogPhoto(request,env);
      if (url.searchParams.get("api") === "partners") return handlePartnersAdmin(request, env);
      if (url.searchParams.has("api")) return handleAdminApi(request, env, url);
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
      return env.ASSETS.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(controller, env, context) { context.waitUntil(retryJobEmails(env)); },
};


