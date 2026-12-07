import * as auth from '../functions/api/auth.js';
import * as agenda from '../functions/api/agenda.js';
import * as admin from '../functions/api/admin.js';
import * as clients from '../functions/api/clients.js';
import * as hours from '../functions/api/hours.js';
import * as feed from '../functions/api/feed.js';
import * as promos from '../functions/api/promos.js';
import * as fin from '../functions/api/fin.js';
import * as notices from '../functions/api/notices.js';
import * as pub from '../functions/api/public.js';
import * as reports from '../functions/api/reports.js';
import { runReminders } from '../functions/api/_wa.js';
const routes = { auth, agenda, admin, clients, hours, fin, notices, feed, promos, public: pub, reports };
const j = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    if (u.pathname.startsWith('/api/')) {
      const mod = routes[u.pathname.slice(5).replace(/\/+$/, '')];
      if (!mod) return j(404, { ok: false, code: 'NF', error: 'Não encontrado.' });
      const fn = mod['onRequest' + request.method[0] + request.method.slice(1).toLowerCase()];
      if (!fn) return j(405, { ok: false, code: 'METHOD', error: 'Método não permitido.' });
      try { return await fn({ request, env, waitUntil: (p) => ctx.waitUntil(p) }); } catch (e) { return j(500, { ok: false, code: 'ERR', error: 'Erro interno.' }); }
    }
    return env.ASSETS.fetch(request);
  },
  // Cron Trigger (a cada 10 min): lembretes de 24 h e 2 h antes, quando a API oficial do WhatsApp estiver ligada
  async scheduled(event, env, ctx) { ctx.waitUntil(runReminders(env)); },
};
