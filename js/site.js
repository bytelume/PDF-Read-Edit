/* website pages only: jump into the app when opened from the home-screen icon, and offer an Install button */
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) { if (/\/(index\.html)?$/.test(location.pathname)) location.replace('app.html'); }
let ev = null; const btn = document.getElementById('installBtn');
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ev = e; if (btn) btn.hidden = false; });
if (btn) btn.addEventListener('click', async () => { if (!ev) return; ev.prompt(); await ev.userChoice.catch(() => {}); ev = null; btn.hidden = true; });
