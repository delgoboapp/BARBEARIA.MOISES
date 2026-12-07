import { token, json, fail, guard, getShop, uid, now, cleanLogin, loginOk, passwordProblem, hashPassword, ensureSchema } from './_lib.js';
import { waReady } from './_wa.js';
// Configurações da barbearia: só o dono (Moisés).
export async function onRequestGet(context) {
  const g = await guard(context, ['owner']); if (g.err) return g.err; const { user } = g, { env } = context;
  const shop = await getShop(env, user.shop_id, true), a = async (t, o) => (await env.DB.prepare(`SELECT * FROM ${t} WHERE shop_id=? ORDER BY ${o}`).bind(user.shop_id).all()).results || [];
  const users = (await a('users', 'name')).map(u => ({ id: u.id, name: u.name, login: u.login, role: u.role, staff_id: u.staff_id, active: !!u.active }));
  return json({ ok: true, shop: { name: shop.name, ...shop.cfg }, staff: (await a('staff', 'sort,name')).map(s => ({ id: s.id, name: s.name, repasse: s.repasse, mode: s.mode, phone: s.phone || '', active: !!s.active })), services: (await a('services', 'sort,name')).map(s => ({ id: s.id, name: s.name, minutes: s.minutes, price: s.price, courtesy: !!s.courtesy, active: !!s.active })), users, wa: { api: waReady(env) } });
}
const num = (v, lo, hi) => { const n = Number(String(v).replace(',', '.')); return n >= lo && n <= hi ? n : NaN; };
export async function onRequestPost(context) {
  const g = await guard(context, ['owner'], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({})), str = (v, n) => String(v ?? '').trim().slice(0, n), sid = user.shop_id;
  if (b.action === 'shop') {
    const shop = await getShop(env, sid, true), c = b.cfg || {}, hours = {};
    for (let d = 0; d < 7; d++) { const h = (c.hours || {})[d]; if (h && h.length === 2) { const f = Math.floor(h[0]), t = Math.floor(h[1]); if (!(f >= 0 && t > f && t <= 1440)) return fail(422, 'HOURS', 'Horário inválido em ' + d); hours[d] = [f, t]; } else hours[d] = null; }
    const step = num(c.step, 5, 120), lead = num(c.lead, 0, 1440), maxDays = num(c.maxDays, 1, 120); if ([step, lead, maxDays].some(isNaN)) return fail(422, 'NUM', 'Confira intervalo, antecedência e dias de agenda.');
    let wa = str(c.wa, 20).replace(/\D/g, ''); if (wa && !/^55\d{10,11}$/.test(wa)) { if (/^\d{10,11}$/.test(wa)) wa = '55' + wa; else return fail(422, 'WA', 'WhatsApp inválido. Use DDD + número.'); }
    const cfg = { ...shop.cfg, tagline: str(c.tagline, 120), address: str(c.address, 200), phone: str(c.phone, 30), wa, maps: str(c.maps, 400), hours, step, lead, maxDays };
    await env.DB.prepare('UPDATE shops SET name=?,data=? WHERE id=?').bind(str(b.name, 80) || shop.name, JSON.stringify(cfg), sid).run(); return json({ ok: true });
  }
  if (b.action === 'staff') {   // repasse = valor (R$) que o profissional repassa à casa: por corte finalizado ou fixo por mês
    const name = str(b.name, 60); if (!name) return fail(422, 'NAME', 'Informe o nome.'); const repasse = num(b.repasse ?? 0, 0, 99999), mode = b.mode === 'mes' ? 'mes' : 'corte'; if (isNaN(repasse)) return fail(422, 'REPASSE', 'Informe o valor do repasse em R$.');
    if (b.id) { await env.DB.prepare('UPDATE staff SET name=?,repasse=?,mode=?,active=? WHERE id=? AND shop_id=?').bind(name, repasse, mode, b.active === false ? 0 : 1, String(b.id), sid).run(); if (b.phone !== undefined) await env.DB.prepare('UPDATE staff SET phone=? WHERE id=? AND shop_id=?').bind(String(b.phone || '').replace(/\D/g, '').slice(0, 13), String(b.id), sid).run(); }
    else { const n = (await env.DB.prepare('SELECT COUNT(*) n FROM staff WHERE shop_id=?').bind(sid).first()).n; await env.DB.prepare('INSERT INTO staff(id,shop_id,name,repasse,mode,active,sort) VALUES(?,?,?,?,?,1,?)').bind(uid('st'), sid, name, repasse, mode, n + 1).run(); }
    return json({ ok: true });
  }
  if (b.action === 'staff_delete') {   // excluir profissional: só se nunca atendeu; com histórico, apenas desmarcar "atende"
    const st = await env.DB.prepare('SELECT * FROM staff WHERE id=? AND shop_id=?').bind(String(b.id || ''), sid).first(); if (!st) return fail(404, 'NF', 'Profissional não encontrado.');
    if (await env.DB.prepare("SELECT 1 x FROM users WHERE staff_id=? AND role='owner'").bind(st.id).first()) return fail(409, 'OWNER', 'O dono não pode ser excluído.');
    if (await env.DB.prepare('SELECT 1 x FROM appts WHERE staff_id=? LIMIT 1').bind(st.id).first()) return fail(409, 'HISTORY', 'Este barbeiro tem atendimentos no histórico e no financeiro. Para não perder esses dados, desmarque "atende": ele sai da agenda e do site, e o histórico fica guardado.');
    await env.DB.batch([env.DB.prepare('DELETE FROM blocks WHERE staff_id=?').bind(st.id), env.DB.prepare('DELETE FROM users WHERE staff_id=? AND shop_id=?').bind(st.id, sid), env.DB.prepare('DELETE FROM staff WHERE id=?').bind(st.id)]);
    return json({ ok: true });
  }
  if (b.action === 'service_delete') {   // o histórico guarda o nome do serviço, então pode excluir; a Cortesia é padrão do sistema
    const sv = await env.DB.prepare('SELECT * FROM services WHERE id=? AND shop_id=?').bind(String(b.id || ''), sid).first(); if (!sv) return fail(404, 'NF', 'Serviço não encontrado.');
    if (sv.courtesy) return fail(409, 'COURTESY', 'A Cortesia é padrão do sistema. Para parar de usar, desmarque "ativo".');
    await env.DB.prepare('DELETE FROM services WHERE id=?').bind(sv.id).run(); return json({ ok: true });
  }
  if (b.action === 'service') {
    const name = str(b.name, 60), minutes = Math.floor(num(b.minutes, 5, 480)), price = num(b.price, 0, 99999); if (!name || isNaN(minutes) || isNaN(price)) return fail(422, 'ARGS', 'Confira nome, duração e valor.');
    if (b.id) await env.DB.prepare('UPDATE services SET name=?,minutes=?,price=CASE WHEN courtesy=1 THEN 0 ELSE ? END,active=? WHERE id=? AND shop_id=?').bind(name, minutes, price, b.active === false ? 0 : 1, String(b.id), sid).run();
    else { const n = (await env.DB.prepare('SELECT COUNT(*) n FROM services WHERE shop_id=?').bind(sid).first()).n; await env.DB.prepare('INSERT INTO services(id,shop_id,name,minutes,price,active,sort) VALUES(?,?,?,?,?,1,?)').bind(uid('sv'), sid, name, minutes, price, n + 1).run(); }
    return json({ ok: true });
  }
  if (b.action === 'user') {   // criar login para um profissional (barber) ou redefinir senha / usuário
    if (b.id) {
      const u = await env.DB.prepare('SELECT * FROM users WHERE id=? AND shop_id=?').bind(String(b.id), sid).first(); if (!u) return fail(404, 'NF', 'Usuário não encontrado.');
      if (b.password) { const pp = passwordProblem(b.password); if (pp) return fail(422, 'PASS', pp); const h = await hashPassword(b.password); await env.DB.prepare('UPDATE users SET salt=?,hash=?,sv=sv+1 WHERE id=?').bind(h.salt, h.hash, u.id).run(); }
      if (b.login) { const l = cleanLogin(b.login); if (!loginOk(l)) return fail(422, 'LOGIN', 'Usuário inválido.'); try { await env.DB.prepare('UPDATE users SET login=? WHERE id=?').bind(l, u.id).run(); } catch { return fail(409, 'DUP', 'Esse usuário já existe.'); } }
      if (b.active !== undefined && u.id !== user.id) await env.DB.prepare('UPDATE users SET active=?,sv=sv+1 WHERE id=?').bind(b.active ? 1 : 0, u.id).run();
      return json({ ok: true });
    }
    const login = cleanLogin(b.login); if (!loginOk(login)) return fail(422, 'LOGIN', 'Usuário inválido: 3 a 60 caracteres, sem espaços.'); const pp = passwordProblem(b.password); if (pp) return fail(422, 'PASS', pp);
    const st = await env.DB.prepare('SELECT id,name FROM staff WHERE id=? AND shop_id=?').bind(String(b.staff_id || ''), sid).first(); if (!st) return fail(422, 'STAFF', 'Escolha o profissional.');
    const h = await hashPassword(b.password); try { await env.DB.prepare('INSERT INTO users(id,shop_id,name,login,role,staff_id,active,salt,hash,sv,created_at,feed_token) VALUES(?,?,?,?,?,?,1,?,?,0,?,?)').bind(uid('u'), sid, st.name, login, 'barber', st.id, h.salt, h.hash, now(), token()).run(); } catch { return fail(409, 'DUP', 'Esse usuário já existe.'); }
    return json({ ok: true });
  }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
