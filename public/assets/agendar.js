(() => {
  'use strict';
  const $ = (s) => document.querySelector(s), esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const WD = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const add = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const S = { info: null, staff: 'any', service: '', day: '', min: null, slots: [] };
  async function api(path, body) { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-bm': '1' }, body: JSON.stringify(body) } : {}); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.error || 'Não foi possível concluir. Tente novamente.'); return j; }
  const hoursText = (h) => { const open = Object.entries(h).filter(([, v]) => v), fmt = (v) => hm(v[0]).replace(':00', 'h').replace(':', 'h') + ' às ' + hm(v[1]).replace(':00', 'h').replace(':', 'h'); if (!open.length) return 'Consulte-nos'; const sets = {}; open.forEach(([d, v]) => (sets[fmt(v)] ||= []).push(+d)); return Object.entries(sets).map(([t, ds]) => `${ds.length > 1 ? WD[ds[0]] + ' a ' + WD[ds[ds.length - 1]] : WD[ds[0]]} • ${t}`).join('<br>') + (open.length < 7 ? '<br><span style="opacity:.8">' + [0, 1, 2, 3, 4, 5, 6].filter(d => !h[d]).map(d => WD[d]).join(', ') + ': fechado</span>' : ''); };
  function drawInfo() {
    const s = S.info.shop, ic = (p) => `<svg viewBox="0 0 24 24">${p}</svg>`;
    $('#tag').textContent = s.tagline || ''; document.title = s.name + ' • Agende seu horário';
    $('#info').innerHTML = `<div class="it">${ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')}<div><b>Horário de atendimento</b><span>${hoursText(s.hours)}</span></div></div>
<div class="it">${ic('<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>')}<div><b>Nossa localização</b><a href="${esc(s.maps)}" target="_blank" rel="noopener">${esc(s.address)}</a></div></div>
<div class="it">${ic('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>')}<div><b>Telefone</b><a href="tel:+${esc(s.wa)}">${esc(s.phone)}</a></div></div>`;
    $('#foot').innerHTML = esc(s.name) + ' © ' + new Date().getFullYear() + '<small class="dev">Desenvolvido por <b>STRATÉCHNE</b></small>';
  }
  function form() {
    const i = S.info, today = i.today, max = add(today, i.shop.maxDays), pr = (i.promos || []).map(p => `<div class="promo"><b>${esc(p.name)}</b>${p.descr ? `<span>${esc(p.descr)}</span>` : ''}<small>Válida até ${p.valid_until.split('-').reverse().join('/')}</small></div>`).join('') + ((i.promos || []).length ? '<p class="hint" style="margin:8px 0 0">Tem o código da promoção? Digite no campo "Código da promoção" ao agendar.</p>' : '');
    const nt = (i.notices || []).map(n => `<div class="aviso"><span class="ex">!</span><div>${esc(n.text)}</div></div>`).join('');
    $('#main').innerHTML = nt + (pr ? `<div class="card" style="margin-bottom:16px"><h2>Promoções</h2>${pr}</div>` : '') + `<form class="card" id="f" novalidate><h2>Agende seu corte</h2>
<label class="f">Escolha seu barbeiro</label><div class="opts">${[...i.staff.map(s => [s.id, s.name]), ['any', 'Primeiro disponível']].map(([id, n]) => `<label class="opt"><input type="radio" name="staff" value="${esc(id)}" ${id === S.staff ? 'checked' : ''}>${esc(n)}</label>`).join('')}</div>
<label class="f">Serviço</label><div class="opts">${i.services.map((s, k) => `<label class="opt"><input type="radio" name="service" value="${esc(s.id)}" ${s.id === S.service ? 'checked' : ''}>${esc(s.name)}<span class="p">${money(s.price)} • ${s.minutes} min</span></label>`).join('')}</div>
<div class="row" style="gap:12px;align-items:flex-start"><label class="f" style="flex:1;min-width:150px">Data<input type="date" id="day" min="${today}" max="${max}" value="${S.day}"></label></div>
<label class="f" id="slh" hidden>Horário</label><div class="slots" id="slots"></div><div class="hint" id="slmsg">Escolha o serviço e a data para ver os horários livres.</div>
<label class="f">Nome completo<input type="text" id="name" autocomplete="name" maxlength="80" placeholder="Digite seu nome"></label>
<label class="f">Telefone / WhatsApp<input type="tel" id="phone" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="(42) 99999-9999"></label>
<label class="f">Código da promoção (opcional)<input type="text" id="code" maxlength="20" autocomplete="off" autocapitalize="characters" placeholder="Digite o código, se tiver" style="text-transform:uppercase"></label>
<label class="chk"><input type="checkbox" id="c1"><span>Autorizo a barbearia a me enviar, por WhatsApp, a confirmação e os lembretes do meu horário (1 dia e 2 horas antes).</span></label>
<label class="chk"><input type="checkbox" id="c2"><span>Aceito receber, de vez em quando, um convite para um novo corte (opcional).</span></label>
<div class="err" id="err" hidden></div><button class="btn" id="go" type="submit" style="margin-top:16px">Confirmar agendamento</button><p class="hint" style="text-align:center">Você recebe a confirmação e os lembretes do seu horário.</p></form>`;
    if (!S.service && i.services.length === 1) { S.service = i.services[0].id; $('input[name=service]').checked = true; }
  }
  async function loadSlots() {
    const box = $('#slots'), msg = $('#slmsg'); S.min = null; box.innerHTML = ''; $('#slh').hidden = true;
    if (!S.service || !S.day) { msg.textContent = 'Escolha o serviço e a data para ver os horários livres.'; return; }
    msg.textContent = 'Buscando horários…';
    try { const r = await api(`/api/public?a=slots&staff=${encodeURIComponent(S.staff)}&service=${encodeURIComponent(S.service)}&day=${S.day}`); S.slots = r.slots;
      if (!r.slots.length) { msg.textContent = 'Sem horários livres nesse dia. Tente outra data ou outro barbeiro.'; return; }
      msg.textContent = ''; $('#slh').hidden = false; box.innerHTML = r.slots.map(s => `<div class="slot" data-m="${s.min}" role="button" tabindex="0">${s.label}</div>`).join('');
    } catch (e) { msg.textContent = e.message; }
  }
  document.addEventListener('change', (e) => {
    const t = e.target; if (t.name === 'staff') { S.staff = t.value; loadSlots(); } else if (t.name === 'service') { S.service = t.value; loadSlots(); } else if (t.id === 'day') { S.day = t.value; loadSlots(); }
  });
  document.addEventListener('click', (e) => { const s = e.target.closest('.slot'); if (!s) return; document.querySelectorAll('.slot.on').forEach(x => x.classList.remove('on')); s.classList.add('on'); S.min = +s.dataset.m; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('slot')) e.target.click(); });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'f') return; e.preventDefault(); const err = $('#err'), go = $('#go'); err.hidden = true;
    const bad = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center' }); };
    if (!S.service) return bad('Escolha o serviço.'); if (!S.day) return bad('Escolha a data.'); if (S.min === null) return bad('Escolha um horário.');
    if (($('#name').value.trim().length) < 2) return bad('Informe seu nome.'); if ($('#phone').value.replace(/\D/g, '').length < 10) return bad('Informe o telefone com DDD.'); if (!$('#c1').checked) return bad('Marque a autorização dos lembretes para continuar.');
    go.disabled = true; go.textContent = 'Confirmando…';
    try { const r = await api('/api/public', { action: 'book', staff: S.staff, service: S.service, day: S.day, min: S.min, name: $('#name').value, phone: $('#phone').value, consent: true, promo: $('#c2').checked, code: $('#code').value }); done(r); }
    catch (er) { bad(er.message); go.disabled = false; go.textContent = 'Confirmar agendamento'; if (/ocupado/.test(er.message)) loadSlots(); }
  });
  function done(r) {
    const a = r.appt, s = r.shop, link = location.origin + '/agendamento.html?t=' + a.token;
    try { localStorage.setItem('bm_last', a.token); } catch {}
    $('#main').innerHTML = `<div class="card" style="text-align:center"><div class="check">✓</div><h2 style="color:var(--ink)">Horário confirmado!</h2><p class="muted" style="margin:4px 0 0">Guarde este link para ver ou cancelar seu horário.</p>
<div class="sum" style="text-align:left"><div><span>Quando</span><b>${esc(a.when)}</b></div><div><span>Serviço</span><b>${esc(a.service)}</b></div><div><span>Barbeiro</span><b>${esc(a.staff)}</b></div><div><span>Valor</span><b>${money(a.price)}</b></div>${a.promo ? `<div><span>Promoção</span><b>${esc(a.promo)} ✓</b></div>` : ''}<div><span>Local</span><b style="text-align:right">${esc(s.address)}</b></div></div>
<a class="btn" href="/api/public?ics=${a.token}">Adicionar ao calendário (com lembretes)</a><div class="row" style="margin-top:10px;justify-content:center"><a class="btn sec sm" href="${link}">Ver / cancelar agendamento</a><a class="btn sec sm" target="_blank" rel="noopener" href="https://wa.me/${esc(s.wa)}">Falar com a barbearia</a></div>
<p class="hint">Se você autorizou, também enviaremos lembretes por WhatsApp 1 dia e 2 horas antes.</p></div>`;
    window.scrollTo(0, 0);
  }
  (async () => {
    try { S.info = await api('/api/public?a=info'); } catch (e) { $('#main').innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; return; }
    if (!S.info.ready) { $('#main').innerHTML = '<div class="card"><p>O agendamento online ainda está sendo configurado. Chame a barbearia no WhatsApp.</p></div>'; return; }
    drawInfo(); form();
  })();
})();
