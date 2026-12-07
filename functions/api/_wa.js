import { toEpoch, brDate, hm, WD, weekday, waNum, now, getShop } from './_lib.js';
// WhatsApp Business (API oficial da Meta / Cloud API). Só funciona quando WA_TOKEN e WA_PHONE_ID existirem como segredos.
export const waReady = (env) => !!(env.WA_TOKEN && env.WA_PHONE_ID);
export const whenText = (a) => `${WD[weekday(a.day)]}, ${brDate(a.day).slice(0, 5)} às ${hm(a.start_min)}`;
async function sendTemplate(env, to, tpl, params) {
  const r = await fetch(`https://graph.facebook.com/v20.0/${env.WA_PHONE_ID}/messages`, { method: 'POST', headers: { authorization: 'Bearer ' + env.WA_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: waNum(to), type: 'template', template: { name: tpl, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: params.map(text => ({ type: 'text', text: String(text) })) }] } }) });
  return r.ok;
}
const TPL = (env) => ({ confirm: env.WA_TPL_CONFIRM || 'confirmacao_agendamento', h24: env.WA_TPL_24H || 'lembrete_24h', h2: env.WA_TPL_2H || 'lembrete_2h' });
// Modelos a cadastrar na Meta (3 variáveis): {{1}} nome do cliente, {{2}} dia e hora, {{3}} profissional
export async function sendConfirm(env, a, staffName) { if (!waReady(env) || !a.consent_remind) return false; try { return await sendTemplate(env, a.phone, TPL(env).confirm, [a.client_name.split(' ')[0], whenText(a), staffName]); } catch { return false; } }
export function reminderText(shop, a, staffName, kind) {
  const nome = a.client_name.split(' ')[0];
  return kind === 'h2' ? `Olá, ${nome}! Seu horário na ${shop.name} é daqui a pouco: hoje às ${hm(a.start_min)} com ${staffName}. Te esperamos! ${shop.cfg.address}`
    : `Olá, ${nome}! Lembrete: amanhã, ${whenText(a)}, você tem horário na ${shop.name} com ${staffName}. Se não puder vir, cancele pelo link do seu agendamento. Até lá!`;
}
// qual lembrete está "na hora" para este agendamento (null = nenhum)
export function dueKind(a, t = Date.now()) {
  const until = toEpoch(a.day, a.start_min) - t; if (until <= 0) return null;
  if (until <= 2 * 3600e3) return a.r2 ? null : 'h2';
  if (until <= 24 * 3600e3) return a.r24 ? null : 'h24';
  return null;
}
// Roda a cada 10 min (Cron Trigger). Com a API ligada, envia sozinho; sem ela, os lembretes aparecem na aba "Lembretes" do painel.
export async function runReminders(env) {
  if (!env.DB || !waReady(env)) return { sent: 0 };
  const shopCache = new Map(), staffCache = new Map(); let sent = 0;
  const rows = (await env.DB.prepare("SELECT * FROM appts WHERE status='agendado' AND consent_remind=1 AND day>=? AND day<=? AND (r24 IS NULL OR r2 IS NULL)").bind(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), new Date(Date.now() - 3 * 3600e3 + 2 * 864e5).toISOString().slice(0, 10)).all()).results || [];
  for (const a of rows) {
    const k = dueKind(a); if (!k) continue;
    if (!staffCache.has(a.staff_id)) staffCache.set(a.staff_id, (await env.DB.prepare('SELECT name FROM staff WHERE id=?').bind(a.staff_id).first())?.name || '');
    try { if (await sendTemplate(env, a.phone, TPL(env)[k], [a.client_name.split(' ')[0], whenText(a), staffCache.get(a.staff_id)])) { await env.DB.prepare(`UPDATE appts SET ${k === 'h2' ? 'r2' : 'r24'}=? WHERE id=?`).bind(now(), a.id).run(); sent++; } } catch {}
  }
  return { sent };
}
