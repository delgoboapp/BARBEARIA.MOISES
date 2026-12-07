import { json, fail, guard, getShop, phoneNorm, waNum, dayBR, addDays, hm, upsertClient, clientNo } from './_lib.js';
// Clientes: cadastro automático (nome + telefone => número). Barbeiro vê os clientes que atendeu/agendou com ele; o dono vê todos.
const COLD_DAYS = 20;
const R2 = (n) => Math.round(n * 100) / 100;
const first = (n) => String(n || '').trim().split(' ')[0];
async function backfill(env, shopId) {   // quem já tinha horário mas ainda não tem cadastro
  const miss = (await env.DB.prepare('SELECT phone,MAX(client_name) name FROM appts WHERE shop_id=? AND phone<>\'\' AND phone NOT IN (SELECT phone FROM clients WHERE shop_id=?) GROUP BY phone ORDER BY MIN(created_at) LIMIT 300').bind(shopId, shopId).all()).results || [];
  for (const m of miss) await upsertClient(env, shopId, m.name, m.phone);
}
function view(c, today, shop, owner) {
  const days = c.last ? Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(c.last + 'T12:00:00Z')) / 864e5) : null;
  const cold = days !== null && days > COLD_DAYS && !c.next;
  const msg = `Olá, ${first(c.name)}! Aqui é da ${shop.name}. Já faz um tempinho desde o seu último corte${days ? ' (' + days + ' dias)' : ''}. Vamos agendar o próximo? É só escolher o dia e o horário no nosso site.`;
  return { id: c.id, num: c.num, no: clientNo(c.num), name: c.name, phone: c.phone, obs: c.obs || '', since: (c.created_at || '').slice(0, 10), visits: c.visits || 0, last: c.last || '', next: c.next || '', days, cold, spent: owner ? R2(c.spent || 0) : null, wa: 'https://wa.me/' + waNum(c.phone) + '?text=' + encodeURIComponent(msg) };
}
export async function onRequestGet(context) {
  const g = await guard(context, []); if (g.err) return g.err; const { user } = g, { env } = context;
  const today = dayBR(), owner = user.role === 'owner', q = new URL(context.request.url).searchParams, shop = await getShop(env, user.shop_id, true);
  await backfill(env, user.shop_id);
  const scope = owner ? '' : ' AND EXISTS(SELECT 1 FROM appts x WHERE x.shop_id=c.shop_id AND x.phone=c.phone AND x.staff_id=?)', sb = owner ? [] : [user.staff_id];
  const sel = `SELECT c.*,(SELECT COUNT(*) FROM appts a WHERE a.shop_id=c.shop_id AND a.phone=c.phone AND a.status='concluido') visits,(SELECT MAX(day) FROM appts a WHERE a.shop_id=c.shop_id AND a.phone=c.phone AND a.status='concluido') last,(SELECT MIN(day) FROM appts a WHERE a.shop_id=c.shop_id AND a.phone=c.phone AND a.status='agendado' AND a.day>=?) next,(SELECT SUM(price) FROM appts a WHERE a.shop_id=c.shop_id AND a.phone=c.phone AND a.status='concluido') spent FROM clients c WHERE c.shop_id=?${scope}`;
  if (q.get('id')) {
    const c = await env.DB.prepare(sel + ' AND c.id=?').bind(...[today, user.shop_id, ...sb, q.get('id')]).first(); if (!c) return fail(404, 'NF', 'Cliente não encontrado.');
    const rows = (await env.DB.prepare("SELECT a.day,a.start_min,a.service_name,a.price,a.pay,a.status,a.promo_name,a.note,s.name staff FROM appts a JOIN staff s ON s.id=a.staff_id WHERE a.shop_id=? AND a.phone=? ORDER BY a.day DESC,a.start_min DESC LIMIT 300").bind(user.shop_id, c.phone).all()).results || [];
    const cuts = rows.filter(r => r.status === 'concluido').map(r => ({ day: r.day, time: hm(r.start_min), service: r.service_name, staff: r.staff, price: owner ? r.price : null, pay: r.pay || '', promo: r.promo_name || '', note: r.note || '' }));
    const upcoming = rows.filter(r => r.status === 'agendado' && r.day >= today).reverse().map(r => ({ day: r.day, time: hm(r.start_min), service: r.service_name, staff: r.staff, promo: r.promo_name || '' }));
    const miss = rows.filter(r => r.status === 'faltou').length;
    return json({ ok: true, today, client: view(c, today, shop, owner), cuts, upcoming, miss });
  }
  const rows = (await env.DB.prepare(sel + ' ORDER BY c.num DESC LIMIT 1500').bind(...[today, user.shop_id, ...sb]).all()).results || [];
  return json({ ok: true, today, coldDays: COLD_DAYS, clients: rows.map(c => view(c, today, shop, owner)) });
}
export async function onRequestPost(context) {
  const g = await guard(context, [], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({}));
  if (b.action !== 'edit') return fail(400, 'ACTION', 'Ação desconhecida.');
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id=? AND shop_id=?').bind(String(b.id || ''), user.shop_id).first(); if (!c) return fail(404, 'NF', 'Cliente não encontrado.');
  if (user.role !== 'owner' && !await env.DB.prepare('SELECT 1 x FROM appts WHERE shop_id=? AND phone=? AND staff_id=? LIMIT 1').bind(user.shop_id, c.phone, user.staff_id).first()) return fail(403, 'FORBIDDEN', 'Esse cliente não é seu.');
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 80), phone = phoneNorm(b.phone);
  if (name.length < 2) return fail(422, 'NAME', 'Informe o nome.'); if (!phone) return fail(422, 'PHONE', 'Informe o telefone com DDD, ex.: (42) 99999-9999.');
  if (phone !== c.phone && await env.DB.prepare('SELECT id FROM clients WHERE shop_id=? AND phone=?').bind(user.shop_id, phone).first()) return fail(409, 'PHONE', 'Já existe outro cliente com esse telefone.');
  const obs = b.obs === undefined ? (c.obs || '') : String(b.obs).trim().slice(0, 1500);
  await env.DB.batch([
    env.DB.prepare('UPDATE clients SET name=?,phone=?,obs=? WHERE id=?').bind(name, phone, obs, c.id),
    env.DB.prepare('UPDATE appts SET client_name=?,phone=? WHERE shop_id=? AND phone=?').bind(name, phone, user.shop_id, c.phone),
  ]);
  return json({ ok: true });
}
