if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}); });
// botão "Instalar app" (Android/Chrome): aparece quando o navegador permite instalar
let dip = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); dip = e; const b = document.getElementById('install'); if (b) b.hidden = false; });
document.addEventListener('click', async (e) => { if (e.target.closest('#install') && dip) { dip.prompt(); try { await dip.userChoice; } catch {} dip = null; const b = document.getElementById('install'); if (b) b.hidden = true; } });
window.addEventListener('appinstalled', () => { const b = document.getElementById('install'); if (b) b.hidden = true; });
