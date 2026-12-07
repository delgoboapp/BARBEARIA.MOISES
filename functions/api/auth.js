import { token, json, fail, secretOk, ensureSchema, hashPassword, passwordProblem, makeSession, clearCookie, getUser, safeEq, tooMany, noteAttempt, clientIp, uid, now, cleanLogin, loginOk, DEFAULT_CFG } from './_lib.js';
const body = async (req) => { try { return await req.json(); } catch { return {}; } };
const view = (u) => ({ id: u.id, name: u.name, login: u.login, role: u.role, staff_id: u.staff_id, feed: u.feed_token || '' });
export async function onRequestGet(context) {
  const { env } = context;
  if (!secretOk(env)) return fail(500, 'SECRET_MISSING', 'Falta o segredo SESSION_SECRET (mínimo 32 caracteres) no Cloudflare.');
  if (!env.DB) return fail(500, 'DB_MISSING', 'Banco D1 não ligado (binding DB).');
  await ensureSchema(env);
  const n = (await env.DB.prepare('SELECT COUNT(*) n FROM users').first())?.n || 0, user = await getUser(context);
  return json({ ok: true, needsSetup: n === 0, setupEnabled: typeof env.SETUP_TOKEN === 'string' && env.SETUP_TOKEN.length >= 12, user: user ? view(user) : null });
}
export async function onRequestPost(context) {
  const { env, request } = context;
  if (!secretOk(env)) return fail(500, 'SECRET_MISSING', 'Falta o segredo SESSION_SECRET.');
  if (!env.DB) return fail(500, 'DB_MISSING', 'Banco D1 não ligado.');
  if (request.headers.get('x-bm') !== '1') return fail(403, 'CSRF', 'Requisição inválida.');
  await ensureSchema(env);
  const b = await body(request), ip = clientIp(request);
  if (b.action === 'logout') return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  if (b.action === 'login') {
    const login = cleanLogin(b.login);
    if (await tooMany(env, 'ip:' + ip, 15, 3600e3) || await tooMany(env, 'lg:' + login, 8, 900e3)) return fail(429, 'RATE', 'Muitas tentativas. Aguarde alguns minutos.');
    const u = await env.DB.prepare('SELECT * FROM users WHERE login=?').bind(login).first();
    const h = await hashPassword(String(b.password || ''), u?.salt || 'AAAAAAAAAAAAAAAAAAAAAA');
    if (!u || !u.active || !u.hash || !safeEq(h.hash, u.hash)) { await noteAttempt(env, 'ip:' + ip); await noteAttempt(env, 'lg:' + login); return fail(401, 'BAD_LOGIN', 'Usuário ou senha incorretos.'); }
    return json({ ok: true, user: view(u) }, 200, { 'set-cookie': await makeSession(env, u) });
  }
  if (b.action === 'setup') {   // primeiro acesso: cria a barbearia, o dono, os dois profissionais e serviços iniciais
    if (await tooMany(env, 'setup:' + ip, 5, 3600e3)) return fail(429, 'RATE', 'Muitas tentativas.');
    if (((await env.DB.prepare('SELECT COUNT(*) n FROM users').first())?.n || 0) > 0) return fail(409, 'ALREADY', 'O painel já foi configurado.');
    if (typeof env.SETUP_TOKEN !== 'string' || env.SETUP_TOKEN.length < 12) return fail(500, 'SETUP_TOKEN_MISSING', 'Cadastre o segredo SETUP_TOKEN (mínimo 12 caracteres) no Cloudflare.');
    if (!safeEq(String(b.setupToken || ''), env.SETUP_TOKEN)) { await noteAttempt(env, 'setup:' + ip); return fail(403, 'SETUP_BAD', 'Código de instalação incorreto.'); }
    const login = cleanLogin(b.login); if (!loginOk(login)) return fail(422, 'LOGIN', 'Usuário inválido: use de 3 a 60 caracteres (letras, números, ponto, hífen ou underline), sem espaços.');
    const pp = passwordProblem(b.password); if (pp) return fail(422, 'PASS', pp);
    const { salt, hash } = await hashPassword(b.password), shopId = uid('sh'), s1 = uid('st'), s2 = uid('st'), uidv = uid('u'), name = String(b.name || '').trim().slice(0, 80) || 'Moisés';
    const q = (s, ...a) => env.DB.prepare(s).bind(...a);
    await env.DB.batch([
      q('INSERT INTO shops(id,slug,name,data) VALUES(?,?,?,?)', shopId, 'moises', 'Barbearia Moisés', JSON.stringify(DEFAULT_CFG)),
      q('INSERT INTO staff(id,shop_id,name,repasse,active,sort) VALUES(?,?,?,0,1,1)', s1, shopId, 'Moisés'),
      q('INSERT INTO staff(id,shop_id,name,repasse,active,sort) VALUES(?,?,?,0,1,2)', s2, shopId, 'John Jefferson'),
      q("UPDATE staff SET phone='42998118637' WHERE id=?", s2),
      q('INSERT INTO services(id,shop_id,name,minutes,price,active,sort,courtesy) VALUES(?,?,?,30,35,1,1,0)', uid('sv'), shopId, 'Corte Infantil'),
      q('INSERT INTO services(id,shop_id,name,minutes,price,active,sort,courtesy) VALUES(?,?,?,30,35,1,2,0)', uid('sv'), shopId, 'Barba'),
      q('INSERT INTO services(id,shop_id,name,minutes,price,active,sort,courtesy) VALUES(?,?,?,30,45,1,3,0)', uid('sv'), shopId, 'Corte'),
      q('INSERT INTO services(id,shop_id,name,minutes,price,active,sort,courtesy) VALUES(?,?,?,20,30,1,4,0)', uid('sv'), shopId, 'Corte de máquina'),
      q('INSERT INTO services(id,shop_id,name,minutes,price,active,sort,courtesy) VALUES(?,?,?,30,0,1,5,1)', uid('sv'), shopId, 'Corte Cortesia'),
      q('INSERT INTO users(id,shop_id,name,login,role,staff_id,active,salt,hash,sv,created_at,feed_token) VALUES(?,?,?,?,?,?,1,?,?,0,?,?)', uidv, shopId, name, login, 'owner', s1, salt, hash, now(), token()),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': await makeSession(env, { id: uidv, sv: 0 }) });
  }
  if (b.action === 'feedreset') {   // novo link secreto do calendário (o antigo para de funcionar)
    const user = await getUser(context); if (!user) return fail(401, 'AUTH', 'Sessão expirada.'); const t = token();
    await env.DB.prepare('UPDATE users SET feed_token=? WHERE id=?').bind(t, user.id).run(); return json({ ok: true, feed: t });
  }
  if (b.action === 'password') {
    const user = await getUser(context); if (!user) return fail(401, 'AUTH', 'Sessão expirada.');
    const row = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
    if (!safeEq((await hashPassword(String(b.current || ''), row.salt)).hash, row.hash)) return fail(403, 'BAD_CURRENT', 'Senha atual incorreta.');
    const pp = passwordProblem(b.password); if (pp) return fail(422, 'PASS', pp);
    const { salt, hash } = await hashPassword(b.password);
    await env.DB.prepare('UPDATE users SET salt=?,hash=?,sv=sv+1 WHERE id=?').bind(salt, hash, user.id).run();
    return json({ ok: true }, 200, { 'set-cookie': await makeSession(env, { ...user, sv: (row.sv || 0) + 1 }) });
  }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
