import { json, fail, guard, uid, now, isDay, dayBR } from './_lib.js';
// Promoções: o barbeiro cadastra nome, descrição e validade; aparecem no site enquanto estiverem válidas.
export async function onRequestGet(context) {
  const g = await guard(context, []); if (g.err) return g.err; const { user } = g;
  const rows = (await context.env.DB.prepare('SELECT p.*,s.name staff_name FROM promos p LEFT JOIN staff s ON s.id=p.staff_id WHERE p.shop_id=? ORDER BY p.valid_until DESC LIMIT 200').bind(user.shop_id).all()).results || [];
  return json({ ok: true, today: dayBR(), items: rows.map(r => ({ id: r.id, name: r.name, descr: r.descr || '', valid_until: r.valid_until, active: !!r.active, by: r.staff_name || '', mine: user.role === 'owner' || r.staff_id === user.staff_id })) });
}
export async function onRequestPost(context) {
  const g = await guard(context, [], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({})), str = (v, n) => String(v ?? '').trim().slice(0, n);
  const can = async (id) => { const r = await env.DB.prepare('SELECT * FROM promos WHERE id=? AND shop_id=?').bind(String(id || ''), user.shop_id).first(); return r && (user.role === 'owner' || r.staff_id === user.staff_id) ? r : null; };
  if (b.action === 'save') {
    const name = str(b.name, 80); if (!name) return fail(422, 'NAME', 'Informe o nome da promoção.'); if (!isDay(b.valid_until)) return fail(422, 'DATE', 'Informe a validade.');
    if (b.valid_until < dayBR()) return fail(422, 'DATE', 'A validade não pode estar no passado.');
    if (b.id) { if (!await can(b.id)) return fail(404, 'NF', 'Promoção não encontrada.'); await env.DB.prepare('UPDATE promos SET name=?,descr=?,valid_until=?,active=? WHERE id=?').bind(name, str(b.descr, 400), b.valid_until, b.active === false ? 0 : 1, String(b.id)).run(); }
    else await env.DB.prepare('INSERT INTO promos(id,shop_id,name,descr,valid_until,active,staff_id,created_at) VALUES(?,?,?,?,?,1,?,?)').bind(uid('pm'), user.shop_id, name, str(b.descr, 400), b.valid_until, user.staff_id || null, now()).run();
    return json({ ok: true });
  }
  if (b.action === 'delete') { const r = await can(b.id); if (!r) return fail(404, 'NF', 'Promoção não encontrada.'); await env.DB.prepare('DELETE FROM promos WHERE id=?').bind(r.id).run(); return json({ ok: true }); }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
