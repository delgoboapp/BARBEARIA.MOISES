import { json, fail, guard, getShop } from './_lib.js';
// "Meus dias e horários de atendimento": cada barbeiro (e o dono) define os próprios dias e horas, dentro do horário da casa.
// Quem não definiu nada segue o horário da barbearia. Só mexe no próprio horário.
export async function onRequestGet(context) {
  const g = await guard(context, []); if (g.err) return g.err; const { user } = g, { env } = context;
  if (!user.staff_id) return fail(404, 'NF', 'Seu acesso não está ligado a um profissional.');
  const shop = await getShop(env, user.shop_id, true), st = await env.DB.prepare('SELECT hours FROM staff WHERE id=?').bind(user.staff_id).first();
  let mine = null; try { mine = st && st.hours ? JSON.parse(st.hours) : null; } catch {}
  return json({ ok: true, shop: shop.cfg.hours, mine });
}
export async function onRequestPost(context) {
  const g = await guard(context, [], true); if (g.err) return g.err; const { user } = g, { env } = context;
  if (!user.staff_id) return fail(404, 'NF', 'Seu acesso não está ligado a um profissional.');
  const b = await context.request.json().catch(() => ({}));
  if (b.reset) { await env.DB.prepare('UPDATE staff SET hours=NULL WHERE id=?').bind(user.staff_id).run(); return json({ ok: true }); }
  const shop = await getShop(env, user.shop_id, true), out = {};
  for (let d = 0; d < 7; d++) {
    const v = (b.hours || {})[d], sh = shop.cfg.hours[d];
    if (!v) { out[d] = null; continue; }
    const f = Math.floor(Number(v[0])), t = Math.floor(Number(v[1]));
    if (!(f >= 0 && t <= 1440 && f < t)) return fail(422, 'HOURS', 'Confira os horários: o fim precisa ser depois do início.');
    if (!sh) return fail(422, 'CLOSED', 'A barbearia fecha nesse dia da semana. Só o Moisés pode mudar isso em Configurações.');
    out[d] = [f, t];
  }
  await env.DB.prepare('UPDATE staff SET hours=? WHERE id=?').bind(JSON.stringify(out), user.staff_id).run();
  return json({ ok: true });
}
