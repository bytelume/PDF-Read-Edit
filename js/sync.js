'use strict';
/* ===== Optional Google sign-in + sync =====
   Needs a Google OAuth "Web" client ID in site.config.json (googleClientId). Without it nothing here is shown.
   Files and the folder list are copied to the person's OWN Google Drive "app data" folder (hidden from the normal Drive list,
   readable only by this app). Device-linked files are never synced (they live on that device).

   How the merge works (v9):
   * every file / folder has a "mod" time that changes ONLY when it is really edited (renamed, moved, starred, deleted, replaced…) — opening a file does not count;
   * the newer copy wins, file by file; the file's content (bmod) is transferred only when the content itself changed;
   * permanent deletions are kept as "tombstones" (id → time) and are applied everywhere, so nothing comes back and nothing is deleted by mistake;
   * automatic syncing never opens a Google window: if the permission has expired it waits (orange dot on the account button) until you tap. */
A.g = { user: JSON.parse(localStorage.getItem('gsu') || 'null'), token: null, exp: 0, pending: false };
const CID = () => (window.APPCFG && window.APPCFG.googleClientId) || '';
A.g.enabled = () => !!CID();
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const loadGsi = () => new Promise((res, rej) => {
  if (window.google && google.accounts) return res();
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Could not reach Google — check your internet connection')); document.head.appendChild(s);
});
const jwt = (t) => { try { const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p), (c) => c.charCodeAt(0)))); } catch (e) { return null; } };

/* the round button in the header: your photo when signed in, a person icon otherwise; an orange dot = changes are waiting for a tap */
A.g.paint = () => {
  const b = $('#acctb'); if (!b) return; b.hidden = !A.g.enabled(); if (b.hidden) return;
  b.innerHTML = A.g.user && A.g.user.pic ? `<img class="avatar" alt="" referrerpolicy="no-referrer" src="${esc(A.g.user.pic)}">` : A.ic('user'); b.style.color = A.g.user ? 'var(--pri)' : '';
  b.classList.toggle('pend', !!(A.g.user && A.g.pending));
};
A.g.valid = () => !!(A.g.token && Date.now() < A.g.exp);
A.g.auto = () => localStorage.getItem('gAuto') !== '0';
A.g.tapSync = () => localStorage.getItem('gTap') === '1';
/* a change was made: sync a few seconds later — silently, and only if Google's permission is still valid */
A.g.touch = () => { if (!A.g.user || !A.g.auto()) return; A.g.need = true; clearTimeout(A.g._t); A.g._t = setTimeout(A.g.flush, 8000); };
A.g.flush = () => {
  if (!A.g.user || !A.g.auto() || A.g.busy || !A.g.need) return;
  if (A.g.valid()) A.g.sync(true); else { A.g.pending = true; A.g.paint(); }
};
A.g.start = () => {
  A.g.paint();
  if (!A.g.enabled()) return;
  if (!A.g.user) { setTimeout(() => A.g.oneTap(), 1500); return; } /* the Google account pop-up for anyone who is not signed in */
  if (A.g.auto() && Date.now() - (+localStorage.getItem('syncAt') || 0) > 5 * 60 * 1000) A.g.need = true;
  A.g.flush();
  document.addEventListener('visibilitychange', () => { if (document.hidden || !A.g.user || !A.g.auto()) return; if (Date.now() - (+localStorage.getItem('syncAt') || 0) > 10 * 60 * 1000) A.g.need = true; A.g.flush(); });
  /* optional (off by default): let the next tap renew the permission, at most every 30 minutes — Google's small window may flash */
  document.addEventListener('pointerdown', () => {
    if (!A.g.tapSync() || !A.g.user || !A.g.pending || A.g.busy || A.g.valid() || document.querySelector('.ovl')) return;
    if (Date.now() - (+localStorage.getItem('gTapAt') || 0) < 30 * 60 * 1000) return; localStorage.setItem('gTapAt', String(Date.now())); A.g.sync(true, true);
  }, true);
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
/* automatic (silent) syncing must never open a Google window */
A.g.tok = async () => { if (A.g.valid()) return A.g.token; if (A.g._silent) throw Object.assign(new Error('Google permission expired'), { quiet: true }); return A.g.connect(); };

/* ----- Drive app-data helpers ----- */
const api = async (url, opt = {}) => {
  const t = await A.g.tok(), r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + t, ...(opt.headers || {}) } });
  if (r.status === 401) { A.g.token = null; throw Object.assign(new Error('Session expired — tap Sync again'), { quiet: A.g._silent }); } if (!r.ok) throw new Error('Google Drive error ' + r.status); return r;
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
const folderOf = (f) => ({ id: f.id, name: f.name, parent: f.parent || null, mod: f.mod || 0 });
const readGone = () => { try { return JSON.parse(localStorage.getItem('syncGone') || '{}'); } catch (e) { return {}; } };
const GONE_KEEP = 15552e6; /* tombstones are kept about 6 months */

/* merge two copies of the index (files + folders + tombstones): per item the larger "mod" wins; a tombstone beats everything */
A.g.mergeIdx = (a, b, now = Date.now()) => {
  const gone = Object.assign({}, a.gone, b.gone); Object.keys(gone).forEach((k) => { if (now - gone[k] > GONE_KEEP) delete gone[k]; });
  const pick = (x, y) => { const m = new Map(); [...(x || []), ...(y || [])].forEach((f) => { const o = m.get(f.id); if (!o || (f.mod || 0) > (o.mod || 0)) m.set(f.id, f); }); return m; };
  const files = pick(a.files, b.files), folders = pick(a.folders, b.folders);
  Object.keys(gone).forEach((id) => { files.delete(id); folders.delete(id); });
  return { files: [...files.values()], folders: [...folders.values()], gone };
};
const pool = async (items, n, fn) => { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); };

A.g.sync = async (silent, allowConnect) => {
  if (A.g.busy) return;
  if (silent && !allowConnect && !A.g.valid()) { A.g.pending = true; A.g.paint(); return; } /* never open a Google window by itself */
  A.g.busy = true; A.g.need = false; A.g._silent = !!silent && !allowConnect;
  const b = silent ? { set() {}, done() {} } : A.busy('Syncing with Google Drive…'); let failed = 0;
  try {
    const L = A.lib; b.set('Reading Google Drive…', 0.05);
    const remote = await listAll(), byName = new Map(remote.map((f) => [f.name, f]));
    const readIdx = async () => { const f = byName.get('library.json'); if (!f) return { files: [], folders: [], gone: {} }; const j = JSON.parse(await (await download(f.id)).text()); return { files: j.files || [], folders: j.folders || [], gone: j.gone || {} }; };
    const R = await readIdx(), rmap = new Map(R.files.map((f) => [f.id, f]));
    /* the merged truth = Drive's index + this device's index */
    const M = A.g.mergeIdx(R, { files: L.files.filter((f) => !f.enc).map(metaOf), folders: L.folders.map(folderOf), gone: readGone() });
    let up = 0, down = 0, rm = 0;
    /* 1. deletions made anywhere are applied here */
    for (const l of [...L.files]) if (M.gone[l.id]) { await A.db.delRaw('files', l.id); L.files = L.files.filter((x) => x !== l); rm++; }
    for (const f of [...L.folders]) if (M.gone[f.id]) { await A.db.delRaw('folders', f.id); L.folders = L.folders.filter((x) => x !== f); }
    /* 2. folders: new or newer ones from Drive */
    for (const m of M.folders) {
      const l = L.folders.find((x) => x.id === m.id);
      if (!l) { const rec = { id: m.id, name: m.name, parent: m.parent || null, mod: m.mod || 0 }; rec._sig = A.sigOf('folders', rec); await A.db.putRaw('folders', rec); L.folders.push(rec); }
      else if ((m.mod || 0) > (l.mod || 0)) { Object.assign(l, { name: m.name, parent: m.parent || null, mod: m.mod || 0 }); l._sig = A.sigOf('folders', l); await A.db.putRaw('folders', l); }
    }
    /* 3. files: decide what to download and what to upload */
    const downs = [], ups = [];
    for (const m of M.files) {
      const l = L.files.find((x) => x.id === m.id), onDrive = byName.has('f_' + m.id);
      if (!l) { if (onDrive) downs.push({ m }); continue; } if (l.enc) continue;
      if ((m.mod || 0) > (l.mod || 0)) downs.push({ m, l, blob: onDrive && (m.bmod || 0) > (l.bmod || 0) });
      const rb = rmap.has(m.id) ? rmap.get(m.id).bmod || 0 : -1;
      if ((m.mod || 0) <= (l.mod || 0) && (!onDrive || (l.bmod || 0) > rb)) ups.push(l);
    }
    const total = downs.length + ups.length; let done = 0; const step = (msg) => b.set(msg, 0.1 + 0.75 * (total ? ++done / total : 1));
    await pool(downs, 3, async ({ m, l, blob: need }) => {
      try {
        step(`Downloading ${m.name}`);
        if (!l) { const bl = await download(byName.get('f_' + m.id).id), rec = { ...m, blob: bl, fav: m.fav || 0, bm: m.bm || [], del: m.del || 0 }; rec._sig = A.sigOf('files', rec); await A.db.putRaw('files', rec); L.files.push(rec); down++; return; }
        const bl = need ? await download(byName.get('f_' + m.id).id) : null; Object.assign(l, m); if (bl) { l.blob = bl; down++; } l._n = undefined; l._sig = A.sigOf('files', l); await A.db.putRaw('files', l);
      } catch (e) { if (e.quiet) throw e; failed++; console.warn('download failed', m.name, e); }
    });
    await pool(ups, 3, async (l) => {
      try {
        step(`Uploading ${l.name}`); const bm = l.bmod || l.mod || 1;
        await upload('f_' + l.id, l.blob, byName.has('f_' + l.id) ? byName.get('f_' + l.id).id : null); up++;
        if (!l.bmod) { l.bmod = bm; l._sig = A.sigOf('files', l); await A.db.putRaw('files', l); }
        const m = M.files.find((x) => x.id === l.id); if (m) m.bmod = bm;
      } catch (e) { if (e.quiet) throw e; failed++; console.warn('upload failed', l.name, e); }
    });
    /* 4. remove from Drive what was deleted for good */
    for (const id of Object.keys(M.gone)) if (byName.has('f_' + id)) { try { await api(`https://www.googleapis.com/drive/v3/files/${byName.get('f_' + id).id}`, { method: 'DELETE' }); } catch (e) { /* ignore */ } }
    /* 5. write the index — after reading it once more, in case another device finished a sync while this one was running */
    b.set('Saving the list…', 0.92);
    const R2 = await readIdx(), F = A.g.mergeIdx(R2, M);
    await upload('library.json', new Blob([JSON.stringify({ files: F.files, folders: F.folders.map(folderOf), gone: F.gone, at: Date.now() })], { type: 'application/json' }), byName.has('library.json') ? byName.get('library.json').id : null);
    localStorage.setItem('syncGone', JSON.stringify(F.gone));
    /* something another device changed while we were syncing is picked up by the next round */
    if (R2.files.some((f) => { const m = M.files.find((x) => x.id === f.id); return !m || (f.mod || 0) > (m.mod || 0); }) || Object.keys(R2.gone).some((k) => !M.gone[k])) A.g.need = true;
    localStorage.setItem('syncAt', String(Date.now())); A.g.pending = false; A.g.paint(); b.done(); L.render();
    if (failed) A.toast(`Synced, but ${failed} file(s) could not be transferred — they will be retried`, 4500); else if (!silent || up || down || rm) A.toast(`Synced ✓ — ${up} uploaded, ${down} downloaded${rm ? `, ${rm} removed` : ''}`, 3200);
    if (failed) A.g.need = true;
  } catch (e) {
    b.done(); A.g.need = true;
    if (e && e.quiet) { A.g.pending = true; A.g.paint(); } /* permission expired: wait for a tap, no window, no message */
    else { console.error(e); if (!silent || !/closed|not given|popup/i.test(String(e.message))) A.toast(String(e.message || e).slice(0, 140), 5000); }
  } finally { A.g.busy = false; A.g._silent = false; b.done(); }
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
  const k = await A.sheet(`${A.g.user.name} — ${A.g.user.email}${at ? ' · synced ' + fmtDate(at) : ''}`, [
    { k: 'sync', label: A.g.pending ? 'Sync now (changes are waiting)' : 'Sync now', icon: 'refresh' },
    { k: 'auto', label: A.g.auto() ? 'Automatic sync: ON (tap to turn off)' : 'Automatic sync: OFF (tap to turn on)', icon: 'check' },
    { k: 'tap', label: A.g.tapSync() ? 'Renew permission on a tap: ON — a Google window may flash (tap to turn off)' : 'Renew permission on a tap: OFF (tap to turn on)', icon: 'hand' },
    { k: 'out', label: 'Sign out', icon: 'x', danger: 1 }]); if (!k) return;
  if (k === 'sync') return A.g.sync();
  if (k === 'auto') { localStorage.setItem('gAuto', A.g.auto() ? '0' : '1'); A.toast(A.g.auto() ? 'Automatic sync is on' : 'Automatic sync is off'); if (A.g.auto()) { A.g.need = true; A.g.flush(); } return; }
  if (k === 'tap') { localStorage.setItem('gTap', A.g.tapSync() ? '0' : '1'); A.toast(A.g.tapSync() ? 'The next tap will renew the permission when needed (a Google window may flash)' : 'Automatic sync never opens a Google window now — tap the account button when the orange dot shows', 4200); return; }
  if (!(await A.confirm('Sign out? Your files stay on this device and in your Google Drive; syncing stops until you sign in again.', 'Sign out', true))) return;
  try { if (A.g.token && window.google) google.accounts.oauth2.revoke(A.g.token, () => {}); if (window.google) google.accounts.id.disableAutoSelect(); } catch (e) { /* ignore */ }
  /* the list of permanent deletions (syncGone) is kept on purpose, so signing in again can never bring deleted files back */
  A.g.user = null; A.g.token = null; A.g.pending = false; localStorage.removeItem('gsu'); A._tap = false; A.g.paint(); A.toast('Signed out');
};
