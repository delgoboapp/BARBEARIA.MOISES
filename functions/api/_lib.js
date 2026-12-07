// Barbearia Moisés — biblioteca comum (Cloudflare Worker + D1). Multiempresa: tudo é separado por shop_id.
const enc = new TextEncoder();
export const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
export const fail = (status, code, message) => json({ ok: false, code, error: message }, status);
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const secretOk = (env) => typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 32;
const hmac = async (secret, msg) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(msg));
export function safeEq(a, b) { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }
export async function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64u(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return { salt: b64u(salt), hash: b64u(bits) };
}
export function passwordProblem(p) {
  if (typeof p !== 'string' || p.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'A senha precisa ter letras e números.';
  return null;
}
export const cleanLogin = (v) => String(v ?? '').trim().toLowerCase().slice(0, 60);
export const loginOk = (v) => /^[a-z0-9._@-]{3,60}$/.test(v);
const COOKIE = '__Host-bm_sess';
export async function makeSession(env, user, hours = 12) {
  const payload = b64u(enc.encode(JSON.stringify({ u: user.id, e: Date.now() + hours * 3600e3, v: user.sv || 0 })));
  return `${COOKIE}=${payload}.${b64u(await hmac(env.SESSION_SECRET, 's:' + payload))}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${hours * 3600}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
export async function getUser(context) {
  const { request, env } = context;
  if (!secretOk(env) || !env.DB) return null;
  const m = (request.headers.get('cookie') || '').match(new RegExp(COOKIE + '=([^;]+)')); if (!m) return null;
  const [payload, sig] = m[1].split('.'); if (!payload || !sig) return null;
  if (!safeEq(b64u(await hmac(env.SESSION_SECRET, 's:' + payload)), sig)) return null;
  let p; try { p = JSON.parse(new TextDecoder().decode(unb64u(payload))); } catch { return null; }
  if (!p.e || p.e < Date.now()) return null;
  await ensureSchema(env);
  const u = await env.DB.prepare('SELECT id,shop_id,name,login,role,staff_id,active,sv,feed_token FROM users WHERE id=?').bind(p.u).first();
  if (!u || !u.active || (u.sv || 0) !== (p.v || 0)) return null;
  return u;
}
export async function guard(context, roles = [], mutating = false) {
  if (!secretOk(context.env)) return { err: fail(500, 'SECRET_MISSING', 'Falta o segredo SESSION_SECRET (mínimo 32 caracteres) no Cloudflare.') };
  if (!context.env.DB) return { err: fail(500, 'DB_MISSING', 'Banco D1 não ligado (binding DB).') };
  const user = await getUser(context);
  if (!user) return { err: fail(401, 'AUTH', 'Sessão expirada. Entre novamente.') };
  if (roles.length && !roles.includes(user.role)) return { err: fail(403, 'FORBIDDEN', 'Seu perfil não tem permissão para esta ação.') };
  if (mutating && context.request.headers.get('x-bm') !== '1') return { err: fail(403, 'CSRF', 'Requisição inválida.') };
  return { user };
}
export const uid = (p) => p + '_' + Date.now().toString(36) + crypto.randomUUID().slice(0, 6);
export const now = () => new Date().toISOString();
export const token = () => crypto.randomUUID().replace(/-/g, '');
export const clientIp = (r) => r.headers.get('cf-connecting-ip') || 'x';
export async function tooMany(env, k, max, windowMs) { const r = await env.DB.prepare('SELECT COUNT(*) n FROM attempts WHERE k=? AND at>?').bind(k, Date.now() - windowMs).first(); return (r?.n || 0) >= max; }
export async function noteAttempt(env, k) { await env.DB.prepare('INSERT INTO attempts(k,at) VALUES(?,?)').bind(k, Date.now()).run(); await env.DB.prepare('DELETE FROM attempts WHERE at<?').bind(Date.now() - 864e5).run(); }

// ---------- tempo (Brasil, UTC-3, sem horário de verão) ----------
export const localNow = (t = Date.now()) => new Date(t - 3 * 3600e3);
export const dayBR = (t = Date.now()) => localNow(t).toISOString().slice(0, 10);
export const nowMin = (t = Date.now()) => { const d = localNow(t); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v + 'T12:00:00Z'));
export const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export const toEpoch = (day, min) => Date.parse(day + 'T00:00:00Z') + min * 60000 + 3 * 3600e3;
export const WD = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const brDate = (day) => day.split('-').reverse().join('/');
export const phoneNorm = (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('55') && d.length >= 12) d = d.slice(2); return d.length === 10 || d.length === 11 ? d : ''; };
export const waNum = (d) => '55' + d;

// ---------- banco ----------
const schemaDone = new WeakSet();
export async function ensureSchema(env) {
  if (schemaDone.has(env.DB)) return;
  const q = (s) => env.DB.prepare(s);
  await env.DB.batch([
    q(`CREATE TABLE IF NOT EXISTS shops(id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,name TEXT NOT NULL,data TEXT NOT NULL)`),
    q(`CREATE TABLE IF NOT EXISTS staff(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,name TEXT NOT NULL,repasse REAL NOT NULL DEFAULT 0,mode TEXT NOT NULL DEFAULT 'corte',active INTEGER NOT NULL DEFAULT 1,sort INTEGER NOT NULL DEFAULT 0,hours TEXT,phone TEXT)`),
    q(`CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,name TEXT NOT NULL,minutes INTEGER NOT NULL,price REAL NOT NULL,active INTEGER NOT NULL DEFAULT 1,sort INTEGER NOT NULL DEFAULT 0,courtesy INTEGER NOT NULL DEFAULT 0)`),
    q(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,name TEXT NOT NULL,login TEXT NOT NULL UNIQUE,role TEXT NOT NULL,staff_id TEXT,active INTEGER NOT NULL DEFAULT 1,salt TEXT,hash TEXT,sv INTEGER NOT NULL DEFAULT 0,created_at TEXT,feed_token TEXT)`),
    q(`CREATE TABLE IF NOT EXISTS appts(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,staff_id TEXT NOT NULL,service_id TEXT,service_name TEXT NOT NULL,client_name TEXT NOT NULL,phone TEXT NOT NULL,day TEXT NOT NULL,start_min INTEGER NOT NULL,dur INTEGER NOT NULL,price REAL NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'agendado',source TEXT NOT NULL DEFAULT 'site',consent_remind INTEGER NOT NULL DEFAULT 1,consent_promo INTEGER NOT NULL DEFAULT 0,token TEXT,note TEXT,r24 TEXT,r2 TEXT,rc TEXT,confirmed_at TEXT,pay TEXT,promo_id TEXT,promo_name TEXT,created_at TEXT NOT NULL)`),
    q(`CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,num INTEGER NOT NULL,name TEXT NOT NULL,phone TEXT NOT NULL,obs TEXT,created_at TEXT)`),
    q(`CREATE UNIQUE INDEX IF NOT EXISTS ux_clients_phone ON clients(shop_id,phone)`),
    q(`CREATE UNIQUE INDEX IF NOT EXISTS ux_clients_num ON clients(shop_id,num)`),
    q(`CREATE INDEX IF NOT EXISTS ix_appts_phone ON appts(shop_id,phone)`),
    q(`CREATE INDEX IF NOT EXISTS ix_appts_day ON appts(shop_id,day)`),
    q(`CREATE INDEX IF NOT EXISTS ix_appts_token ON appts(token)`),
    q(`CREATE TABLE IF NOT EXISTS blocks(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,staff_id TEXT NOT NULL,day TEXT NOT NULL,from_min INTEGER NOT NULL,to_min INTEGER NOT NULL,note TEXT)`),
    q(`CREATE TABLE IF NOT EXISTS fin(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,kind TEXT NOT NULL,due TEXT NOT NULL,paid TEXT NOT NULL DEFAULT '',amount REAL NOT NULL,data TEXT NOT NULL,created_at TEXT)`),
    q(`CREATE INDEX IF NOT EXISTS ix_fin ON fin(shop_id,due)`),
    q(`CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,text TEXT NOT NULL,audience TEXT NOT NULL DEFAULT 'clientes',valid_until TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,staff_id TEXT,created_at TEXT)`),
    q(`CREATE TABLE IF NOT EXISTS promos(id TEXT PRIMARY KEY,shop_id TEXT NOT NULL,name TEXT NOT NULL,descr TEXT,valid_until TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,staff_id TEXT,code TEXT,created_at TEXT)`),
    q(`CREATE TABLE IF NOT EXISTS attempts(k TEXT NOT NULL,at INTEGER NOT NULL)`),
    q(`CREATE INDEX IF NOT EXISTS ix_attempts ON attempts(k,at)`),
  ]);
  // bancos criados numa versão anterior: acrescenta colunas novas (ignora se já existirem)
  for (const sql of ['ALTER TABLE appts ADD COLUMN promo_id TEXT', 'ALTER TABLE appts ADD COLUMN promo_name TEXT', 'ALTER TABLE promos ADD COLUMN code TEXT', 'ALTER TABLE clients ADD COLUMN obs TEXT', 'ALTER TABLE services ADD COLUMN courtesy INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE staff ADD COLUMN hours TEXT', 'ALTER TABLE staff ADD COLUMN phone TEXT']) { try { await env.DB.prepare(sql).run(); } catch {} }
  schemaDone.add(env.DB);
}
// Cadastro automático do cliente: nome + telefone => número sequencial da barbearia (#0001, #0002…)
export async function upsertClient(env, shopId, name, phone) {
  if (!phone) return null;
  const get = () => env.DB.prepare('SELECT * FROM clients WHERE shop_id=? AND phone=?').bind(shopId, phone).first();
  let c = await get(); if (c) return c;
  for (let i = 0; i < 4 && !c; i++) { try { await env.DB.prepare('INSERT INTO clients(id,shop_id,num,name,phone,created_at) VALUES(?,?,(SELECT COALESCE(MAX(num),0)+1 FROM clients WHERE shop_id=?),?,?,?)').bind(uid('cl'), shopId, shopId, String(name || 'Cliente').slice(0, 80), phone, now()).run(); } catch {} c = await get(); }
  return c;
}
export const clientNo = (n) => '#' + String(n).padStart(4, '0');
export const promoCode = (v) => String(v || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const codeOk = (c) => /^[A-Z0-9]{2,20}$/.test(c);
export const DEFAULT_CFG = {
  tagline: 'Tradição, cuidado e estilo.', address: 'Av. Bonifácio Vilela, 170 – Centro, Ponta Grossa – PR • CEP 84010-330', phone: '(42) 99934-8893', wa: '5542999348893',
  maps: 'https://www.google.com/maps/search/?api=1&query=Av.+Bonif%C3%A1cio+Vilela%2C+170%2C+Ponta+Grossa+PR',
  hours: { 0: null, 1: [540, 1170], 2: [540, 1170], 3: [540, 1170], 4: [540, 1170], 5: [540, 1170], 6: [540, 1170] },
  step: 30, lead: 60, maxDays: 30,
};
export async function getShop(env, slug, byId = false) {
  await ensureSchema(env);
  const r = byId ? await env.DB.prepare('SELECT * FROM shops WHERE id=?').bind(slug).first() : slug ? await env.DB.prepare('SELECT * FROM shops WHERE slug=?').bind(slug).first() : await env.DB.prepare('SELECT * FROM shops ORDER BY rowid LIMIT 1').first();
  if (!r) return null; let d = {}; try { d = JSON.parse(r.data); } catch {}
  return { id: r.id, slug: r.slug, name: r.name, cfg: { ...DEFAULT_CFG, ...d, hours: { ...DEFAULT_CFG.hours, ...(d.hours || {}) } } };
}
export function publicCfg(shop) { const c = shop.cfg; return { name: shop.name, slug: shop.slug, tagline: c.tagline, address: c.address, phone: c.phone, wa: c.wa, maps: c.maps, hours: c.hours, step: c.step, lead: c.lead, maxDays: c.maxDays }; }

// ---------- agenda: horários livres ----------
export async function freeSlots(env, shop, staffId, day, dur, ignoreId = '') {
  const c = shop.cfg; let h = c.hours[weekday(day)]; if (!h) return [];
  const sr = await env.DB.prepare('SELECT hours FROM staff WHERE id=?').bind(staffId).first();   // dias e horários próprios do barbeiro (dentro do horário da casa)
  if (sr && sr.hours) { let mine = null; try { mine = JSON.parse(sr.hours); } catch {} if (mine && Object.prototype.hasOwnProperty.call(mine, weekday(day))) { const m = mine[weekday(day)]; if (!m) return []; h = [Math.max(h[0], m[0]), Math.min(h[1], m[1])]; if (h[1] <= h[0]) return []; } }
  const t0 = Date.now(), today = dayBR(t0);
  if (day < today || day > addDays(today, c.maxDays)) return [];
  const busy = [];
  for (const a of (await env.DB.prepare("SELECT id,start_min s,dur d FROM appts WHERE shop_id=? AND staff_id=? AND day=? AND status IN ('agendado','concluido')").bind(shop.id, staffId, day).all()).results || []) if (a.id !== ignoreId) busy.push([a.s, a.s + a.d]);
  for (const b of (await env.DB.prepare('SELECT from_min f,to_min t FROM blocks WHERE shop_id=? AND staff_id=? AND day=?').bind(shop.id, staffId, day).all()).results || []) busy.push([b.f, b.t]);
  const out = [], min0 = day === today ? nowMin(t0) + c.lead : 0;
  for (let t = h[0]; t + dur <= h[1]; t += c.step) { if (t < min0) continue; if (busy.some(([a, b]) => t < b && t + dur > a)) continue; out.push(t); }
  return out;
}
