import { json, fail, guard, isDay, dayBR, addDays, hm, brDate, waNum, getShop, toEpoch } from './_lib.js';
import { dueKind, reminderText, waReady } from './_wa.js';
const R2 = (n) => Math.round(n * 100) / 100;
export async function onRequestGet(context) {
  const g = await guard(context, []); if (g.err) return g.err; const { user } = g, { env } = context;
  const q = new URL(context.request.url).searchParams, r = q.get('r'), today = dayBR();
  const staffOnly = user.role === 'owner' ? '' : user.staff_id;
  if (r === 'fat') {
    if (user.role !== 'owner') return fail(403, 'FORBIDDEN', 'O financeiro é restrito ao dono.');
    const from = isDay(q.get('from')) ? q.get('from') : today.slice(0, 8) + '01', to = isDay(q.get('to')) ? q.get('to') : today;
    const staff = ((await env.DB.prepare('SELECT id,name,repasse,mode FROM staff WHERE shop_id=? ORDER BY sort,name').bind(user.shop_id).all()).results || []).filter(s => !staffOnly || s.id === staffOnly);
    const rows = (await env.DB.prepare(`SELECT staff_id,COUNT(*) n,SUM(price) total FROM appts WHERE shop_id=? AND status='concluido' AND COALESCE(pay,'')<>'Cortesia' AND day>=? AND day<=? ${staffOnly ? 'AND staff_id=?' : ''} GROUP BY staff_id`).bind(...[user.shop_id, from, to, ...(staffOnly ? [staffOnly] : [])]).all()).results || [];
    const cortesias = (await env.DB.prepare(`SELECT COUNT(*) n FROM appts WHERE shop_id=? AND status='concluido' AND pay='Cortesia' AND day>=? AND day<=? ${staffOnly ? 'AND staff_id=?' : ''}`).bind(...[user.shop_id, from, to, ...(staffOnly ? [staffOnly] : [])]).first()).n;
    const faltas = (await env.DB.prepare(`SELECT COUNT(*) n FROM appts WHERE shop_id=? AND status='faltou' AND day>=? AND day<=? ${staffOnly ? 'AND staff_id=?' : ''}`).bind(...[user.shop_id, from, to, ...(staffOnly ? [staffOnly] : [])]).first()).n;
    const owner = (await env.DB.prepare("SELECT staff_id FROM users WHERE shop_id=? AND role='owner' LIMIT 1").bind(user.shop_id).first())?.staff_id;
    const months = (Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7))) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7))) + 1;
    const per = staff.map(s => { const x = rows.find(y => y.staff_id === s.id) || { n: 0, total: 0 }, isOwner = s.id === owner, rep = isOwner ? 0 : R2(s.mode === 'mes' ? s.repasse * months : s.repasse * x.n); return { id: s.id, name: s.name, owner: isOwner, n: x.n, total: R2(x.total || 0), repasse: s.repasse, mode: s.mode, repasseTotal: rep, liquido: R2((x.total || 0) - rep) }; });
    const total = R2(per.reduce((n, p) => n + p.total, 0)), comis = R2(per.reduce((n, p) => n + p.repasseTotal, 0));
    const ext = (await env.DB.prepare(`SELECT a.id,a.day,a.start_min,a.client_name,a.service_name,a.price,a.pay,s.name staff FROM appts a JOIN staff s ON s.id=a.staff_id WHERE a.shop_id=? AND a.status='concluido' AND COALESCE(a.pay,'')<>'Cortesia' AND a.day>=? AND a.day<=? ${staffOnly ? 'AND a.staff_id=?' : ''} ORDER BY a.day DESC,a.start_min DESC LIMIT 500`).bind(...[user.shop_id, from, to, ...(staffOnly ? [staffOnly] : [])]).all()).results || [];
    const ag = (await env.DB.prepare(`SELECT COUNT(*) n,SUM(price) total FROM appts WHERE shop_id=? AND status='agendado' AND day>=? AND day<=? ${staffOnly ? 'AND staff_id=?' : ''}`).bind(...[user.shop_id, from > today ? from : today, to, ...(staffOnly ? [staffOnly] : [])]).first()) || {};
    const byPay = {}; for (const x of ext) { const k = x.pay || 'Não informado'; byPay[k] = R2((byPay[k] || 0) + x.price); }
    return json({ ok: true, from, to, extrato: ext.map(x => ({ day: x.day, time: hm(x.start_min), client: x.client_name, service: x.service_name, price: x.price, pay: x.pay || '', staff: x.staff })), byPay, cortesias, agendados: { n: ag.n || 0, total: R2(ag.total || 0) }, per, faltas, geral: { total, repasses: comis, atendimentos: per.reduce((n, p) => n + p.n, 0), casa: R2(per.filter(p => p.owner).reduce((n, p) => n + p.total, 0) + comis) } });
  }
  if (r === 'clients') {
    const rows = (await env.DB.prepare(`SELECT phone,MAX(client_name) name,SUM(CASE WHEN status='concluido' THEN 1 ELSE 0 END) visits,MAX(CASE WHEN status='concluido' THEN day END) last,MIN(CASE WHEN status='agendado' AND day>=? THEN day END) next,MAX(consent_promo) promo,SUM(CASE WHEN status='concluido' THEN price ELSE 0 END) spent FROM appts WHERE shop_id=? AND phone<>'' ${staffOnly ? 'AND staff_id=?' : ''} GROUP BY phone ORDER BY last DESC LIMIT 1000`).bind(...[today, user.shop_id, ...(staffOnly ? [staffOnly] : [])]).all()).results || [];
    const shop = await getShop(env, user.shop_id, true);
    return json({ ok: true, today, clients: rows.map(c => ({ phone: c.phone, name: c.name, visits: c.visits, last: c.last, next: c.next, promo: !!c.promo, spent: staffOnly ? null : R2(c.spent || 0), wa: 'https://wa.me/' + waNum(c.phone) + '?text=' + encodeURIComponent(`Olá, ${String(c.name).split(' ')[0]}! Aqui é da ${shop.name}. Já faz um tempinho desde o seu último corte. Quer garantir seu próximo horário? Agende pelo nosso site.`) })) });
  }
  if (r === 'reminders') {   // lembretes que já estão na hora e ainda não foram enviados (uso manual, quando a API do WhatsApp não está ligada)
    const shop = await getShop(env, user.shop_id, true), staff = new Map(((await env.DB.prepare('SELECT id,name FROM staff WHERE shop_id=?').bind(user.shop_id).all()).results || []).map(s => [s.id, s.name]));
    const rows = (await env.DB.prepare(`SELECT * FROM appts WHERE shop_id=? AND status='agendado' AND consent_remind=1 AND phone<>'' AND day>=? AND day<=? ${staffOnly ? 'AND staff_id=?' : ''} ORDER BY day,start_min`).bind(...[user.shop_id, today, addDays(today, 2), ...(staffOnly ? [staffOnly] : [])]).all()).results || [];
    const out = []; for (const a of rows) { const k = dueKind(a); if (!k) continue; const sn = staff.get(a.staff_id) || ''; out.push({ id: a.id, kind: k, name: a.client_name, day: a.day, start: hm(a.start_min), staff: sn, wa: 'https://wa.me/' + waNum(a.phone) + '?text=' + encodeURIComponent(reminderText(shop, a, sn, k)) }); }
    return json({ ok: true, api: waReady(env), items: out });
  }
  return fail(400, 'REPORT', 'Relatório desconhecido.');
}
export async function onRequestPost(context) {
  const g = await guard(context, [], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({}));
  if (b.action === 'sent') {
    const a = await env.DB.prepare('SELECT * FROM appts WHERE id=? AND shop_id=?').bind(String(b.id || ''), user.shop_id).first(); if (!a || (user.role !== 'owner' && a.staff_id !== user.staff_id)) return fail(404, 'NF', 'Não encontrado.');
    await env.DB.prepare(`UPDATE appts SET ${b.kind === 'h2' ? 'r2' : 'r24'}=? WHERE id=?`).bind(new Date().toISOString(), a.id).run(); return json({ ok: true });
  }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
