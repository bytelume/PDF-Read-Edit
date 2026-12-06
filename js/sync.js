'use strict';
/* ===== Optional Google sign-in + sync =====
   Needs a Google OAuth "Web" client ID in site.config.json (googleClientId). Without it nothing here is shown.
   Files and the folder list are copied to the person's OWN Google Drive "app data" folder (hidden from the normal Drive list,
   readable only by this app). Device-linked files are never synced (they live on that device). */
A.g = { user: JSON.parse(localStorage.getItem('gsu') || 'null'), token: null, exp: 0 };
const CID = () => (window.APPCFG && window.APPCFG.googleClientId) || '';
A.g.enabled = () => !!CID();
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const loadGsi = () => new Promise((res, rej) => {
  if (window.google && google.accounts) return res();
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Could not reach Google — check your internet connection')); document.head.appendChild(s);
});
const jwt = (t) => { try { const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p), (c) => c.charCodeAt(0)))); } catch (e) { return null; } };

/* the round button in the header: your photo when signed in, a person icon otherwise */
A.g.paint = () => {
  const b = $('#acctb'); if (!b) return; b.hidden = !A.g.enabled(); if (b.hidden) return;
  b.innerHTML = A.g.user && A.g.user.pic ? `<img class="avatar" alt="" referrerpolicy="no-referrer" src="${esc(A.g.user.pic)}">` : A.ic('user'); b.style.color = A.g.user ? 'var(--pri)' : '';
};
/* Automatic sync. A browser only lets a page open Google's small permission window right after a tap, so the sync starts by itself when
   a token is still valid, and otherwise at the very next tap (a window may flash for a moment, at most about once an hour). */
A.g.auto = () => localStorage.getItem('gAuto') !== '0';
A.g.touch = () => { if (!A.g.user || !A.g.auto()) return; A.g.need = true; clearTimeout(A.g._t); A.g._t = setTimeout(A.g.flush, 12000); };
A.g.flush = () => { if (!A.g.user || !A.g.auto() || A.g.busy || !A.g.need) return; if (A.g.token && Date.now() < A.g.exp) A.g.sync(true); };
A.g.start = () => {
  A.g.paint();
  if (!A.g.enabled()) return;
  if (!A.g.user) { setTimeout(() => A.g.oneTap(), 1500); return; } /* the Google account pop-up for anyone who is not signed in */
  if (A.g.auto() && Date.now() - (+localStorage.getItem('syncAt') || 0) > 5 * 60 * 1000) A.g.need = true;
  document.addEventListener('pointerdown', () => { if (A.g.user && A.g.auto() && A.g.need && !A.g.busy && !document.querySelector('.ovl')) { A.g.need = false; A.g.sync(true); } }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && A.g.user && A.g.auto() && Date.now() - (+localStorage.getItem('syncAt') || 0) > 10 * 60 * 1000) A.g.need = true; });
};
A.g.oneTap = async () => {
  if (!A.g.enabled() || A.g.user || A._tap || document.hidden) return; A._tap = true;
  try { await loadGsi(); google.accounts.id.initialize({ client_id: CID(), callback: A.g.onCredential, cancel_on_tap_outside: true, use_fedcm_for_prompt: true }); google.accounts.id.prompt(); } catch (e) { /* offline: no pop-up */ }
};
A.g.onCredential = async (r) => {
  const p = jwt(r.credential); if (!p) return A.toast('Sign-in failed');
  A.g.user = { email: p.email, name: p.name || p.email, pic: p.picture || '' }; localStorage.setItem('gsu', JSON.stringify(A.g.user)); A.g.paint();
  const ok = await A.confirm(`Signed in as ${A.g.user.email}. Allow the app to keep a copy of your files in your own Google Drive (a private area only this app can see) so they appear on your other devices?`, 'Allow & sync');
  localStorage.setItem('gAuto', '1'); if (ok) A.g.sync(); else A.toast('Signed in — you can sync later from the account button', 3600);
};
A.g.connect = () => new Promise((res, rej) => {
  loadGsi().then(() => {
    if (!A.g.tc) A.g.tc = google.accounts.oauth2.initTokenClient({ client_id: CID(), scope: SCOPE, callback: () => {} });
    A.g.tc.callback = (t) => { if (t.error) return rej(new Error(t.error_description || t.error)); A.g.token = t.access_token; A.g.exp = Date.now() + (t.expires_in - 60) * 1000; res(t.access_token); };
    A.g.tc.error_callback = (e) => rej(new Error(e && e.type === 'popup_closed' ? 'Permission window was closed' : 'Permission was not given'));
    A.g.tc.requestAccessToken({ prompt: '', hint: A.g.user && A.g.user.email });
  }).catch(rej);
});
A.g.tok = async () => (A.g.token && Date.now() < A.g.exp ? A.g.token : A.g.connect());

/* ----- Drive app-data helpers ----- */
const api = async (url, opt = {}) => {
  const t = await A.g.tok(), r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + t, ...(opt.headers || {}) } });
  if (r.status === 401) { A.g.token = null; throw new Error('Session expired — tap Sync again'); } if (!r.ok) throw new Error('Google Drive error ' + r.status); return r;
};
const listAll = async () => { let out = [], pt = ''; do { const r = await (await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,name)${pt ? '&pageToken=' + encodeURIComponent(pt) : ''}`)).json(); out = out.concat(r.files || []); pt = r.nextPageToken || ''; } while (pt); return out; };
const upload = async (name, blob, id) => {
  const init = await api(id ? `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=resumable` : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' }, body: JSON.stringify(id ? {} : { name, parents: ['appDataFolder'] }) });
  const loc = init.headers.get('Location'); if (!loc) throw new Error('Drive did not accept the upload'); const r = await fetch(loc, { method: 'PUT', headers: { Authorization: 'Bearer ' + (await A.g.tok()) }, body: blob });
  if (!r.ok) throw new Error('Upload failed (' + r.status + ')'); return (await r.json()).id;
};
const download = async (id) => (await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)).blob();
const META = ['id', 'name', 'ext', 'size', 'added', 'folder', 'fav', 'bm', 'tree', 'treeDirty', 'lastPage', 'del', 'mod', 'bmod'];
const metaOf = (f) => { const m = {}; META.forEach((k) => { if (f[k] !== undefined) m[k] = f[k]; }); return m; };

/* two-way merge: the copy changed last wins; the file itself is only transferred when its content changed */
A.g.sync = async (silent) => {
  if (A.g.busy) return; A.g.busy = true; A.g.need = false; const b = silent ? { set() {}, done() {} } : A.busy('Syncing with Google Drive…'); A._noStamp = true;
  try {
    const L = A.lib, remote = await listAll(), byName = new Map(remote.map((f) => [f.name, f]));
    let lib = { files: [], folders: [], gone: {} }; if (byName.has('library.json')) lib = Object.assign(lib, JSON.parse(await (await download(byName.get('library.json').id)).text()));
    const gone = Object.assign({}, lib.gone, JSON.parse(localStorage.getItem('syncGone') || '{}')), rmap = new Map(lib.files.map((f) => [f.id, f])), merged = new Map(lib.files.map((f) => [f.id, f]));
    let up = 0, down = 0, rm = 0;
    /* files that exist here */
    for (const l of [...L.files]) {
      if (l.enc) continue; /* locked files stay on this device */
      if (gone[l.id] && gone[l.id] > (l.mod || 0)) { await A.db.del('files', l.id); L.files = L.files.filter((x) => x !== l); rm++; continue; }
      const r = rmap.get(l.id), lm = l.mod || 0, rmod = r ? r.mod || 0 : -1;
      if (!r || lm > rmod) { b.set(`Uploading ${l.name}`, 0.4); if (!r || (l.bmod || 0) > (r.bmod || 0)) { await upload('f_' + l.id, l.blob, byName.has('f_' + l.id) ? byName.get('f_' + l.id).id : null); up++; } merged.set(l.id, metaOf(l)); }
      else if (rmod > lm) {
        if ((r.bmod || 0) > (l.bmod || 0) && byName.has('f_' + l.id)) { b.set(`Downloading ${r.name}`, 0.6); l.blob = await download(byName.get('f_' + l.id).id); down++; }
        Object.assign(l, r); l._n = undefined; await A.db.put('files', l);
      }
    }
    /* files that only exist in Drive */
    for (const r of lib.files) {
      if (L.files.some((x) => x.id === r.id)) continue; if (gone[r.id] && gone[r.id] > (r.mod || 0)) { merged.delete(r.id); continue; } if (!byName.has('f_' + r.id)) continue;
      b.set(`Downloading ${r.name}`, 0.7); const blob = await download(byName.get('f_' + r.id).id), rec = { ...r, blob, fav: r.fav || 0, bm: r.bm || [] }; await A.db.put('files', rec); L.files.push(rec); down++;
    }
    /* folders: new ones from either side are added */
    const fm = new Map(); [...lib.folders, ...L.folders].forEach((f) => { if (!fm.has(f.id) || L.folders.some((x) => x.id === f.id)) fm.set(f.id, L.folders.find((x) => x.id === f.id) || f); });
    for (const f of fm.values()) if (!L.folders.some((x) => x.id === f.id)) { await A.db.put('folders', f); L.folders.push(f); }
    /* remove from Drive what was deleted for good, then write the index */
    for (const id of Object.keys(gone)) if (byName.has('f_' + id)) { try { await api(`https://www.googleapis.com/drive/v3/files/${byName.get('f_' + id).id}`, { method: 'DELETE' }); } catch (e) { /* ignore */ } merged.delete(id); }
    b.set('Saving the list…', 0.9);
    await upload('library.json', new Blob([JSON.stringify({ files: [...merged.values()], folders: [...fm.values()].map((f) => ({ id: f.id, name: f.name, parent: f.parent })), gone, at: Date.now() })], { type: 'application/json' }), byName.has('library.json') ? byName.get('library.json').id : null);
    localStorage.setItem('syncAt', String(Date.now())); b.done(); L.render(); if (!silent || up || down || rm) A.toast(`Synced ✓ — ${up} uploaded, ${down} downloaded${rm ? `, ${rm} removed` : ''}`, 3200);
  } catch (e) { b.done(); console.error(e); A.g.need = true; if (!silent || !/closed|not given|popup/i.test(String(e.message))) A.toast(String(e.message || e).slice(0, 140), 5000); }
  finally { A._noStamp = false; A.g.busy = false; b.done(); }
};

/* the account button */
A.g.account = async () => {
  if (!A.g.enabled()) return;
  if (!A.g.user) {
    await loadGsi().catch(() => A.toast('Could not reach Google — check your internet connection', 4000)); if (!(window.google && google.accounts)) return;
    google.accounts.id.initialize({ client_id: CID(), callback: (r) => { const m = $('.ovl'); m && m.remove(); A.g.onCredential(r); }, use_fedcm_for_prompt: true });
    return A.modal({ title: 'Sign in with Google', body: '<div style="line-height:1.7;color:var(--tx2);margin-bottom:14px">Sign in to keep your files on all your devices. Your files are copied to your own Google Drive, in a private area only this app can see.</div><div id="gbtn" style="display:flex;justify-content:center;min-height:44px"></div>', actions: [{ k: 'c', label: 'Not now' }], onOpen: (o) => google.accounts.id.renderButton($('#gbtn', o), { theme: 'outline', size: 'large', width: 260, text: 'continue_with', shape: 'pill' }) });
  }
  const at = +localStorage.getItem('syncAt') || 0;
  const k = await A.sheet(`${A.g.user.name} — ${A.g.user.email}${at ? ' · synced ' + fmtDate(at) : ''}`, [{ k: 'sync', label: 'Sync now', icon: 'refresh' }, { k: 'auto', label: A.g.auto() ? 'Automatic sync: ON (tap to turn off)' : 'Automatic sync: OFF (tap to turn on)', icon: 'check' }, { k: 'out', label: 'Sign out', icon: 'x', danger: 1 }]); if (!k) return;
  if (k === 'sync') return A.g.sync();
  if (k === 'auto') { localStorage.setItem('gAuto', A.g.auto() ? '0' : '1'); A.toast(A.g.auto() ? 'Automatic sync is on' : 'Automatic sync is off'); if (A.g.auto()) A.g.need = true; return; }
  if (!(await A.confirm('Sign out? Your files stay on this device and in your Google Drive; syncing stops until you sign in again.', 'Sign out', true))) return;
  try { if (A.g.token && window.google) google.accounts.oauth2.revoke(A.g.token, () => {}); if (window.google) google.accounts.id.disableAutoSelect(); } catch (e) { /* ignore */ }
  A.g.user = null; A.g.token = null; localStorage.removeItem('gsu'); localStorage.removeItem('syncGone'); A._tap = false; A.g.paint(); A.toast('Signed out');
};
