import { json, fail, guard, uid, now, isDay, dayBR } from './_lib.js';
// Financeiro (só o dono): contas a pagar, receitas a receber e caixa (entradas/saídas manuais, sempre com justificativa em texto).
const KINDS = ['pagar', 'receber', 'entrada', 'saida'];
const row = (r) => { try { return { id: r.id, kind: r.kind, due: r.due, paid: r.paid, amount: r.amount, ...JSON.parse(r.data) }; } catch { return null; } };
export async function onRequestGet(context) {
  const g = await guard(context, ['owner']); if (g.err) return g.err;
  const rows = (await context.env.DB.prepare('SELECT * FROM fin WHERE shop_id=? ORDER BY due DESC LIMIT 3000').bind(g.user.shop_id).all()).results || [];
  return json({ ok: true, items: rows.map(row).filter(Boolean), today: dayBR() });
}
export async function onRequestPost(context) {
  const g = await guard(context, ['owner'], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({})), str = (v, n) => String(v ?? '').trim().slice(0, n);
  if (b.action === 'save') {
    const kind = b.kind; if (!KINDS.includes(kind)) return fail(422, 'KIND', 'Tipo inválido.');
    const amount = Math.round(Number(b.amount) * 100) / 100; if (!(amount > 0) || amount > 9999999) return fail(422, 'AMOUNT', 'Valor inválido.');
    const desc = str(b.desc, 200); if (desc.length < 5) return fail(422, 'DESC', 'Escreva a justificativa (pelo menos 5 letras): todo lançamento precisa dizer o motivo.');
    let due = b.due, paid = isDay(b.paid) ? b.paid : '';
    if (!isDay(due)) return fail(422, 'DUE', kind === 'entrada' || kind === 'saida' ? 'Informe a data.' : 'Informe o vencimento.');
    if (kind === 'entrada' || kind === 'saida') paid = due;   // caixa: já aconteceu
    const data = JSON.stringify({ desc, party: str(b.party, 80), by: user.name });
    if (b.id) { const r = await env.DB.prepare('UPDATE fin SET kind=?,due=?,paid=?,amount=?,data=? WHERE id=? AND shop_id=?').bind(kind, due, paid, amount, data, String(b.id), user.shop_id).run(); if (!r.meta || r.meta.changes === 0) return fail(404, 'NF', 'Lançamento não encontrado.'); return json({ ok: true }); }
    await env.DB.prepare('INSERT INTO fin(id,shop_id,kind,due,paid,amount,data,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(uid('fn'), user.shop_id, kind, due, paid, amount, data, now()).run(); return json({ ok: true });
  }
  if (b.action === 'pay') { await env.DB.prepare('UPDATE fin SET paid=? WHERE id=? AND shop_id=? AND kind IN (\'pagar\',\'receber\')').bind(isDay(b.date) ? b.date : dayBR(), String(b.id || ''), user.shop_id).run(); return json({ ok: true }); }
  if (b.action === 'unpay') { await env.DB.prepare("UPDATE fin SET paid='' WHERE id=? AND shop_id=? AND kind IN ('pagar','receber')").bind(String(b.id || ''), user.shop_id).run(); return json({ ok: true }); }
  if (b.action === 'delete') { await env.DB.prepare('DELETE FROM fin WHERE id=? AND shop_id=?').bind(String(b.id || ''), user.shop_id).run(); return json({ ok: true }); }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
