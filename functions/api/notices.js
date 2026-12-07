import { json, fail, guard, uid, now, isDay, dayBR } from './_lib.js';
// Avisos: qualquer barbeiro publica; aparecem sempre com "!" no painel e (se marcado) no site dos clientes.
export async function onRequestGet(context) {
  const g = await guard(context, []); if (g.err) return g.err; const { user } = g;
  const rows = (await context.env.DB.prepare('SELECT n.*,s.name staff_name FROM notices n LEFT JOIN staff s ON s.id=n.staff_id WHERE n.shop_id=? ORDER BY n.created_at DESC LIMIT 200').bind(user.shop_id).all()).results || [];
  const today = dayBR();
  return json({ ok: true, today, items: rows.map(r => ({ id: r.id, text: r.text, audience: r.audience, valid_until: r.valid_until, active: !!r.active, expired: !!r.valid_until && r.valid_until < today, by: r.staff_name || '', created: (r.created_at || '').slice(0, 10), mine: user.role === 'owner' || r.staff_id === user.staff_id })) });
}
export async function onRequestPost(context) {
  const g = await guard(context, [], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({}));
  const can = async (id) => { const r = await env.DB.prepare('SELECT * FROM notices WHERE id=? AND shop_id=?').bind(String(b.id || id || ''), user.shop_id).first(); return r && (user.role === 'owner' || r.staff_id === user.staff_id) ? r : null; };
  if (b.action === 'save') {
    const text = String(b.text || '').trim().slice(0, 300); if (text.length < 3) return fail(422, 'TEXT', 'Escreva o aviso.');
    const aud = b.audience === 'equipe' ? 'equipe' : 'clientes', vu = b.valid_until ? String(b.valid_until) : ''; if (vu && (!isDay(vu) || vu < dayBR())) return fail(422, 'DATE', 'A validade não pode estar no passado.');
    if (b.id) { if (!await can()) return fail(404, 'NF', 'Aviso não encontrado.'); await env.DB.prepare('UPDATE notices SET text=?,audience=?,valid_until=?,active=? WHERE id=?').bind(text, aud, vu, b.active === false ? 0 : 1, String(b.id)).run(); }
    else await env.DB.prepare('INSERT INTO notices(id,shop_id,text,audience,valid_until,active,staff_id,created_at) VALUES(?,?,?,?,?,1,?,?)').bind(uid('nt'), user.shop_id, text, aud, vu, user.staff_id || null, now()).run();
    return json({ ok: true });
  }
  if (b.action === 'delete') { const r = await can(); if (!r) return fail(404, 'NF', 'Aviso não encontrado.'); await env.DB.prepare('DELETE FROM notices WHERE id=?').bind(r.id).run(); return json({ ok: true }); }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
