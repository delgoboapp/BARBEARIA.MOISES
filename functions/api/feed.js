import { fail, ensureSchema, toEpoch, dayBR, addDays, getShop } from './_lib.js';
// Calendário do barbeiro (assinatura .ics): cada barbeiro tem um link secreto só dele, com a própria agenda.
const pad = (n) => String(n).padStart(2, '0');
const f = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`; };
const esc = (s) => String(s || '').replace(/[\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
export async function onRequestGet(context) {
  const { env, request } = context; if (!env.DB) return fail(500, 'DB_MISSING', 'Banco não ligado.'); await ensureSchema(env);
  const k = new URL(request.url).searchParams.get('k') || ''; if (k.length < 20) return fail(404, 'NF', 'Link inválido.');
  const u = await env.DB.prepare('SELECT id,shop_id,staff_id,active,name FROM users WHERE feed_token=?').bind(k).first(); if (!u || !u.active || !u.staff_id) return fail(404, 'NF', 'Link inválido.');
  const shop = await getShop(env, u.shop_id, true), today = dayBR();
  const rows = (await env.DB.prepare("SELECT * FROM appts WHERE shop_id=? AND staff_id=? AND status IN ('agendado','concluido') AND day>=? AND day<=? ORDER BY day,start_min").bind(u.shop_id, u.staff_id, addDays(today, -1), addDays(today, 60)).all()).results || [];
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Barbearia Moises//Agenda//PT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:Agenda ${esc(u.name)} - ${esc(shop.name)}`, 'X-WR-TIMEZONE:America/Sao_Paulo', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const a of rows) { const s = toEpoch(a.day, a.start_min); L.push('BEGIN:VEVENT', `UID:${a.id}@barbearia`, 'DTSTAMP:' + f(Date.now()), 'DTSTART:' + f(s), 'DTEND:' + f(s + a.dur * 60000), `SUMMARY:${esc(a.service_name)} - ${esc(a.client_name)}`, `DESCRIPTION:${esc('Cliente: ' + a.client_name + (a.phone ? '\nTelefone: ' + a.phone : ''))}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Cliente em 15 minutos', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT'); }
  L.push('END:VCALENDAR');
  return new Response(L.join('\r\n'), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' } });
}
