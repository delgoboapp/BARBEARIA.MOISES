import { json, fail, getShop, publicCfg, freeSlots, isDay, hm, phoneNorm, uid, token, now, clientIp, tooMany, noteAttempt, toEpoch, dayBR, addDays, weekday, WD, brDate, upsertClient, promoCode } from './_lib.js';
import { sendConfirm, whenText } from './_wa.js';
const pad = (n) => String(n).padStart(2, '0');
const ics = (a, shop, staffName) => {
  const e = toEpoch(a.day, a.start_min), f = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`; };
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Barbearia Moises//PT', 'BEGIN:VEVENT', 'UID:' + a.id + '@barbearia', 'DTSTAMP:' + f(Date.now()), 'DTSTART:' + f(e), 'DTEND:' + f(e + a.dur * 60000), `SUMMARY:${a.service_name} - ${shop.name}`, `DESCRIPTION:Profissional: ${staffName}`, 'LOCATION:' + shop.cfg.address.replace(/,/g, '\\,'),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Seu horario e amanha', 'TRIGGER:-P1D', 'END:VALARM', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Seu horario e daqui a 2 horas', 'TRIGGER:-PT2H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  return L.join('\r\n');
};
const apptView = (a, staffName) => ({ id: a.id, token: a.token, day: a.day, start: hm(a.start_min), dur: a.dur, service: a.service_name, price: a.price, staff: staffName, status: a.status, client: a.client_name, promo: a.promo_name || '', when: whenText(a) });
export async function onRequestGet(context) {
  const { env, request } = context; if (!env.DB) return fail(500, 'DB_MISSING', 'Banco não ligado.');
  const u = new URL(request.url), q = u.searchParams, shop = await getShop(env, q.get('s'));
  if (!shop) return json({ ok: true, ready: false });
  const act = q.get('a') || (q.get('ics') || q.get('t') ? 'appt' : 'info');
  if (act === 'info') {
    const staff = (await env.DB.prepare('SELECT id,name FROM staff WHERE shop_id=? AND active=1 ORDER BY sort,name').bind(shop.id).all()).results || [];
    const services = (await env.DB.prepare('SELECT id,name,minutes,price FROM services WHERE shop_id=? AND active=1 AND courtesy=0 ORDER BY sort,name').bind(shop.id).all()).results || [];
    const promos = (await env.DB.prepare('SELECT id,name,descr,valid_until FROM promos WHERE shop_id=? AND active=1 AND valid_until>=? ORDER BY valid_until').bind(shop.id, dayBR()).all()).results || [];
    const notices = (await env.DB.prepare("SELECT id,text,valid_until FROM notices WHERE shop_id=? AND audience='clientes' AND active=1 AND (valid_until='' OR valid_until>=?) ORDER BY created_at DESC LIMIT 5").bind(shop.id, dayBR()).all()).results || [];
    return json({ ok: true, ready: true, shop: publicCfg(shop), staff, services, promos, notices, today: dayBR() }, 200, { 'cache-control': 'public, max-age=30' });
  }
  if (act === 'slots') {   // horários livres de um dia: ?staff=<id|any>&service=<id>&day=YYYY-MM-DD
    const day = q.get('day'); if (!isDay(day)) return fail(422, 'DAY', 'Data inválida.');
    const svc = await env.DB.prepare('SELECT minutes FROM services WHERE id=? AND shop_id=? AND active=1 AND courtesy=0').bind(q.get('service') || '', shop.id).first(); if (!svc) return fail(422, 'SVC', 'Escolha o serviço.');
    const staffId = q.get('staff') || 'any';
    const staff = staffId === 'any' ? ((await env.DB.prepare('SELECT id FROM staff WHERE shop_id=? AND active=1').bind(shop.id).all()).results || []).map(x => x.id) : [staffId];
    const set = new Set(); for (const id of staff) for (const m of await freeSlots(env, shop, id, day, svc.minutes)) set.add(m);
    return json({ ok: true, slots: [...set].sort((a, b) => a - b).map(m => ({ min: m, label: hm(m) })) });
  }
  const tk = q.get('t') || q.get('ics'); if (!tk || tk.length < 20) return fail(422, 'TOKEN', 'Link inválido.');
  const a = await env.DB.prepare('SELECT * FROM appts WHERE token=?').bind(tk).first(); if (!a) return fail(404, 'NF', 'Agendamento não encontrado.');
  const st = (await env.DB.prepare('SELECT name FROM staff WHERE id=?').bind(a.staff_id).first())?.name || '';
  if (q.get('ics')) return new Response(ics(a, shop, st), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="meu-horario.ics"', 'cache-control': 'no-store' } });
  return json({ ok: true, appt: apptView(a, st), shop: publicCfg(shop) });
}
export async function onRequestPost(context) {
  const { env, request } = context; if (!env.DB) return fail(500, 'DB_MISSING', 'Banco não ligado.');
  if (request.headers.get('x-bm') !== '1') return fail(403, 'CSRF', 'Requisição inválida.');
  const b = await request.json().catch(() => ({})), shop = await getShop(env, b.s); if (!shop) return fail(404, 'NF', 'Barbearia não configurada.');
  if (b.action === 'cancel') {
    const a = await env.DB.prepare('SELECT * FROM appts WHERE token=?').bind(String(b.token || '')).first(); if (!a) return fail(404, 'NF', 'Agendamento não encontrado.');
    if (a.status !== 'agendado') return fail(409, 'STATE', 'Este agendamento não pode mais ser cancelado.');
    if (toEpoch(a.day, a.start_min) < Date.now()) return fail(409, 'PAST', 'Este horário já passou.');
    await env.DB.prepare("UPDATE appts SET status='cancelado' WHERE id=?").bind(a.id).run(); return json({ ok: true });
  }
  if (b.action !== 'book') return fail(400, 'ACTION', 'Ação desconhecida.');
  const ip = clientIp(request), phone = phoneNorm(b.phone), name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (name.length < 2) return fail(422, 'NAME', 'Informe seu nome.'); if (!phone) return fail(422, 'PHONE', 'Informe o telefone com DDD, ex.: (42) 99999-9999.');
  if (!isDay(b.day)) return fail(422, 'DAY', 'Escolha a data.'); const min = Math.floor(Number(b.min)); if (!(min >= 0 && min < 1440)) return fail(422, 'TIME', 'Escolha o horário.');
  if (!b.consent) return fail(422, 'CONSENT', 'Marque a autorização para receber os lembretes do seu horário.');
  if (await tooMany(env, 'bk:' + ip, 12, 3600e3) || await tooMany(env, 'bp:' + phone, 6, 24 * 3600e3)) return fail(429, 'RATE', 'Muitas tentativas. Tente de novo mais tarde ou ligue para a barbearia.');
  await noteAttempt(env, 'bk:' + ip); await noteAttempt(env, 'bp:' + phone);
  const svc = await env.DB.prepare('SELECT * FROM services WHERE id=? AND shop_id=? AND active=1 AND courtesy=0').bind(String(b.service || ''), shop.id).first(); if (!svc) return fail(422, 'SVC', 'Escolha o serviço.');
  const cands = b.staff && b.staff !== 'any' ? [String(b.staff)] : ((await env.DB.prepare('SELECT id FROM staff WHERE shop_id=? AND active=1 ORDER BY sort').bind(shop.id).all()).results || []).map(x => x.id);
  let pick = null;
  for (const id of cands) { const st = await env.DB.prepare('SELECT id,name FROM staff WHERE id=? AND shop_id=? AND active=1').bind(id, shop.id).first(); if (!st) continue; if ((await freeSlots(env, shop, id, b.day, svc.minutes)).includes(min)) { pick = st; break; } }
  if (!pick) return fail(409, 'TAKEN', 'Esse horário acabou de ser ocupado. Escolha outro.');
  const code = promoCode(b.code); let promo = null;
  if (code) { promo = await env.DB.prepare('SELECT id,name,valid_until FROM promos WHERE shop_id=? AND code=? AND active=1 ORDER BY valid_until DESC').bind(shop.id, code).first(); if (!promo) return fail(422, 'CODE', 'Código de promoção inválido.'); if (promo.valid_until < b.day) return fail(422, 'CODE', 'Esta promoção vale até ' + brDate(promo.valid_until) + '. Escolha uma data dentro da validade.'); }
  const id = uid('ap'), tk = token(), at = now();
  await env.DB.prepare('INSERT INTO appts(id,shop_id,staff_id,service_id,service_name,client_name,phone,day,start_min,dur,price,status,source,consent_remind,consent_promo,token,promo_id,promo_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, shop.id, pick.id, svc.id, svc.name, name, phone, b.day, min, svc.minutes, svc.price, 'agendado', 'site', 1, b.promo ? 1 : 0, tk, promo ? promo.id : null, promo ? promo.name : null, at).run();
  // conflito simultâneo: quem chegou primeiro fica
  const clash = await env.DB.prepare("SELECT id FROM appts WHERE staff_id=? AND day=? AND status IN ('agendado','concluido') AND id<>? AND start_min<? AND start_min+dur>? AND (created_at<? OR (created_at=? AND id<?))").bind(pick.id, b.day, id, min + svc.minutes, min, at, at, id).first();
  if (clash) { await env.DB.prepare('DELETE FROM appts WHERE id=?').bind(id).run(); return fail(409, 'TAKEN', 'Esse horário acabou de ser ocupado. Escolha outro.'); }
  await upsertClient(env, shop.id, name, phone);
  const a = { id, day: b.day, start_min: min, promo_name: promo ? promo.name : '', dur: svc.minutes, service_name: svc.name, price: svc.price, status: 'agendado', token: tk, client_name: name, phone, consent_remind: 1 };
  const w = sendConfirm(env, a, pick.name).then(ok => ok && env.DB.prepare('UPDATE appts SET rc=? WHERE id=?').bind(now(), id).run()).catch(() => {}); if (context.waitUntil) context.waitUntil(w);
  return json({ ok: true, appt: apptView(a, pick.name), shop: publicCfg(shop) });
}
