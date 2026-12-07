import { json, fail, guard, getShop, uid, token, now, isDay, phoneNorm, freeSlots, nowMin, dayBR, hm, upsertClient } from './_lib.js';
const own = (u, staffId) => u.role === 'owner' ? staffId : u.staff_id;
export async function onRequestGet(context) {
  const g = await guard(context, []); if (g.err) return g.err; const { user } = g, { env } = context;
  const q = new URL(context.request.url).searchParams, from = isDay(q.get('from')) ? q.get('from') : dayBR(), to = isDay(q.get('to')) ? q.get('to') : from;
  const all = user.role !== 'owner' && q.get('all') === '1';   // barbeiro pode VER a agenda geral (sem telefone/valores dos outros), mas só mexe na própria
  const staffFilter = user.role === 'owner' ? (q.get('staff') || '') : (all ? '' : user.staff_id);
  const staff = ((await env.DB.prepare('SELECT id,name FROM staff WHERE shop_id=? AND active=1 ORDER BY sort,name').bind(user.shop_id).all()).results || []).filter(s => user.role === 'owner' || all || s.id === user.staff_id);
  const a = await env.DB.prepare(`SELECT a.*,s.name staff_name FROM appts a JOIN staff s ON s.id=a.staff_id WHERE a.shop_id=? AND a.day>=? AND a.day<=? ${staffFilter ? 'AND a.staff_id=?' : ''} ORDER BY a.day,a.start_min LIMIT 800`).bind(...[user.shop_id, from, to, ...(staffFilter ? [staffFilter] : [])]).all();
  const bl = await env.DB.prepare(`SELECT * FROM blocks WHERE shop_id=? AND day>=? AND day<=? ${staffFilter ? 'AND staff_id=?' : ''} ORDER BY day,from_min`).bind(...[user.shop_id, from, to, ...(staffFilter ? [staffFilter] : [])]).all();
  const team = (await env.DB.prepare('SELECT id,name FROM staff WHERE shop_id=? AND active=1 ORDER BY sort,name').bind(user.shop_id).all()).results || [];
  const svc = (await env.DB.prepare('SELECT id,name,minutes,price,courtesy FROM services WHERE shop_id=? AND active=1 ORDER BY sort,name').bind(user.shop_id).all()).results || [];
  return json({ ok: true, appts: (a.results || []).map(r => { const mine = user.role === 'owner' || r.staff_id === user.staff_id; return { id: r.id, staff_id: r.staff_id, staff: r.staff_name, service_id: r.service_id, service: r.service_name, name: r.client_name, phone: mine ? r.phone : '', day: r.day, start: r.start_min, dur: r.dur, price: mine ? r.price : 0, status: r.status, confirmed: !!r.confirmed_at, pay: r.pay || '', source: r.source, note: mine ? (r.note || '') : '', promo: r.promo_name || '', mine }; }), blocks: (bl.results || []).map(x => ({ ...x, mine: user.role === 'owner' || x.staff_id === user.staff_id })), staff, team, services: svc, today: dayBR(), nowMin: nowMin() });
}
export async function onRequestPost(context) {
  const g = await guard(context, [], true); if (g.err) return g.err; const { user } = g, { env } = context;
  const b = await context.request.json().catch(() => ({}));
  const mine = async (id) => { const r = await env.DB.prepare('SELECT * FROM appts WHERE id=? AND shop_id=?').bind(String(id || ''), user.shop_id).first(); if (!r || (user.role !== 'owner' && r.staff_id !== user.staff_id)) return null; return r; };
  if (b.action === 'create') {   // agendamento manual ou atendimento sem agenda (walkin)
    const staffId = own(user, b.staff_id); const st = await env.DB.prepare('SELECT id FROM staff WHERE id=? AND shop_id=?').bind(String(staffId || ''), user.shop_id).first(); if (!st) return fail(422, 'STAFF', 'Escolha o profissional.');
    const svc = await env.DB.prepare('SELECT * FROM services WHERE id=? AND shop_id=?').bind(String(b.service_id || ''), user.shop_id).first(); if (!svc) return fail(422, 'SVC', 'Escolha o serviço.');
    const walk = !!b.walkin, day = walk ? dayBR() : b.day; if (!isDay(day)) return fail(422, 'DAY', 'Data inválida.');
    const name = String(b.name || '').trim().slice(0, 80) || (walk ? 'Cliente sem agendamento' : ''); if (!name) return fail(422, 'NAME', 'Informe o nome.');
    const ph = phoneNorm(b.phone); if (!walk && !ph) return fail(422, 'PHONE', 'Informe o telefone com DDD.');
    let min = walk ? Math.max(0, Math.floor(nowMin() / 5) * 5) : Math.floor(Number(b.min)); if (!(min >= 0 && min < 1440)) return fail(422, 'TIME', 'Horário inválido.');
    const dur = Math.max(5, Math.min(480, Math.floor(Number(b.dur)) || svc.minutes)), price = svc.courtesy ? 0 : b.price !== undefined && b.price !== '' ? Math.round(Number(b.price) * 100) / 100 : svc.price; if (!(price >= 0)) return fail(422, 'PRICE', 'Valor inválido.');
    if (!walk) { const busy = await env.DB.prepare("SELECT id FROM appts WHERE staff_id=? AND day=? AND status IN ('agendado','concluido') AND start_min<? AND start_min+dur>?").bind(st.id, day, min + dur, min).first(); const blk = await env.DB.prepare('SELECT id FROM blocks WHERE staff_id=? AND day=? AND from_min<? AND to_min>?').bind(st.id, day, min + dur, min).first(); if ((busy || blk) && !b.force) return fail(409, 'TAKEN', 'Já existe um horário ou bloqueio nesse intervalo.'); }
    const id = uid('ap'); await env.DB.prepare('INSERT INTO appts(id,shop_id,staff_id,service_id,service_name,client_name,phone,day,start_min,dur,price,status,source,consent_remind,consent_promo,token,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, user.shop_id, st.id, svc.id, svc.name, name, ph || '', day, min, dur, price, walk ? 'concluido' : 'agendado', walk ? 'balcao' : 'manual', ph && b.consent !== false ? 1 : 0, b.promo ? 1 : 0, token(), String(b.note || '').slice(0, 300), now()).run();
    if (walk && svc.courtesy) await env.DB.prepare("UPDATE appts SET pay='Cortesia' WHERE id=?").bind(id).run();
    if (ph) await upsertClient(env, user.shop_id, name, ph);
    return json({ ok: true, id });
  }
  if (b.action === 'status') {
    const a = await mine(b.id); if (!a) return fail(404, 'NF', 'Agendamento não encontrado.');
    if (!['agendado', 'concluido', 'faltou', 'cancelado'].includes(b.status)) return fail(422, 'STATUS', 'Situação inválida.');
    let price = a.price; if (b.price !== undefined && b.price !== '') { price = Math.round(Number(b.price) * 100) / 100; if (!(price >= 0)) return fail(422, 'PRICE', 'Valor inválido.'); }
    const pay = ['Pix', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Outro'].includes(b.pay) ? b.pay : (a.pay || null);
    let svcName = a.service_name, svcId = a.service_id, courtesy = a.pay === 'Cortesia';
    if (b.service_id && b.service_id !== a.service_id) { const sv = await env.DB.prepare('SELECT * FROM services WHERE id=? AND shop_id=?').bind(String(b.service_id), user.shop_id).first(); if (!sv) return fail(422, 'SVC', 'Serviço inválido.'); svcName = sv.name; svcId = sv.id; courtesy = !!sv.courtesy; }
    else if (b.service_id) { courtesy = !!(await env.DB.prepare('SELECT courtesy FROM services WHERE id=?').bind(a.service_id).first())?.courtesy; }
    if (b.status === 'concluido' && courtesy) { price = 0; }   // cortesia: não gera caixa
    const note = b.note === undefined ? (a.note || '') : String(b.note).trim().slice(0, 500);
    await env.DB.prepare('UPDATE appts SET status=?,price=?,pay=?,note=?,service_id=?,service_name=? WHERE id=?').bind(b.status, price, b.status === 'concluido' ? (courtesy ? 'Cortesia' : pay) : (a.pay === 'Cortesia' ? null : a.pay), note, svcId, svcName, a.id).run(); return json({ ok: true });
  }
  if (b.action === 'confirm') {   // barbeiro confirma o horário (marca como confirmado)
    const a = await mine(b.id); if (!a) return fail(404, 'NF', 'Agendamento não encontrado.'); if (a.status !== 'agendado') return fail(409, 'STATE', 'Só dá para confirmar horários agendados.');
    await env.DB.prepare('UPDATE appts SET confirmed_at=? WHERE id=?').bind(b.undo ? null : now(), a.id).run(); return json({ ok: true });
  }
  if (b.action === 'move') {   // remarcar (data/horário) e/ou redirecionar para outro barbeiro
    const a = await mine(b.id); if (!a) return fail(404, 'NF', 'Agendamento não encontrado.'); if (a.status !== 'agendado') return fail(409, 'STATE', 'Só dá para remarcar horários agendados.');
    const st = await env.DB.prepare('SELECT id,name FROM staff WHERE id=? AND shop_id=? AND active=1').bind(String(b.staff_id || a.staff_id), user.shop_id).first(); if (!st) return fail(422, 'STAFF', 'Escolha o barbeiro.');
    const day = b.day || a.day; if (!isDay(day)) return fail(422, 'DAY', 'Data inválida.'); const min = b.min === undefined || b.min === '' ? a.start_min : Math.floor(Number(b.min)); if (!(min >= 0 && min < 1440)) return fail(422, 'TIME', 'Horário inválido.');
    if (st.id === a.staff_id && day === a.day && min === a.start_min) return fail(422, 'SAME', 'Nada mudou.');
    const busy = await env.DB.prepare("SELECT id FROM appts WHERE staff_id=? AND day=? AND id<>? AND status IN ('agendado','concluido') AND start_min<? AND start_min+dur>?").bind(st.id, day, a.id, min + a.dur, min).first(); const blk = await env.DB.prepare('SELECT id FROM blocks WHERE staff_id=? AND day=? AND from_min<? AND to_min>?').bind(st.id, day, min + a.dur, min).first();
    if ((busy || blk) && !b.force) return fail(409, 'TAKEN', 'Já existe um horário ou bloqueio nesse intervalo.');
    const changedTime = day !== a.day || min !== a.start_min;
    await env.DB.prepare('UPDATE appts SET staff_id=?,day=?,start_min=?,confirmed_at=?,r24=?,r2=? WHERE id=?').bind(st.id, day, min, changedTime || st.id !== a.staff_id ? null : a.confirmed_at, changedTime ? null : a.r24, changedTime ? null : a.r2, a.id).run();
    return json({ ok: true, staff: st.name });
  }
  if (b.action === 'block') {
    const staffId = own(user, b.staff_id); const st = await env.DB.prepare('SELECT id FROM staff WHERE id=? AND shop_id=?').bind(String(staffId || ''), user.shop_id).first(); if (!st) return fail(422, 'STAFF', 'Escolha o profissional.');
    if (!isDay(b.day)) return fail(422, 'DAY', 'Data inválida.'); const f = Math.floor(Number(b.from)), t = Math.floor(Number(b.to)); if (!(f >= 0 && t > f && t <= 1440)) return fail(422, 'TIME', 'Intervalo inválido.');
    await env.DB.prepare('INSERT INTO blocks(id,shop_id,staff_id,day,from_min,to_min,note) VALUES(?,?,?,?,?,?,?)').bind(uid('bl'), user.shop_id, st.id, b.day, f, t, String(b.note || '').slice(0, 120)).run(); return json({ ok: true });
  }
  if (b.action === 'unblock') {
    const r = await env.DB.prepare('SELECT * FROM blocks WHERE id=? AND shop_id=?').bind(String(b.id || ''), user.shop_id).first(); if (!r || (user.role !== 'owner' && r.staff_id !== user.staff_id)) return fail(404, 'NF', 'Bloqueio não encontrado.');
    await env.DB.prepare('DELETE FROM blocks WHERE id=?').bind(r.id).run(); return json({ ok: true });
  }
  if (b.action === 'slots') {   // horários livres para agendamento manual
    const svc = b.dur ? { minutes: Math.max(5, Math.min(480, Math.floor(Number(b.dur)) || 30)) } : await env.DB.prepare('SELECT minutes FROM services WHERE id=? AND shop_id=?').bind(String(b.service_id || ''), user.shop_id).first(); if (!svc || !isDay(b.day)) return fail(422, 'ARGS', 'Dados inválidos.');
    const shop = await getShop(env, user.shop_id, true); return json({ ok: true, slots: (await freeSlots(env, shop, own(user, b.staff_id), b.day, svc.minutes)).map(m => ({ min: m, label: hm(m) })) });
  }
  return fail(400, 'ACTION', 'Ação desconhecida.');
}
