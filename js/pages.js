'use strict';
/* ===== Page organizer: duplicate · reorder (drag or arrows) · rotate · delete · extract · insert images ===== */

const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
/* Add an image as a new page. mode: 'a4' | 'letter' | 'orig' */
A.addImagePage = async (out, d, sz, mode = 'a4') => {
  const by = Uint8Array.from(atob(d.split(',')[1]), (c) => c.charCodeAt(0)); const im = d.startsWith('data:image/png') ? await out.embedPng(by) : await out.embedJpg(by);
  if (mode === 'orig') return out.addPage([sz.w * 0.75, sz.h * 0.75]).drawImage(im, { x: 0, y: 0, width: sz.w * 0.75, height: sz.h * 0.75 });
  const [a, b] = PAGE_SIZES[mode] || PAGE_SIZES.a4, land = sz.w > sz.h, pw = land ? b : a, ph = land ? a : b, m = 20, sc = Math.min((pw - 2 * m) / sz.w, (ph - 2 * m) / sz.h), w = sz.w * sc, h = sz.h * sc;
  out.addPage([pw, ph]).drawImage(im, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
};

/* Build a new PDF from items: {src, rot, dup?} for pages of the source file, {img, iw, ih} for inserted images.
   Shared resources (fonts/images) are copied once and NEVER re-encoded. Links are kept and re-pointed; bookmarks are remapped (opts.tree) and written as a real PDF outline. */
/* things pdf-lib cannot carry over when pages are copied into a NEW file (only used when the in-place method is not possible) */
const lostOf = (doc) => {
  const { PDFName, PDFDict } = PDFLib, cat = doc.catalog, out = [], has = (k) => !!cat.get(PDFName.of(k));
  if (has('AcroForm')) out.push('form fields'); if (has('PageLabels')) out.push('page labels'); if (has('OCProperties')) out.push('layers'); if (has('StructTreeRoot')) out.push('accessibility tags');
  try { const nm = cat.lookup(PDFName.of('Names')); if (nm instanceof PDFDict && nm.get(PDFName.of('EmbeddedFiles'))) out.push('attached files'); } catch (e) { /* ignore */ }
  return out;
};
/* remove every object that can no longer be reached from the file's root (what a deleted page leaves behind) */
const gcDoc = (doc) => {
  const { PDFRef, PDFDict, PDFArray, PDFStream } = PDFLib, ctx = doc.context, seen = new Set(), stack = [];
  const push = (o) => { if (o) stack.push(o); };
  const t = ctx.trailerInfo; push(t.Root); push(t.Info); push(t.Encrypt);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) { if (seen.has(o.tag)) continue; seen.add(o.tag); push(ctx.lookup(o)); }
    else if (o instanceof PDFDict) o.values().forEach(push);
    else if (o instanceof PDFArray) o.asArray().forEach(push);
    else if (o instanceof PDFStream) push(o.dict);
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
  return seen;
};
/* Rearrange pages INSIDE the original file: forms, tags, page labels, layers and attachments stay. Returns null when a deleted page is still
   referenced from somewhere (then its content would stay hidden inside the file) — the caller falls back to a clean rebuild. */
const rebuildInPlace = async (bytes, items, opts) => {
  const { PDFDocument, PDFName, degrees } = PDFLib, doc = await PDFDocument.load(bytes, { updateMetadata: false }), orig = doc.getPages();
  const used = new Set(items.filter((i) => !i.img).map((i) => i.src)), removed = orig.filter((_, i) => !used.has(i));
  A.links.prepare(doc); const final = [], firstUse = new Set(); let formCopies = false;
  for (const it of items) {
    if (it.img) { await A.addImagePage(doc, it.img, { w: it.iw, h: it.ih }, 'a4'); final.push(doc.getPages()[doc.getPageCount() - 1]); continue; }
    let p; if (!it.dup && !firstUse.has(it.src)) { p = orig[it.src]; firstUse.add(it.src); } else { [p] = await doc.copyPages(doc, [it.src]); formCopies = true; }
    p.setRotation(degrees((((orig[it.src].getRotation().angle % 360) + 360) % 360 + it.rot) % 360)); final.push(p);
  }
  for (let k = doc.getPageCount() - 1; k >= 0; k--) doc.removePage(k);
  final.forEach((p) => doc.addPage(p));
  if (removed.length) { const cat = doc.catalog; cat.delete(PDFName.of('Dests')); cat.delete(PDFName.of('OpenAction')); const nm = cat.lookup(PDFName.of('Names')); if (nm && nm.delete) nm.delete(PDFName.of('Dests')); }
  const r = A.ol.remap(opts.tree || [], items, opts.dupMode || 'none'), first = new Map([...r.canon].map(([k, v]) => [k, v - 1]));
  const dropped = A.links.finalize(doc, first, (title) => { const f = A.ol.find(r.tree, title); return f && f.page; });
  if (opts.tree) A.ol.write(doc, r.tree);
  const seen = gcDoc(doc); if (removed.some((p) => seen.has(p.ref.tag))) return null;
  const lost = []; if (formCopies && doc.catalog.get(PDFName.of('AcroForm'))) lost.push('fill-in fields on duplicated pages');
  return { lost, bytes: await doc.save(), tree: r.tree, droppedLinks: dropped, droppedBookmarks: r.removed, addedBookmarks: r.added };
};
A.rebuildFull = async (bytes, items, opts = {}) => {
  try { const r = await rebuildInPlace(bytes, items, opts); if (r) return r; } catch (e) { console.warn('in-place rebuild not possible, using a clean copy', e); }
  const { PDFDocument, degrees } = PDFLib; const src = await PDFDocument.load(bytes, { updateMetadata: false }), out = await PDFDocument.create();
  const lost = lostOf(src); A.links.prepare(src);
  try { const t = src.getTitle(), au = src.getAuthor(), su = src.getSubject(); if (t) out.setTitle(t); if (au) out.setAuthor(au); if (su) out.setSubject(su); } catch (e) { /* no metadata */ }
  const pdfItems = items.filter((i) => !i.img); const copied = pdfItems.length ? await out.copyPages(src, pdfItems.map((i) => i.src)) : []; let n = 0;
  for (const it of items) {
    if (it.img) { await A.addImagePage(out, it.img, { w: it.iw, h: it.ih }, 'a4'); continue; }
    const p = copied[n++]; p.setRotation(degrees((((p.getRotation().angle % 360) + 360) % 360 + it.rot) % 360)); out.addPage(p);
  }
  const r = A.ol.remap(opts.tree || [], items, opts.dupMode || 'none'), first = new Map([...r.canon].map(([k, v]) => [k, v - 1]));
  const dropped = A.links.finalize(out, first, (title) => { const f = A.ol.find(r.tree, title); return f && f.page; });
  if (opts.tree) A.ol.write(out, r.tree);
  return { lost, bytes: await out.save(), tree: r.tree, droppedLinks: dropped, droppedBookmarks: r.removed, addedBookmarks: r.added };
};
A.rebuildPdf = async (bytes, items) => (await A.rebuildFull(bytes, items)).bytes;

/* Size warning: shows nothing unless you set a limit (Settings → File size warning) */
A.sizeGuard = async (before, after) => {
  const lim = (A.set.sizeLimitMB || 0) * 1048576;
  if (lim && after > lim) return A.confirm(`The new file is ${fmtSize(after)} — over your limit of ${A.set.sizeLimitMB} MB${before ? ` (it was ${fmtSize(before)})` : ''}. Save anyway?`, 'Save anyway');
  return true;
};
/* Save choice: new file (original untouched) / replace / download. Shows the size before → after. */
A.saveChoice = async (o) => {
  const { rec, blob, suffix, V, page } = o, before = o.before || (rec && rec.size) || 0;
  const diff = before ? ` (${blob.size >= before ? '+' : '−'}${fmtSize(Math.abs(blob.size - before))})` : '';
  const k = await A.sheet(`Save result — ${before ? fmtSize(before) + ' → ' : ''}${fmtSize(blob.size)}${diff}`, [rec && { k: 'copy', label: 'Save as a new file (original stays untouched)', icon: 'copy' }, rec && !rec.enc && !(o.lost && o.lost.length) && { k: 'rep', label: 'Replace the current file', icon: 'check' }, { k: 'dl', label: 'Download', icon: 'download' }]);
  if (!k) return false; if (!(await A.sizeGuard(before, blob.size))) return false;
  if (k === 'dl') { A.download(rec ? baseOf(rec.name) + suffix : 'file.pdf', blob); return true; }
  if (k === 'copy') {
    const nr = await A.saveBlob(baseOf(rec.name) + suffix, blob, rec.dev ? null : rec.folder);
    nr.tree = A.ol.clone(o.tree || rec.tree || []); nr.treeDirty = !!(rec.treeDirty && !o.treeSaved); await A.persist(nr);
    if (V && A.V === V) { await V.switchTo(nr, blob, page); A.toast(`Saved as “${nr.name}” — you are now viewing the copy`, 3600); } else A.toast('Saved as a new file'); return true;
  }
  try { await A.updateBlob(rec, blob); } catch (e) { A.toast('Could not write to the file: ' + e.message, 4000); return false; }
  if (o.tree) rec.tree = o.tree; if (o.treeSaved) rec.treeDirty = false; await A.persist(rec);
  if (V && A.V === V) { V.rfHtml = null; V.ann = {}; V.undo = []; V.redo = []; V.dirty = false; V.sel = null; await V.open(blob, page || V.cur); }
  A.toast('File replaced'); return true;
};

/* "1-5, 8 6-7" → [{label, pages:[0-based…]}] in the order typed */
A.parseRanges = (text, n) => {
  const t = String(text).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776).replace(/[–—−ـ]/g, '-').replace(/\s+(to|الى|إلى)\s+/gi, '-').replace(/\s*-\s*/g, '-').replace(/[،؛;]/g, ',');
  const groups = [];
  for (const tok of t.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(tok); if (!m) return { error: `“${tok}” is not a page number or a range` };
    const a = +m[1], b = m[2] ? +m[2] : a; if (a < 1 || a > n) return { error: `Page ${a} is outside 1–${n}` }; if (b < 1 || b > n) return { error: `Page ${b} is outside 1–${n}` };
    const pages = []; if (a <= b) for (let i = a; i <= b; i++) pages.push(i - 1); else for (let i = a; i >= b; i--) pages.push(i - 1);
    groups.push({ label: a === b ? String(a) : `${a}-${b}`, pages });
  }
  return groups.length ? { groups } : { error: '' };
};
/* {0,1,2,6} → "1-3, 7" */
A.rangeText = (idx) => { const s = [...idx].sort((a, b) => a - b), out = []; for (let i = 0; i < s.length;) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(j > i ? `${s[i] + 1}-${s[j] + 1}` : `${s[i] + 1}`); i = j + 1; } return out.join(', '); };
/* ask for page ranges. mode 'one' = all pages into one file, 'sep' = every range becomes its own file */
A.rangeDlg = async ({ title, n, init = '', mode = 'one', both = true, ok = 'OK' }) => {
  for (;;) {
    let m = mode;
    const r = await A.modal({
      title, body: `<div style="color:var(--tx2);font-size:13px;line-height:1.7">Type page numbers or ranges, separated by a comma or a space. Example: <b dir="ltr">1-5, 8 6-7</b><br>The file has <b>${n}</b> page${n === 1 ? '' : 's'}.</div>
      <input id="rg" dir="ltr" inputmode="text" autocomplete="off" placeholder="1-5, 8, 6-7" value="${esc(init)}" style="margin-top:10px">
      ${both ? `<label class="lbl">Result</label><div class="seg" id="rgm"><button data-m="one" class="${m === 'one' ? 'on' : ''}">One file</button><button data-m="sep" class="${m === 'sep' ? 'on' : ''}">A separate file for each range</button></div>` : ''}
      <div class="rngp" id="rgp"></div>`,
      actions: [{ k: 'c', label: 'Cancel' }, { k: 'ok', label: ok, p: 1 }],
      onOpen: (o) => {
        const inp = $('#rg', o), pv = $('#rgp', o), upd = () => {
          const p = A.parseRanges(inp.value, n); if (p.error !== undefined) { pv.innerHTML = p.error ? `<span style="color:var(--danger)">${esc(p.error)}</span>` : ''; return; }
          const tot = p.groups.reduce((s, g) => s + g.pages.length, 0), pl = (k) => `${k} page${k === 1 ? '' : 's'}`;
          pv.innerHTML = m === 'sep' ? `→ <b>${p.groups.length} file${p.groups.length === 1 ? '' : 's'}</b>: ${p.groups.map((g) => `${g.label} (${pl(g.pages.length)})`).join(' · ')}` : `→ <b>1 file</b> with ${pl(tot)}`;
        };
        inp.oninput = upd; upd(); setTimeout(() => inp.focus(), 60);
        const sg = $('#rgm', o); if (sg) sg.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; m = b.dataset.m; $$('#rgm button', o).forEach((x) => x.classList.toggle('on', x === b)); upd(); };
      },
      collect: (o) => ({ text: $('#rg', o).value, mode: m }),
    });
    if (r.k !== 'ok') return null; const p = A.parseRanges(r.v.text, n);
    if (p.error !== undefined) { A.toast(p.error || 'Type the pages you want', 3200); init = r.v.text; mode = r.v.mode; continue; }
    return { groups: p.groups, mode: r.v.mode };
  }
};
/* Press a round tick (or press-and-hold / drag on the page itself when bodyToo) and slide across pages to select or un-select many. Works with mouse and finger. */
A.paintSelect = (grid, o) => {
  let P = null, until = 0, timer = null;
  const tileAt = (x, y) => { const e = document.elementFromPoint(x, y), t = e && e.closest && e.closest(o.tile); return t && grid.contains(t) ? t : null; };
  const hit = (t) => { if (!t) return; const id = o.idOf(t); if (P.seen.has(id)) return; P.seen.add(id); o.setSel(id, P.on, t); };
  const start = (t, e) => { P.active = true; hit(t); until = performance.now() + 600; if (navigator.vibrate) navigator.vibrate(10); P.iv = setInterval(() => { if (!P) return; const r = o.scroller.getBoundingClientRect(); if (P.y < r.top + 60) o.scroller.scrollTop -= 18; else if (P.y > r.bottom - 110) o.scroller.scrollTop += 18; hit(tileAt(P.x, P.y)); }, 40); };
  grid.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return; const viaTick = !!e.target.closest(o.handle), t = e.target.closest(o.tile); if (!t || (!viaTick && !o.bodyToo)) return;
    P = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, on: !o.isSel(o.idOf(t)), seen: new Set(), active: false, t, mouse: e.pointerType === 'mouse' };
    if (viaTick) start(t, e); else if (!P.mouse) timer = setTimeout(() => P && !P.active && start(P.t, e), 280);
  });
  const mv = (e) => { if (!P || e.pointerId !== P.id) return; P.x = e.clientX; P.y = e.clientY; if (!P.active) { const d = Math.hypot(P.x - P.sx, P.y - P.sy); if (P.mouse && d > 4) start(P.t, e); else if (!P.mouse && d > 10) { clearTimeout(timer); P = null; } return; } hit(tileAt(P.x, P.y)); };
  const up = (e) => { if (!P || e.pointerId !== P.id) return; clearTimeout(timer); clearInterval(P.iv); if (P.active) until = performance.now() + 400; P = null; };
  grid.addEventListener('touchmove', (e) => { if (P && P.active) e.preventDefault(); }, { passive: false });
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  return { recent: () => performance.now() < until, destroy: () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); clearInterval(P && P.iv); } };
};

/* Duplicate dialog */
A.dupDlg = async (what) => {
  let where = 'after';
  const r = await A.modal({
    title: 'Duplicate pages', body: `<div style="line-height:1.7;color:var(--tx2);margin-bottom:4px">${esc(what)}</div>
    <label class="lbl">Copies of each page</label><div style="display:flex;align-items:center;gap:10px"><button class="btn" id="dm" style="flex:none;min-width:50px">−</button><input id="dn" type="number" min="1" max="50" value="1" style="text-align:center"><button class="btn" id="dp" style="flex:none;min-width:50px">+</button></div>
    <label class="lbl">Place copies</label><div class="seg" id="dw"><button data-w="after" class="on">After the original</button><button data-w="end">At the end</button></div>`,
    actions: [{ k: 'c', label: 'Cancel' }, { k: 'ok', label: 'Duplicate', p: 1 }],
    onOpen: (o) => { const n = $('#dn', o); $('#dm', o).onclick = () => (n.value = Math.max(1, +n.value - 1)); $('#dp', o).onclick = () => (n.value = Math.min(50, +n.value + 1)); $('#dw', o).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; where = b.dataset.w; $$('#dw button', o).forEach((x) => x.classList.toggle('on', x === b)); }; },
    collect: (o) => ({ n: clamp(parseInt($('#dn', o).value) || 1, 1, 50), where }),
  });
  return r.k === 'ok' ? r.v : null;
};
A.applyDup = (items, selIds, n, where) => {
  const out = [], tail = [];
  for (const it of items) { out.push(it); if (selIds.has(it.id)) for (let c = 0; c < n; c++) { const cp = { ...it, id: uid(), dup: true }; (where === 'after' ? out : tail).push(cp); } }
  return out.concat(tail);
};

/* ======================= Organizer screen ======================= */
A.pageManager = async (rec, blob, V) => {
  const bytes = new Uint8Array(await blob.arrayBuffer()); let pdf;
  try { pdf = await A.loadPdfJs(blob); } catch (e) { return A.toast('Could not open this file (it may be password protected)'); }
  const tree = A.ol.clone(A.ol.sync(rec, await A.ol.fromPdfjs(pdf)));
  let items = Array.from({ length: pdf.numPages }, (_, i) => ({ id: uid(), src: i, rot: 0 })); const sel = new Set(); let hist = [], dirty = false, supClick = false; const imgTh = {};
  const el = document.createElement('div'); el.className = 'screen';
  el.innerHTML = `<header class="top"><button class="ib" data-m="back">${A.ic('back')}</button><div class="ttl" style="font-size:18px">Organize <small id="cnt" style="color:var(--tx2);font-weight:500"></small></div><button class="ib" data-m="undo">${A.ic('undo')}</button><button class="ib" data-m="all" title="Select all">${A.ic('selall')}</button><button class="chip" data-m="split" style="flex:none;margin:0 2px;color:var(--pri);font-weight:600">Split</button><button class="ib" data-m="apply" style="color:var(--pri)">${A.ic('check')}</button></header>
  <div class="sbody" style="padding:0 10px"><div class="pgrid"></div></div>
  <footer class="hud" style="position:fixed"><div class="tools">
    <button data-m="all" id="allb">${A.ic('selall')}<span>Select all</span></button><button data-m="dup" style="color:#34a86b">${A.ic('dup')}Duplicate</button><button data-m="rot">${A.ic('rotR')}Rotate</button><button data-m="del">${A.ic('trash')}Delete</button>
    <button data-m="img">${A.ic('image')}Insert image</button><button data-m="ext">${A.ic('file')}Extract</button><button data-m="up">${A.ic('chL')}Earlier</button><button data-m="down">${A.ic('chR')}Later</button></div></footer>`;
  const grid = $('.pgrid', el), body = $('.sbody', el), thumb = A.thumbCache(pdf);
  const io = new IntersectionObserver((es) => es.forEach(async (e) => { if (!e.isIntersecting) return; const cv = e.target; io.unobserve(cv); A.paintThumb(cv, await thumb(+cv.dataset.src)); }), { root: body, rootMargin: '300px' });
  const imgCanvas = async (it) => { if (imgTh[it.id]) return imgTh[it.id]; const im = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = it.img; }); const s = 150 / Math.max(im.width, im.height), c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return (imgTh[it.id] = c); };
  const draw = () => {
    $('#cnt', el).textContent = `(${items.length})`; $('#allb span', el).textContent = sel.size && sel.size === items.length ? 'Deselect all' : 'Select all';
    grid.innerHTML = items.map((it, n) => `<div class="pt ${sel.has(it.id) ? 'sel' : ''}" data-id="${it.id}"><canvas data-src="${it.src ?? -1}" data-i="${it.id}" style="transform:rotate(${it.rot}deg)"></canvas><span class="n">${n + 1}</span>${it.dup ? '<span class="tg">Copy</span>' : ''}${it.img ? '<span class="tg" style="background:#8b5cf6">Image</span>' : ''}<span class="ck"><i>${A.ic('check')}</i></span></div>`).join('');
    $$('canvas', grid).forEach(async (c) => { const it = items.find((x) => x.id === c.dataset.i); if (it.img) A.paintThumb(c, await imgCanvas(it)); else io.observe(c); });
  };
  const push = () => { hist.push(items.map((i) => ({ ...i }))); if (hist.length > 40) hist.shift(); dirty = true; };
  const need = () => { if (!sel.size) { A.toast('Select at least one page first'); return false; } return true; };

  /* --- drag to move (long-press a page, or a selected group) --- */
  let drag = null, drag_mv, drag_up, drag_cn; const ghostOf = (t, n) => { const g = document.createElement('div'); g.className = 'ghost'; const c = $('canvas', t).cloneNode(); c.getContext('2d').drawImage($('canvas', t), 0, 0); c.style.transform = ''; g.appendChild(c); if (n > 1) g.insertAdjacentHTML('beforeend', `<b>${n}</b>`); document.body.appendChild(g); return g; };
  grid.addEventListener('contextmenu', (e) => e.preventDefault());
  grid.addEventListener('touchmove', (e) => { if (drag && drag.active) e.preventDefault(); }, { passive: false });
  const startDrag = () => {
    if (!drag || drag.active) return; const t = drag.t, id = t.dataset.id; const grp = sel.has(id) ? items.filter((i) => sel.has(i.id)).map((i) => i.id) : [id]; drag.active = true; drag.group = new Set(grp);
    drag.ghost = ghostOf(t, grp.length); drag.mark = document.createElement('div'); drag.mark.className = 'ins'; grid.appendChild(drag.mark); $$('.pt', grid).forEach((p) => p.classList.toggle('ghosted', drag.group.has(p.dataset.id)));
    if (navigator.vibrate) navigator.vibrate(15); place(drag.x, drag.y);
  };
  grid.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('.pt'); if (!t || e.button > 0 || e.target.closest('.ck')) return; drag = { t, x: e.clientX, y: e.clientY, active: false, id: e.pointerId, mouse: e.pointerType === 'mouse' };
    if (!drag.mouse) drag.timer = setTimeout(startDrag, 320); /* touch: press and hold — mouse: just press and drag */
  });
  const place = (cx, cy) => {
    drag.ghost.style.left = cx + 'px'; drag.ghost.style.top = cy + 'px'; const tiles = $$('.pt:not(.ghosted)', grid); if (!tiles.length) return; let best = null, bd = 1e9;
    tiles.forEach((p) => { const r = p.getBoundingClientRect(), d = Math.hypot(cx - (r.left + r.width / 2), cy - (r.top + r.height / 2)); if (d < bd) { bd = d; best = p; } });
    const r = best.getBoundingClientRect(), gr = grid.getBoundingClientRect(), after = cx > r.left + r.width / 2; drag.target = { id: best.dataset.id, after };
    Object.assign(drag.mark.style, { left: (after ? r.right + 3 : r.left - 6) - gr.left + 'px', top: r.top - gr.top + 'px', height: r.height + 'px' });
    const sb = body.getBoundingClientRect(); if (cy < sb.top + 70) body.scrollTop -= 14; else if (cy > sb.bottom - 120) body.scrollTop += 14;
  };
  document.addEventListener('pointermove', (drag_mv = (e) => { if (!drag || e.pointerId !== drag.id) return; if (!drag.active) { const mv = Math.hypot(e.clientX - drag.x, e.clientY - drag.y); if (drag.mouse) { if (mv > 4) { drag.x = e.clientX; drag.y = e.clientY; startDrag(); } return; } if (mv > 10) { clearTimeout(drag.timer); drag = null; } return; } place(e.clientX, e.clientY); }));
  const endDrag = (e, cancel) => {
    if (!drag || e.pointerId !== drag.id) return; clearTimeout(drag.timer); const d = drag; drag = null; if (!d.active) return;
    d.ghost.remove(); d.mark.remove(); supClick = true; setTimeout(() => (supClick = false), 60);
    if (!cancel && d.target) { push(); const grp = items.filter((i) => d.group.has(i.id)), rest = items.filter((i) => !d.group.has(i.id)); let idx = rest.findIndex((i) => i.id === d.target.id); if (d.target.after) idx++; items = [...rest.slice(0, idx), ...grp, ...rest.slice(idx)]; }
    draw();
  };
  document.addEventListener('pointerup', (drag_up = (e) => endDrag(e, false))); document.addEventListener('pointercancel', (drag_cn = (e) => endDrag(e, true)));

  const allLbl = () => { $('#allb span', el).textContent = sel.size && sel.size === items.length ? 'Deselect all' : 'Select all'; };
  const ps = A.paintSelect(grid, { tile: '.pt', handle: '.ck', scroller: body, idOf: (t) => t.dataset.id, isSel: (id) => sel.has(id), setSel: (id, on, t) => { on ? sel.add(id) : sel.delete(id); t.classList.toggle('sel', on); allLbl(); } });
  const doRanges = async (kind) => {
    const init = sel.size ? A.rangeText(new Set(items.map((it, i) => (sel.has(it.id) ? i : -1)).filter((i) => i >= 0))) : '';
    const r = await A.rangeDlg({ title: kind === 'split' ? 'Split into files' : 'Extract pages', n: items.length, init, mode: kind === 'split' ? 'sep' : 'one', ok: kind === 'split' ? 'Split' : 'Extract' }); if (!r) return;
    const bz = A.busy(r.mode === 'sep' ? 'Splitting…' : 'Extracting pages…');
    try {
      const build = async (pages) => A.rebuildFull(bytes, pages.map((i) => ({ ...items[i] })), { tree });
      if (r.mode === 'sep') { let n = 0; for (const [k, g] of r.groups.entries()) { bz.set(`${g.label} (${k + 1}/${r.groups.length})`, k / r.groups.length); const x = await build(g.pages); await A.saveBlob(`${baseOf(rec.name)}-p${g.label}.pdf`, new Blob([x.bytes], { type: 'application/pdf' })); n++; } bz.done(); A.toast(`${n} file${n === 1 ? '' : 's'} saved to My Files`, 3200); }
      else { const x = await build(r.groups.flatMap((g) => g.pages)); bz.done(); if (x.lost.length) A.toast(`Note: ${x.lost.join(', ')} are not kept in extracted pages`, 4500); await A.deliver(baseOf(rec.name) + '-extract.pdf', new Blob([x.bytes], { type: 'application/pdf' })); }
    } catch (err) { bz.done(); console.error(err); A.toast('Could not create the file'); }
  };
  el.addEventListener('click', async (e) => {
    if (supClick || ps.recent()) return; const tile = e.target.closest('.pt'); if (tile) { const id = tile.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id); tile.classList.toggle('sel'); allLbl(); return; }
    const b = e.target.closest('[data-m]'); if (!b) return; const a = b.dataset.m;
    if (a === 'back') A.pop();
    else if (a === 'all') { if (sel.size === items.length) sel.clear(); else items.forEach((i) => sel.add(i.id)); draw(); }
    else if (a === 'split') await doRanges('split');
    else if (a === 'undo') { if (hist.length) { items = hist.pop(); draw(); } }
    else if (a === 'rot') { if (!need()) return; push(); items.forEach((i) => sel.has(i.id) && (i.rot = (i.rot + 90) % 360)); draw(); }
    else if (a === 'del') { if (!need()) return; if (sel.size >= items.length) return A.toast('You cannot delete every page'); push(); items = items.filter((i) => !sel.has(i.id)); sel.clear(); draw(); }
    else if (a === 'up' || a === 'down') {
      if (!need()) return; push(); const n = items.length;
      if (a === 'up') { for (let i = 1; i < n; i++) if (sel.has(items[i].id) && !sel.has(items[i - 1].id)) [items[i - 1], items[i]] = [items[i], items[i - 1]]; } else for (let i = n - 2; i >= 0; i--) if (sel.has(items[i].id) && !sel.has(items[i + 1].id)) [items[i + 1], items[i]] = [items[i], items[i + 1]];
      draw();
    }
    else if (a === 'dup') {
      if (!need()) return; const d = await A.dupDlg(`${sel.size} selected page(s) will be duplicated`); if (!d) return; push();
      const before = new Set(items.map((i) => i.id)); items = A.applyDup(items, new Set(sel), d.n, d.where); sel.clear(); items.forEach((i) => !before.has(i.id) && sel.add(i.id)); draw(); A.toast(`${sel.size} copies added`);
    }
    else if (a === 'img') {
      const fs = await A.pickFiles('image/*', true); if (!fs.length) return; const bz = A.busy('Adding images…'); const add = [];
      for (const f of fs) { const d = await A.shrink(f, 2200); if (!d) continue; const sz = await A.imgSize(d); add.push({ id: uid(), img: d, iw: sz.w, ih: sz.h, rot: 0 }); } bz.done(); if (!add.length) return;
      push(); let at = items.length; items.forEach((it, i) => sel.has(it.id) && (at = i + 1)); items.splice(at, 0, ...add); draw(); A.toast(`${add.length} image page(s) inserted`);
    }
    else if (a === 'ext') {
      if (!sel.size) return doRanges('extract'); const bz = A.busy('Extracting pages…');
      try { const r = await A.rebuildFull(bytes, items.filter((i) => sel.has(i.id)), { tree }); bz.done(); if (r.lost.length) A.toast(`Note: ${r.lost.join(', ')} are not kept in extracted pages`, 4500); await A.deliver(baseOf(rec.name) + '-extract.pdf', new Blob([r.bytes], { type: 'application/pdf' })); } catch (err) { bz.done(); console.error(err); A.toast('Extraction failed'); }
    }
    else if (a === 'apply') {
      if (!dirty) { if (sel.size === items.length) sel.clear(); else items.forEach((i) => sel.add(i.id)); draw(); return A.toast(sel.size ? 'All pages selected' : 'Selection cleared', 1600); }
      const dupMode = items.some((i) => i.dup) && A.ol.count(tree) ? await A.ol.dupDlg() : 'none'; const bz = A.busy('Building file…');
      try {
        const r = await A.rebuildFull(bytes, items, { tree, dupMode }); bz.done(); if (r.lost.length && !(await A.confirm(`This PDF has ${r.lost.join(', ')} that cannot be kept when pages are rearranged. Save the result as a new file anyway? (Your original stays untouched.)`, 'Continue'))) return; const out = new Blob([r.bytes], { type: 'application/pdf' });
        const ok = await A.saveChoice({ rec, blob: out, suffix: '-organized.pdf', V, before: bytes.length, tree: r.tree, treeSaved: true, lost: r.lost });
        if (ok) { dirty = false; const m = []; if (r.droppedLinks) m.push(`${r.droppedLinks} link(s) to deleted pages removed`); if (r.droppedBookmarks) m.push(`${r.droppedBookmarks} bookmark(s) of deleted pages removed`); if (r.addedBookmarks) m.push(`${r.addedBookmarks} bookmark(s) added for copies`); A.pop(); if (m.length) A.toast(m.join(' · '), 5200); }
      } catch (err) { bz.done(); console.error(err); A.toast('Could not build the file'); }
    }
  });
  A.push(el, () => { ps.destroy(); io.disconnect(); document.removeEventListener('pointermove', drag_mv); document.removeEventListener('pointerup', drag_up); document.removeEventListener('pointercancel', drag_cn); pdf.destroy(); }, async () => !dirty || A.confirm('Discard your changes?', 'Discard', true)); draw();
};
