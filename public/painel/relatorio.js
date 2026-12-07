(() => {
  'use strict';
  const $ = (s) => document.querySelector(s); let R = null;
  try { R = JSON.parse(localStorage.getItem('bm_report') || 'null'); } catch {}
  if (!R) { $('#body').innerHTML = '<p>Nada para exibir. Volte ao painel e toque em “PDF / compartilhar”.</p>'; $('#t').textContent = 'Relatório'; }
  else {
    $('#t').textContent = R.title; $('#s').textContent = R.sub + ' • emitido por ' + R.who; $('#body').innerHTML = R.html; document.title = R.title + ' • Barbearia Moisés';
    $('#body').querySelectorAll('h3').forEach(h => { h.style.display = ''; });
  }
  fetch('/api/public?a=info').then(r => r.json()).then(j => { if (j && j.shop) $('#ft').innerHTML = ((s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])))(`${j.shop.name} • ${j.shop.address} • ${j.shop.phone}`) + '<br><span class="dev">Desenvolvido por <b>STRATÉCHNE</b></span>'; }).catch(() => {});
  $('#print').onclick = () => window.print();
  $('#close').onclick = () => { window.close(); history.length > 1 && history.back(); };
  $('#share').onclick = async () => {
    const text = `*Barbearia Moisés* – ${R ? R.title : ''}\n${R ? R.sub : ''}\n\n` + (R ? R.text.replace(/\n{3,}/g, '\n\n').trim().slice(0, 3500) : '');
    if (navigator.share) { try { await navigator.share({ title: 'Barbearia Moisés – ' + (R ? R.title : ''), text }); } catch {} }
    else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  };
})();
