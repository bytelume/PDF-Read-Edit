'use strict';
/* ===== Bookmark editor: a tree (up to 3 levels) that is written into the PDF as a real outline ===== */
A.bmPanel = (V) => {
  const rec = () => V.rec, tree = () => V.getTree(), MAX = A.ol.MAX_DEPTH;
  const el = document.createElement('div'); el.className = 'screen';
  el.innerHTML = `<header class="top"><button class="ib" data-b="back">${A.ic('back')}</button><div class="ttl" style="font-size:18px">Bookmarks</div><button class="ib" data-b="add" style="color:var(--pri)">${A.ic('plus')}</button><button class="ib" data-b="more">${A.ic('more')}</button></header>
  <div class="sbody" style="padding-bottom:96px"><div id="bst" class="hint" style="margin:0 4px 10px"></div><div id="bl"></div></div>
  <div style="position:absolute;left:0;right:0;bottom:0;padding:12px 14px calc(12px + env(safe-area-inset-bottom));background:var(--bg)"><button class="btn p" data-b="save" style="width:100%;padding:15px">Save bookmarks into the PDF</button></div>`;
  const touch = async () => { rec().treeDirty = true; await A.persist(rec()); render(); };
  const render = () => {
    const flat = A.ol.flat(tree()); const dirty = !!rec().treeDirty;
    $('#bst', el).innerHTML = `${flat.length} bookmark${flat.length === 1 ? '' : 's'} · ${dirty ? '<span class="pill amber">Not in the PDF file yet — tap Save below</span>' : '<span class="pill blue">Saved inside the PDF</span>'}`;
    $('#bl', el).innerHTML = flat.length ? flat.map((x, k) => `<div class="bmrow" data-k="${k}" style="padding-inline-start:${4 + x.depth * 20}px"><span class="badge b-pdf" style="width:46px;height:34px;border-radius:11px;font-size:12px;flex:none">${x.n.page ? 'p.' + x.n.page : 'URL'}</span><button class="sn" data-b="go">${esc(x.n.title)}</button><button class="ib" data-b="row">${A.ic('more')}</button></div>`).join('') : `<div class="empty">${A.ic('bookmark')}<br>No bookmarks yet<br>Tap <b>+</b> to bookmark the page you are on</div>`;
  };
  const newNode = async (title) => { const n = await A.prompt('Bookmark name (the page number is added automatically)', title || '', { ph: 'Name, e.g. January', ok: 'Add' }); return n === null ? null : { title: n.trim() || 'Page ' + V.cur, page: V.cur, children: [] }; };
  const rowMenu = async (x, flat) => {
    const n = x.n, canIndent = x.i > 0 && x.depth + A.ol.depthOf(n) <= MAX - 1, k = await A.sheet(n.title, [
      n.page && { k: 'go', label: `Go to page ${n.page}`, icon: 'file' }, { k: 'ren', label: 'Rename', icon: 'edit' }, { k: 'cur', label: `Point to the current page (${V.cur})`, icon: 'bookmark' },
      x.i > 0 && { k: 'up', label: 'Move up', icon: 'chU' }, x.i < x.list.length - 1 && { k: 'down', label: 'Move down', icon: 'chD' },
      canIndent && { k: 'in', label: 'Make it a sub-bookmark of the one above', icon: 'chR' }, x.parent && { k: 'out', label: 'Move out one level', icon: 'chL' },
      x.depth < MAX - 1 && { k: 'child', label: 'Add a sub-bookmark here (current page)', icon: 'plus' }, { k: 'del', label: n.children && n.children.length ? 'Delete (with its sub-bookmarks)' : 'Delete', icon: 'trash', danger: 1 }]);
    if (!k) return;
    if (k === 'go') { V.go(n.page, true); return A.pop(); }
    if (k === 'ren') { const t = await A.prompt('Bookmark name', n.title); if (t !== null && t.trim()) { n.title = t.trim(); await touch(); } return; }
    if (k === 'cur') { n.page = V.cur; return touch(); }
    if (k === 'up') { [x.list[x.i - 1], x.list[x.i]] = [x.list[x.i], x.list[x.i - 1]]; return touch(); }
    if (k === 'down') { [x.list[x.i + 1], x.list[x.i]] = [x.list[x.i], x.list[x.i + 1]]; return touch(); }
    if (k === 'in') { const prev = x.list[x.i - 1]; x.list.splice(x.i, 1); (prev.children = prev.children || []).push(n); return touch(); }
    if (k === 'out') { const pe = flat.find((y) => y.n === x.parent); x.list.splice(x.i, 1); pe.list.splice(pe.i + 1, 0, n); return touch(); }
    if (k === 'child') { const c = await newNode(); if (c) { (n.children = n.children || []).push(c); await touch(); } return; }
    if (k === 'del') { if (n.children && n.children.length && !(await A.confirm(`Delete “${n.title}” and its ${A.ol.count(n.children)} sub-bookmark(s)?`, 'Delete', true))) return; x.list.splice(x.i, 1); return touch(); }
  };
  const importJson = async () => {
    const f = (await A.pickFiles('.json,application/json', false))[0]; if (!f) return; let t;
    try { t = A.ol.validate(JSON.parse((await f.text()).replace(/^\uFEFF/, '')), V.N); } catch (e) { return A.toast('Could not read the file: ' + e.message, 4000); }
    if (!t.length) return A.toast('The file has no bookmarks');
    const mode = A.ol.count(tree()) ? await A.sheet(`${A.ol.count(t)} bookmarks found`, [{ k: 'rep', label: 'Replace the current bookmarks', icon: 'copy' }, { k: 'add', label: 'Add them after the current ones', icon: 'plus' }]) : 'rep'; if (!mode) return;
    if (mode === 'rep') rec().tree = t; else tree().push(...t); await touch(); A.toast('Bookmarks imported — remember to save them into the PDF', 3600);
  };
  const save = async () => {
    const b = A.busy('Writing bookmarks into the PDF…'); let blob;
    try { const doc = await PDFLib.PDFDocument.load(V.bytes, { updateMetadata: false }); A.ol.write(doc, tree()); blob = new Blob([await doc.save()], { type: 'application/pdf' }); } catch (e) { b.done(); console.error(e); return A.toast('Could not write the bookmarks'); } b.done();
    if (await A.saveChoice({ rec: rec(), blob, suffix: '-bookmarks.pdf', V, before: V.bytes.length, treeSaved: true })) render();
  };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-b]'); if (!b) return; const a = b.dataset.b, row = b.closest('.bmrow'), flat = A.ol.flat(tree()), x = row && flat[+row.dataset.k];
    if (a === 'back') A.pop(); else if (a === 'go' && x) { if (x.n.page) { V.go(x.n.page, true); A.pop(); } else if (x.n.url) A.openUrl(x.n.url); }
    else if (a === 'row' && x) rowMenu(x, flat);
    else if (a === 'add') { const n = await newNode(); if (n) { tree().push(n); await touch(); } }
    else if (a === 'save') save();
    else if (a === 'more') {
      const k = await A.sheet('Bookmarks', [{ k: 'imp', label: 'Import from a JSON file', icon: 'open' }, { k: 'exp', label: 'Export to a JSON file (backup)', icon: 'download' }]);
      if (k === 'imp') importJson(); else if (k === 'exp') { if (!A.ol.count(tree())) return A.toast('Nothing to export yet'); A.download(baseOf(rec().name) + '-bookmarks.json', new Blob([A.ol.toJson(tree())], { type: 'application/json' })); }
    }
  });
  A.push(el); render();
};
