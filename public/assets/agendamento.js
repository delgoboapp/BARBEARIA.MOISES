(() => {
  'use strict';
  const $ = (s) => document.querySelector(s), esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const t = new URLSearchParams(location.search).get('t') || '';
  async function api(path, body) { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-bm': '1' }, body: JSON.stringify(body) } : {}); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.error || 'Erro'); return j; }
  const ST = { agendado: ['Agendado', 'ok'], concluido: ['Concluído', 'muted'], cancelado: ['Cancelado', 'muted'], faltou: ['Não compareceu', 'muted'] };
  async function load() {
    try { const r = await api('/api/public?t=' + encodeURIComponent(t)), a = r.appt, st = ST[a.status] || [a.status, 'muted'];
      $('#main').innerHTML = `<div class="card"><h2>Meu agendamento</h2><p class="${st[1]}" style="margin:0 0 6px">● ${st[0]}</p><div class="sum"><div><span>Cliente</span><b>${esc(a.client)}</b></div><div><span>Quando</span><b>${esc(a.when)}</b></div><div><span>Serviço</span><b>${esc(a.service)}</b></div><div><span>Barbeiro</span><b>${esc(a.staff)}</b></div><div><span>Valor</span><b>${money(a.price)}</b></div><div><span>Local</span><b style="text-align:right">${esc(r.shop.address)}</b></div></div>
${a.status === 'agendado' ? `<a class="btn" href="/api/public?ics=${esc(t)}">Adicionar ao calendário (com lembretes)</a><div class="row" style="margin-top:12px"><button class="btn bad sm" id="cancel" type="button">Cancelar este horário</button></div><div class="err" id="err" hidden></div>` : ''}</div>`;
    } catch (e) { $('#main').innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
  }
  document.addEventListener('click', async (e) => { if (!e.target.closest('#cancel')) return; if (!confirm('Cancelar este horário?')) return; try { await api('/api/public', { action: 'cancel', token: t }); load(); } catch (er) { const x = $('#err'); x.textContent = er.message; x.hidden = false; } });
  if (t.length < 20) $('#main').innerHTML = '<div class="card"><p class="err">Link inválido.</p></div>'; else load();
})();
