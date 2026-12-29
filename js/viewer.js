'use strict';
/* ===== Document viewer ===== */

A.openFile = async (id, o = {}) => {
  const rec = A.lib.rec(id); if (!rec) return; let blob;
  try { blob = await A.getBlob(rec); } catch (e) { return A.toast('Access to this file was lost — open Files → Device and allow access', 3600); }
  if (rec.enc) { const pw = await A.prompt('This file is locked — enter the password', '', { type: 'password' }); if (pw == null) return; try { blob = await A.crypto.dec(rec, pw); } catch (e) { return A.toast('Wrong password'); } }
  rec.opened = Date.now(); A.persist(rec).catch(() => {});
  if (rec.ext === 'pdf') return A.viewPdf(rec, blob, o);
  return A.viewDoc(rec, blob);
};

/* Extract paragraphs from a page (used by Text view and PDF to Word) */
A.pageParas = async (pdf, n) => {
  const page = await pdf.getPage(n); const tc = await page.getTextContent(); const lines = []; let cur = null;
  for (const it of tc.items) {
    if (it.str === undefined) continue;
    const y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || it.height || 10;
    if (!cur || Math.abs(y - cur.y) > h * 0.5) { cur = { y, h, t: '', endX: null }; lines.push(cur); }
    const gap = cur.endX == null ? 0 : x - cur.endX;
    if (cur.t && !cur.t.endsWith(' ') && !it.str.startsWith(' ') && gap > h * 0.12) cur.t += ' ';
    cur.t += it.str; cur.endX = x + it.width; cur.h = Math.max(cur.h, h); if (it.hasEOL) cur = null;
  }
  const ls = lines.filter((l) => l.t.trim()); if (!ls.length) return [];
  const hs = ls.map((l) => l.h).sort((a, b) => a - b); const med = hs[Math.floor(hs.length / 2)]; const paras = []; let prev = null;
  for (const l of ls) {
    const gap = prev ? prev.y - l.y : 0;
    if (!prev || gap < 0 || gap > prev.h * 1.7 || Math.abs(l.h - prev.h) > 1.5) paras.push({ t: l.t.trim(), h: l.h, head: l.h > med * 1.25 }); else paras[paras.length - 1].t += ' ' + l.t.trim();
    prev = l;
  }
  return paras;
};

A.printPdfDoc = async (pdf) => {
  if (pdf.numPages > 120 && !(await A.confirm(`This file has ${pdf.numPages} pages. Printing all of them may be slow on this device. Continue?`, 'Print'))) return;
  const b = A.busy('Preparing to print…'); const urls = [];
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      b.set(`Page ${i} of ${pdf.numPages}`, i / pdf.numPages); const p = await pdf.getPage(i), vp = p.getViewport({ scale: 1.4 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: x, viewport: vp }).promise;
      urls.push(URL.createObjectURL(await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)))); c.width = c.height = 0;
    }
  } finally { b.done(); }
  A.printImages(urls);
};
A.loadPdfJs = async (blob, pw) => pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), password: pw, ...A.PDFOPTS }).promise;
A.printPdfBlob = async (blob) => A.printPdfDoc(await A.loadPdfJs(blob));

/* ---------- Non-PDF documents ---------- */
A.viewDoc = async (rec, blob) => {
  const el = document.createElement('div'); el.className = 'screen';
  el.innerHTML = `<header class="top"><button class="ib" data-x="back">${A.ic('back')}</button><div class="ttl" style="font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(rec.name)}</div><button class="ib" data-x="minus" style="font-weight:800">A-</button><button class="ib" data-x="plus" style="font-weight:800">A+</button></header><div class="sbody"></div>`;
  const body = $('.sbody', el); let fs = 16; const b = A.busy('Opening file…');
  try {
    const ab = await blob.arrayBuffer(); const e = rec.ext; let html = '';
    if (e === 'docx') { const r = await mammoth.convertToHtml({ arrayBuffer: ab }); html = `<div class="doc-html" dir="auto">${A.cleanHtml(r.value)}</div>`; }
    else if (['xlsx', 'xls', 'csv'].includes(e)) {
      if (ab.byteLength > 15e6) throw new Error('Spreadsheet too large to preview (15 MB limit)'); const wb = XLSX.read(ab, { type: 'array' }); const tabs = wb.SheetNames;
      body.innerHTML = `<div class="stabs">${tabs.map((n, i) => `<button class="chip ${i ? '' : 'on'}" data-s="${i}">${esc(n)}</button>`).join('')}</div><div class="doc-html" id="sh" dir="auto"></div>`;
      const show = (i) => { $('#sh', el).innerHTML = A.cleanHtml(XLSX.utils.sheet_to_html(wb.Sheets[tabs[i]], { header: '', footer: '' })); $$('[data-s]', el).forEach((c) => c.classList.toggle('on', +c.dataset.s === i)); };
      show(0); $$('[data-s]', el).forEach((c) => (c.onclick = () => show(+c.dataset.s))); html = null;
    } else if (e === 'pptx') {
      const z = await JSZip.loadAsync(ab); const names = Object.keys(z.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, c) => parseInt(a.match(/\d+/)) - parseInt(c.match(/\d+/))); const parts = [];
      for (const [i, n] of names.entries()) {
        const xml = await z.files[n].async('string'); const ps = [...xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)].map((m) => [...m[1].matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((t) => A.xmlDecode(t[1])).join('')).filter(Boolean);
        parts.push(`<div class="doc-html" style="margin-bottom:12px" dir="auto"><b style="color:var(--pri)">Slide ${i + 1}</b>${ps.map((p) => `<p>${esc(p)}</p>`).join('') || '<p style="color:var(--tx2)">No text</p>'}</div>`);
      }
      html = parts.join('') + '<div class="empty" style="padding:10px">Text only is shown for slides</div>';
    } else if (e === 'txt' || e === 'md') {
      let t = new TextDecoder('utf-8').decode(ab); if (t.includes('\uFFFD')) t = new TextDecoder('windows-1256').decode(ab);
      html = `<div class="doc-html" dir="auto" style="white-space:pre-wrap">${esc(t)}</div>`;
    } else { b.done(); return A.toast(`Old .${e} files can't be previewed — convert to ${e === 'doc' ? 'docx' : 'pptx'} first`); }
    if (html !== null) body.innerHTML = html;
  } catch (err) { b.done(); console.error(err); return A.toast('Could not open this file'); }
  b.done();
  el.addEventListener('click', (ev) => { const x = ev.target.closest('[data-x]'); if (!x) return; if (x.dataset.x === 'back') A.pop(); else { fs = clamp(fs + (x.dataset.x === 'plus' ? 2 : -2), 10, 34); body.style.fontSize = fs + 'px'; } });
  A.push(el);
};

/* ======================= PDF viewer ======================= */
A.viewPdf = async (rec, blob, o = {}) => {
  const V = (A.V = { rec, blob, zoom: 1, dir: A.set.dir, snap: A.set.snap, rev: A.set.rev, spread: false, cover: A.set.cover, rot: 0, cur: 1, edit: false, ann: {}, tasks: {}, texts: {}, hits: [], hi: -1, els: [], sz: [], vps: [], protectedDoc: false });
  const el = (V.el = document.createElement('div')); el.className = 'screen viewer';
  el.innerHTML = `
  <header class="top vtop"><button class="ib" data-v="back">${A.ic('back')}</button><div class="ttl">${esc(rec.name)}</div>
    <button class="ib" data-v="save" hidden>${A.ic('check')}</button><button class="ib" data-v="zoom">${A.ic('zoom')}</button><button class="ib" data-v="search">${A.ic('search')}</button><button class="ib" data-v="more">${A.ic('more')}</button></header>
  <div class="vsearch" hidden><input placeholder="Search in file…" dir="auto"><span>0/0</span><button class="ib" data-v="sprev">${A.ic('chL')}</button><button class="ib" data-v="snext">${A.ic('chR')}</button><button class="ib" data-v="sclose">${A.ic('x')}</button></div>
  <div class="vscroll" dir="ltr"><div class="vpages"></div></div>
  <div class="reflow" hidden></div><div class="eyec" hidden></div><button class="vbadge" data-v="goto">1 / 1</button>
  <div class="zbar" hidden><span>${A.ic('zoom')}</span><input type="range" min="50" max="500" value="100"><b>100%</b><button class="ib" data-v="zclose">${A.ic('x')}</button></div>
  <div class="selbar" hidden><button data-v="selEdit">${A.ic('edit')}Edit</button><button data-v="selRL" title="Tilt left"><span style="display:inline-flex;transform:scaleX(-1)">${A.ic('rotR')}</span>15°</button><button data-v="selRR" title="Tilt right">${A.ic('rotR')}15°</button><button data-v="selR0" title="Straighten">0°</button><button data-v="selDel" style="color:#ff8a8a">${A.ic('trash')}Delete</button><button data-v="selDone">${A.ic('check')}Done</button></div>
  <footer class="vbot">
    <button data-v="tools">${A.ic('tools')}Tools</button><button data-v="organize">${A.ic('pages')}Organize</button><button data-v="two">${A.ic('two')}Two Pages</button><button data-v="edit">${A.ic('edit')}Edit</button><button data-v="view">${A.ic('eye')}View</button></footer>
  <footer class="hud" hidden></footer>`;
  V.sc = $('.vscroll', el); V.vp = $('.vpages', el); V.sc.style.touchAction = 'pan-x pan-y';

  /* --- opening --- */
  V.measure = async (prog) => {
    V.vps = []; V.sz = [];
    for (let s = 1; s <= V.N; s += 24) {
      const ps = await Promise.all(Array.from({ length: Math.min(24, V.N - s + 1) }, (_, k) => V.pdf.getPage(s + k)));
      ps.forEach((p) => { const vp = p.getViewport({ scale: 1, rotation: (p.rotate + V.rot) % 360 }); V.vps.push(vp); V.sz.push({ w: vp.width, h: vp.height }); }); prog && prog(Math.min(1, (s + 23) / V.N)); await sleep(0);
    }
  };
  V.open = async (bl, page) => {
    const bytes = new Uint8Array(await bl.arrayBuffer());
    const task = pdfjsLib.getDocument({ data: bytes.slice(), ...A.PDFOPTS });
    task.onPassword = (cb, reason) => { V.protectedDoc = true; A.prompt(reason === 2 ? 'Wrong password, try again' : 'This file is password protected', '', { type: 'password' }).then((pw) => { if (pw == null) task.destroy(); else { V.pw = pw; cb(pw); } }); };
    const b = A.busy('Opening file…'); let pdf;
    try { pdf = await task.promise; } catch (e) { b.done(); if (!V.protectedDoc) { console.error(e); A.toast('Could not open this file'); } return false; }
    if (V.pdf) V.pdf.destroy();
    V.pdf = pdf; V.bytes = bytes; V.blob = bl; V.N = pdf.numPages; if (rec && rec.pages !== V.N && !V.protectedDoc) { rec.pages = V.N; A.persist(rec).catch(() => {}); } V.texts = {}; V.hits = []; V.tasks = {}; V.linkData = {}; V.scan = null; await V.loadTree();
    b.set('Preparing pages…', 0.3); await V.measure((k) => b.set(`Preparing pages… ${Math.round(k * 100)}%`, 0.3 + 0.7 * k));
    V.els = []; for (let i = 0; i < V.N; i++) { const d = document.createElement('div'); d.className = 'pg'; d.dataset.i = i; V.els.push(d); }
    b.done(); V.relayout(page || 1); return true;
  };
  V.arrange = () => {
    V.vp.innerHTML = ''; let groups;
    if (V.spread && V.N > 1) { groups = []; let i0 = 0; if (V.cover) { groups.push([0]); i0 = 1; } for (let i = i0; i < V.N; i += 2) groups.push(i + 1 < V.N ? [i, i + 1] : [i]); } else groups = V.els.map((_, i) => [i]);
    V.groups = groups; const nodes = groups.map((g) => { if (!V.spread) return V.els[g[0]]; const s = document.createElement('div'); s.className = 'spread'; (V.rev && g.length > 1 ? [...g].reverse() : g).forEach((i) => s.appendChild(V.els[i])); return s; });
    if (V.rev && V.dir === 'h') nodes.reverse(); nodes.forEach((n) => V.vp.appendChild(n));
    V.sc.classList.toggle('h', V.dir === 'h'); V.applySnap();
  };
  V.applySnap = () => { const fit = V.zoom <= 1.08; V.sc.classList.toggle('snapx', V.snap && V.dir === 'h' && fit); V.sc.classList.toggle('snapy', V.snap && V.dir === 'v' && fit); };
  V.relayout = (page) => { const p = page || V.cur; V.arrange(); V.layout(); V.go(p); setTimeout(V.vis, 40); };
  V.fit = () => { const cw = V.sc.clientWidth - 24, ch = V.sc.clientHeight - 150, s = V.sz[0], byW = cw / (V.spread ? s.w * 2 + 2 : s.w); return V.snap || V.dir === 'h' ? Math.min(byW, ch / s.h) : byW; };
  V.key = () => V.s.toFixed(3) + 'r' + V.rot;
  V.layout = () => {
    V.s = V.fit() * V.zoom;
    V.els.forEach((pg, i) => { pg.style.width = V.sz[i].w * V.s + 'px'; pg.style.height = V.sz[i].h * V.s + 'px'; if (pg.dataset.r && pg.dataset.r !== V.key()) { pg.dataset.r = ''; $$('canvas.pc, .textLayer, .linkLayer', pg).forEach((c) => c.remove()); V.tasks[i] && V.tasks[i].cancel(); } });
  };
  V.render = async (i) => {
    const pg = V.els[i], key = V.key(); if (pg.dataset.r === key) return; pg.dataset.r = key; const pdf = V.pdf; let page;
    try { page = await pdf.getPage(i + 1); } catch (e) { return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2); let k = V.s * dpr; if (V.sz[i].w * V.sz[i].h * k * k > 14e6) k = Math.sqrt(14e6 / (V.sz[i].w * V.sz[i].h));
    const vp = page.getViewport({ scale: k, rotation: (page.rotate + V.rot) % 360 }); const c = document.createElement('canvas'); c.className = 'pc'; c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    V.tasks[i] && V.tasks[i].cancel(); const t = page.render({ canvasContext: c.getContext('2d'), viewport: vp }); V.tasks[i] = t;
    try { await t.promise; } catch (e) { if (pg.dataset.r === key) pg.dataset.r = ''; return; }
    if (pdf !== V.pdf || pg.dataset.r !== key) return; const old = $('canvas.pc', pg); pg.insertBefore(c, pg.firstChild); old && old.remove();
    /* selectable / copyable text over the page */
    try { const tc = await page.getTextContent(); if (pdf === V.pdf && pg.dataset.r === key) { $$('.textLayer', pg).forEach((x) => x.remove()); const tl = document.createElement('div'); tl.className = 'textLayer'; tl.style.setProperty('--scale-factor', V.s); pg.insertBefore(tl, $('canvas.ov', pg)); pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: page.getViewport({ scale: V.s, rotation: (page.rotate + V.rot) % 360 }), textDivs: [] }); } } catch (e) { /* page without text */ }
    /* clickable links (web addresses and jumps inside the file) */
    try {
      const ann = V.linkData[i] || (V.linkData[i] = (await page.getAnnotations()).filter((x) => x.subtype === 'Link' && x.rect));
      if (pdf === V.pdf && pg.dataset.r === key) {
        $$('.linkLayer', pg).forEach((x) => x.remove()); const ll = document.createElement('div'); ll.className = 'linkLayer'; const v2 = page.getViewport({ scale: V.s, rotation: (page.rotate + V.rot) % 360 });
        ann.forEach((a, n) => { const r = v2.convertToViewportRectangle(a.rect), e = document.createElement('a'); e.className = 'lk'; e.dataset.n = n; const lw = Math.abs(r[2] - r[0]), lh = Math.abs(r[3] - r[1]), gw = Math.max(0, 22 - lw) / 2, gh = Math.max(0, 22 - lh) / 2; e.style.cssText = `left:${Math.min(r[0], r[2]) - gw}px;top:${Math.min(r[1], r[3]) - gh}px;width:${lw + 2 * gw}px;height:${lh + 2 * gh}px`; ll.appendChild(e); });
        /* web addresses and e-mails that are only typed text (no link inside the file) become tappable too */
        const URLRE = /(https?:\/\/[^\s<>"')\]،]+|www\.[^\s<>"')\]،]+|[\w.+-]+@[\w-]+\.[\w.-]*[a-z])/gi, real = [...ll.children].map((e) => e.getBoundingClientRect ? [parseFloat(e.style.left), parseFloat(e.style.top), parseFloat(e.style.width), parseFloat(e.style.height)] : null).filter(Boolean);
        for (const it of await V.text(i)) {
          if (!it.hz || !/[./@]/.test(it.s)) continue; let m; URLRE.lastIndex = 0;
          while ((m = URLRE.exec(it.s))) {
            let t = m[0].replace(/[.,;:!?)\]]+$/, ''); if (t.length < 5) continue; const len = it.s.length || 1, x = it.x * V.s, w = it.w * V.s, y = it.y * V.s, h = it.h * V.s, a0 = m.index, b0 = m.index + t.length, rtl = isRTL(it.s);
            const L0 = rtl ? x + w * (1 - b0 / len) : x + (w * a0) / len, W0 = (w * (b0 - a0)) / len; if (real.some((r) => L0 < r[0] + r[2] && L0 + W0 > r[0] && y < r[1] + r[3] && y + h > r[1])) continue;
            const ae = document.createElement('a'); ae.className = 'lk auto'; ae.dataset.u = /^[\w.+-]+@/.test(t) ? 'mailto:' + t : /^www\./i.test(t) ? 'https://' + t : t; ae.style.cssText = `left:${L0}px;top:${y}px;width:${W0}px;height:${h}px`; ll.appendChild(ae);
          }
        }
        pg.insertBefore(ll, $('canvas.ov', pg)); V.markLinks(i);
      }
    } catch (e) { /* page without links */ }
    V.drawOv(i);
  };
  V.vis = () => {
    if (!V.els.length) return; const r = V.sc.getBoundingClientRect(), hz = V.dir === 'h', m = hz ? r.width : r.height * 1.2, cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; let best = 0, bd = 1e12;
    V.els.forEach((pg, i) => {
      const b = pg.getBoundingClientRect(); const near = hz ? b.right > r.left - m && b.left < r.right + m : b.bottom > r.top - m && b.top < r.bottom + m;
      if (near) { V.render(i); const d = hz ? Math.abs((b.left + b.right) / 2 - cx) : Math.abs((b.top + b.bottom) / 2 - cy); if (d < bd) { bd = d; best = i; } }
      else if (pg.dataset.r) { pg.dataset.r = ''; $$('canvas.pc, .textLayer, .linkLayer', pg).forEach((c) => c.remove()); V.tasks[i] && V.tasks[i].cancel(); }
    });
    V.cur = best + 1; $('.vbadge', el).textContent = `${V.cur} / ${V.N}`;
  };
  V.go = (n, smooth) => {
    n = clamp(n, 1, V.N); const pg = V.els[n - 1]; if (!pg) return; const t = pg.parentElement.classList.contains('spread') ? pg.parentElement : pg, b = smooth ? 'smooth' : 'auto';
    if (V.dir === 'h') V.sc.scrollTo({ left: t.offsetLeft - (V.sc.clientWidth - t.offsetWidth) / 2, behavior: b });
    else V.sc.scrollTo({ top: V.snap ? t.offsetTop - (V.sc.clientHeight - t.offsetHeight) / 2 : t.offsetTop - 70, behavior: b });
  };
  V.switchTo = async (newRec, bl, page) => { rec = newRec; V.rec = newRec; $('.ttl', el).textContent = newRec.name; V.ann = {}; V.undo = []; V.redo = []; V.dirty = false; V.sel = null; V.rfHtml = null; await V.open(bl, page || V.cur); };
  V.setZoom = (z, cx = V.sc.clientWidth / 2, cy = V.sc.clientHeight / 2) => {
    z = clamp(z, 0.5, 5); if (Math.abs(z - 1) < 0.08) z = 1; const r = z / V.zoom; if (Math.abs(r - 1) < 0.001) return; const sx = V.sc.scrollLeft + cx, sy = V.sc.scrollTop + cy; V.zoom = z; V.layout();
    V.sc.scrollLeft = sx * r - cx; V.sc.scrollTop = sy * r - cy; V.applySnap(); if (V.zoom === 1 && (V.snap || V.dir === 'h')) V.go(V.cur); V.vis(); const zb = $('.zbar', el); $('input', zb).value = Math.round(z * 100); $('b', zb).textContent = Math.round(z * 100) + '%';
  };
  V.setRot = async (d) => {
    if (V.dirty || Object.values(V.ann).some((l) => l.length)) return A.toast('Save or discard your edits before rotating');
    V.rot = (V.rot + d + 360) % 360; await V.measure(); V.texts = {}; V.hits = []; V.els.forEach((p) => { p.dataset.r = ''; $$('canvas, .textLayer, .linkLayer', p).forEach((c) => c.remove()); }); V.relayout(V.cur);
  };
  V.applyRead = () => { el.classList.toggle('night', A.set.read === 'night'); $('.eyec', el).hidden = A.set.read !== 'eye'; };
  V.wake = async () => {
    try { if (A.set.keepOn && 'wakeLock' in navigator && !V.wl) { V.wl = await navigator.wakeLock.request('screen'); V.wl.addEventListener('release', () => (V.wl = null)); } else if (!A.set.keepOn && V.wl) { await V.wl.release(); V.wl = null; } } catch (e) { /* not supported */ }
  };

  /* --- overlay canvas (search hits + annotations) --- */
  V.ov = (i) => {
    const pg = V.els[i]; let c = $('canvas.ov', pg); const k = Math.min(window.devicePixelRatio || 1, 2) * V.s;
    if (!c) { c = document.createElement('canvas'); c.className = 'ov'; pg.appendChild(c); }
    const w = Math.round(V.sz[i].w * k), h = Math.round(V.sz[i].h * k); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c;
  };
  V.drawOv = (i) => {
    const c = V.ov(i), ctx = c.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.setTransform(c.width / V.sz[i].w, 0, 0, c.width / V.sz[i].w, 0, 0);
    V.hits.forEach((h, n) => { if (h.p !== i) return; ctx.fillStyle = n === V.hi ? 'rgba(255,140,0,.55)' : 'rgba(255,230,0,.45)'; ctx.fillRect(h.x, h.y, h.w, h.h); });
    A.edDraw && A.edDraw(V, i, ctx);
  };
  V.redraw = (i) => { if (i == null) V.els.forEach((p, n) => p.dataset.r && V.drawOv(n)); else V.els[i] && V.els[i].dataset.r && V.drawOv(i); };

  /* --- page text (search & text editing) --- */
  V.text = async (i) => {
    if (V.texts[i]) return V.texts[i]; const pdf = V.pdf, page = await pdf.getPage(i + 1), tc = await page.getTextContent(), vp = V.vps[i], out = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue; const t = pdfjsLib.Util.transform(vp.transform, it.transform), fh = Math.hypot(t[2], t[3]), horiz = Math.abs(t[1]) < 0.02 * Math.abs(t[0]) + 0.01;
      out.push({ s: it.str, x: t[4], y: t[5] - fh * 0.85, w: it.width * Math.hypot(vp.transform[0], vp.transform[1]), h: fh * 1.15, fh, hz: horiz });
    }
    return (V.texts[i] = out);
  };
  /* normalise one character at a time so every normalised letter maps back to its place in the original text (diacritics no longer shift the highlight) */
  const nCh = (c) => c.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
  const nMap = (s) => { let ns = ''; const map = []; for (let k = 0; k < s.length; k++) { const n = nCh(s[k]); for (let j = 0; j < n.length; j++) { ns += n[j]; map.push(k); } } return { ns, map }; };
  V.doSearch = async (q) => {
    const id = (V.sid = (V.sid || 0) + 1), nq = nMap(q.trim()).ns; V.hits = []; V.hi = -1; const info = $('.vsearch span', el); if (!nq) { info.textContent = '0/0'; return V.redraw(); }
    const hits = [];
    for (let i = 0; i < V.N && hits.length < 800; i++) {
      if (id !== V.sid) return; info.textContent = `… ${i + 1}/${V.N}`;
      for (const it of await V.text(i)) {
        if (id !== V.sid) return; if (!it.hz) continue; const { ns, map } = nMap(it.s), len = it.s.length || 1, rtl = isRTL(it.s);
        const pos = (a, b, rp) => ({ p: i, x: it.x + it.w * (rp ? 1 - b / len : a / len), y: it.y, w: Math.max((it.w * (b - a)) / len, 4), h: it.h });
        let found = false, idx = ns.indexOf(nq);
        while (idx >= 0) { found = true; hits.push(pos(map[idx], map[idx + nq.length - 1] + 1, rtl)); idx = ns.indexOf(nq, idx + nq.length); }
        if (!found && rtl) { /* some PDFs store Arabic in visual (reversed) order */ const rs = [...ns].reverse().join(''); idx = rs.indexOf(nq); while (idx >= 0) { const s0 = ns.length - idx - nq.length; hits.push(pos(map[s0], map[s0 + nq.length - 1] + 1, false)); idx = rs.indexOf(nq, idx + nq.length); } }
      }
    }
    if (id !== V.sid) return; V.hits = hits; V.hi = hits.length ? 0 : -1; if (!hits.length) A.toast('No results'); V.showHit();
  };
  V.endSearch = () => { V.sid = (V.sid || 0) + 1; $('.vsearch', el).hidden = true; V.hits = []; V.hi = -1; V.redraw(); };
  V.showHit = () => {
    const h = V.hits[V.hi]; $('.vsearch span', el).textContent = `${V.hits.length ? V.hi + 1 : 0}/${V.hits.length}`; if (!h) return V.redraw(); const pg = V.els[h.p], t = pg.parentElement.classList.contains('spread') ? pg.parentElement : pg;
    if (V.dir === 'h') V.sc.scrollTo({ left: t.offsetLeft - (V.sc.clientWidth - t.offsetWidth) / 2, behavior: 'smooth' }); else V.sc.scrollTo({ top: t.offsetTop + h.y * V.s - V.sc.clientHeight / 3, behavior: 'smooth' });
    setTimeout(() => V.redraw(), 350); V.redraw();
  };

  /* --- Text view (reflow) --- */
  V.reflow = async () => {
    const rf = $('.reflow', el); if (!rf.hidden) { rf.hidden = true; return; }
    if (!V.rfHtml) {
      const b = A.busy('Extracting text…'); let h = '';
      for (let n = 1; n <= V.N; n++) { b.set(`Page ${n} / ${V.N}`, n / V.N); const ps = await A.pageParas(V.pdf, n); h += ps.map((p) => (p.head ? `<h4 dir="auto">${esc(p.t)}</h4>` : `<p dir="auto">${esc(p.t)}</p>`)).join('') + (n < V.N ? '<hr>' : ''); }
      b.done(); V.rfHtml = h || '<div class="empty">No extractable text (the file may be a scan)</div>';
    }
    rf.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:12px"><button class="btn" data-v="rf-">A-</button><button class="btn" data-v="rf+">A+</button></div>${V.rfHtml}`; rf.style.fontSize = (V.rfs || 17) + 'px'; rf.hidden = false;
  };

  /* --- menus --- */
  /* bookmarks = the PDF outline (tree). The full editor is in bookmarks.js */
  V.getTree = () => A.ol.migrate(V.rec);
  V.loadTree = async () => { A.ol.sync(V.rec, await A.ol.fromPdfjs(V.pdf)); A.persist(V.rec).catch(() => {}); };
  V.bmToggle = async () => {
    const tree = V.getTree(), f = A.ol.flat(tree).find((x) => x.n.page === V.cur);
    if (f) { f.list.splice(f.i, 1, ...(f.n.children || [])); V.rec.treeDirty = true; await A.persist(V.rec); return A.toast('Bookmark removed'); }
    const n = await A.prompt(`Name this bookmark (page ${V.cur} is added automatically)`, '', { ph: 'Optional name, e.g. Chapter 2', ok: 'Add' }); if (n === null) return;
    tree.push({ title: n.trim() || 'Page ' + V.cur, page: V.cur, children: [] }); V.rec.treeDirty = true; await A.persist(V.rec); A.toast(`Bookmarked page ${V.cur}`);
  };
  /* ----- links ----- */
  V.ensureScan = async () => { if (!V.scan) { const b = A.busy('Checking links…'); try { V.scan = await A.links.scan(V.bytes, V.getTree()); } finally { b.done(); } } return V.scan; };
  V.markLinks = (i) => {
    const pg = V.els[i], ann = V.linkData[i]; if (!V.scan || !ann) return;
    $$('a.lk', pg).forEach((e) => { const a = ann[+e.dataset.n], m = V.scan.links.find((l) => l.page === i && a && l.rect.every((v, k) => Math.abs(v - a.rect[k]) < 0.6)); e.classList.toggle('bad', !!(m && (m.prob.includes('notarget') || m.prob.includes('range')))); e.classList.toggle('small', !!(m && m.prob.includes('small') && !m.prob.includes('notarget') && !m.prob.includes('range'))); });
  };
  V.toggleShowLinks = async (force) => { const on = force != null ? force : !el.classList.contains('show-links'); if (on) await V.ensureScan(); el.classList.toggle('show-links', on); V.els.forEach((_, i) => V.markLinks(i)); };
  V.openLink = async (i, a) => {
    if (V.linkEdit) return A.linkEditAt(V, i, a);
    if (a.auto) { A.openUrl(a.url); return; }
    const u = a.url || a.unsafeUrl; if (u) { A.openUrl(/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u) ? 'mailto:' : 'https://') + u); return; }
    if (a.dest) { const p = await A.ol.destPage(V.pdf, a.dest); if (p) return V.go(p, true); }
    if (a.action === 'NextPage') return V.go(V.cur + 1, true); if (a.action === 'PrevPage') return V.go(V.cur - 1, true); if (a.action === 'FirstPage') return V.go(1, true); if (a.action === 'LastPage') return V.go(V.N, true);
    A.toast('This link has no target');
  };
  V.more = async () => {
    const has = A.ol.flat(V.getTree()).some((x) => x.n.page === V.cur), showing = el.classList.contains('show-links');
    const k = await A.sheet('More', [
      { k: 'goto', label: 'Go to page', icon: 'file' }, { k: 'text', label: $('.reflow', el).hidden ? 'Text view' : 'Close text view', icon: 'reflow' }, { k: 'copy', label: 'Copy page text', icon: 'copy' },
      { k: 'bm', label: has ? 'Remove bookmark from this page' : 'Bookmark this page', icon: 'bookmark' }, { k: 'bms', label: 'Bookmarks (PDF outline)', icon: 'list' },
      { k: 'links', label: 'Links: change & check', icon: 'open' }, { k: 'editlinks', label: V.linkEdit ? 'Stop changing links by tapping' : 'Change a link by tapping it', icon: 'edit' }, { k: 'showlinks', label: showing ? 'Hide link outlines' : 'Show link outlines', icon: 'eye' },
      { k: 'print', label: 'Print', icon: 'print' }, { k: 'share', label: 'Share', icon: 'share' }, { k: 'dl', label: 'Download', icon: 'download' }]);
    if (k === 'goto') V.gotoDlg();
    else if (k === 'text') V.reflow(); else if (k === 'bm') V.bmToggle();
    else if (k === 'bms') A.bmPanel(V); else if (k === 'links') A.linksManager(V);
    else if (k === 'showlinks') V.toggleShowLinks();
    else if (k === 'editlinks') { V.linkEdit = !V.linkEdit; await V.toggleShowLinks(V.linkEdit); A.toast(V.linkEdit ? 'Tap any link to change where it goes' : 'Links work normally again', 3200); }
    else if (k === 'copy') { const ps = await A.pageParas(V.pdf, V.cur); try { await navigator.clipboard.writeText(ps.map((p) => p.t).join('\n\n')); A.toast('Text copied'); } catch (e) { A.toast('Copy failed'); } }
    else if (k === 'print') A.printPdfDoc(V.pdf); else if (k === 'share') A.share(V.rec.name, V.blob); else if (k === 'dl') A.download(V.rec.name, V.blob);
  };
  V.gotoDlg = async () => { const n = await A.prompt(`Go to page (1 – ${V.N})`, String(V.cur), { type: 'number', ok: 'Go' }); n && V.go(parseInt(n), true); };
  V.toolsMenu = async () => {
    const k = await A.sheet('Tools for this file', [{ k: 'pdf2word', label: 'PDF to Word', icon: 'word' }, { k: 'pdf2img', label: 'PDF to Images', icon: 'image' }, { k: 'compress', label: 'Compress PDF', icon: 'zip' }, { k: 'split', label: 'Split PDF', icon: 'split' }, { k: 'merge', label: 'Merge with other PDFs', icon: 'merge' }]);
    k && A.tools[k]({ name: rec.name, blob: V.blob, rec });
  };
  V.viewMenu = async () => {
    const st = () => ({ day: A.set.read === 'day', night: A.set.read === 'night', eye: A.set.read === 'eye' });
    const html = () => `<label class="lbl" style="margin-top:0">Reading mode</label><div class="seg" id="vr">${[['day', 'Day'], ['night', 'Night'], ['eye', 'Eye comfort']].map(([k, t]) => `<button data-r="${k}" class="${st()[k] ? 'on' : ''}">${t}</button>`).join('')}</div>
      <label class="lbl">Page direction</label><div class="seg" id="vd"><button data-d="v" class="${V.dir === 'v' ? 'on' : ''}">Vertical</button><button data-d="h" class="${V.dir === 'h' ? 'on' : ''}">Horizontal</button></div>
      <button class="sw ${V.snap ? 'on' : ''}" data-s="snap"><span class="g">Page by page<small>Flip one page at a time</small></span><i></i></button>
      <button class="sw ${V.rev ? 'on' : ''}" data-s="rev"><span class="g">Reverse book direction<small>Right to left — for Arabic books and manga</small></span><i></i></button>
      <button class="sw ${V.cover ? 'on' : ''}" data-s="cover"><span class="g">Cover on its own page<small>For Two Pages: show page 1 alone, then pairs 2-3, 4-5…</small></span><i></i></button>
      <button class="sw ${A.set.keepOn ? 'on' : ''}" data-s="keepOn"><span class="g">Keep screen on</span><i></i></button>
      <label class="lbl">Rotate document · now ${V.rot}° (use instead of rotating your device)</label><div class="seg" id="vrot"><button data-rot="-90">${A.ic('rotL', 'style="vertical-align:middle"')} Left</button><button data-rot="90">${A.ic('rotR', 'style="vertical-align:middle"')} Right</button></div>`;
    await A.modal({
      title: 'View mode', mid: false, body: html(), actions: [{ k: 'ok', label: 'Done', p: 1 }],
      onOpen: (o) => {
        const mb = $('.mb', o); const re = () => (mb.innerHTML = html());
        mb.addEventListener('click', (e) => {
          const b = e.target.closest('button'); if (!b) return;
          if (b.dataset.r) { A.set.read = b.dataset.r; V.applyRead(); } else if (b.dataset.d) { V.dir = b.dataset.d; A.set.dir = V.dir; V.relayout(); }
          else if (b.dataset.s === 'snap') { V.snap = !V.snap; A.set.snap = V.snap; V.relayout(); } else if (b.dataset.s === 'rev') { V.rev = !V.rev; A.set.rev = V.rev; V.relayout(); }
          else if (b.dataset.s === 'cover') { V.cover = !V.cover; A.set.cover = V.cover; V.relayout(); }
          else if (b.dataset.s === 'keepOn') { A.set.keepOn = !A.set.keepOn; V.wake(); } else if (b.dataset.rot) { V.setRot(+b.dataset.rot); return; }
          A.saveSet(); re();
        });
      },
    });
  };
  V.toggleTwo = () => { V.spread = !V.spread; $('[data-v=two]', el).classList.toggle('on', V.spread); V.zoom = 1; V.relayout(); };

  /* --- events --- */
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-v]'); if (!t) return; const a = t.dataset.v;
    if (a === 'back') A.pop();
    else if (a === 'search') { const b = $('.vsearch', el); if (b.hidden) { b.hidden = false; $('input', b).focus(); } else V.endSearch(); }
    else if (a === 'sclose') V.endSearch();
    else if (a === 'snext' || a === 'sprev') { if (V.hits.length) { const n = V.hits.length, nx = (V.hi + (a === 'snext' ? 1 : -1) + n) % n; if (n > 1 && ((a === 'snext' && nx === 0) || (a === 'sprev' && nx === n - 1))) A.toast(a === 'snext' ? 'Back to the first result' : 'Jumped to the last result'); V.hi = nx; V.showHit(); } }
    else if (a === 'goto') V.gotoDlg(); else if (a === 'zoom') { const zb = $('.zbar', el); zb.hidden = !zb.hidden; } else if (a === 'zclose') $('.zbar', el).hidden = true;
    else if (a === 'more') V.more(); else if (a === 'tools') V.toolsMenu(); else if (a === 'view') V.viewMenu(); else if (a === 'two') V.toggleTwo();
    else if (a === 'organize') { if (V.protectedDoc) return A.toast('Remove the file protection first (Tools → Remove protection)'); A.pageManager(rec, V.blob, V); }
    else if (a === 'rf+' || a === 'rf-') { V.rfs = clamp((V.rfs || 17) + (a === 'rf+' ? 2 : -2), 11, 36); $('.reflow', el).style.fontSize = V.rfs + 'px'; }
    else if (a === 'edit' || a === 'save') A.edToggle && A.edToggle(V, a);
    else if (/^sel(Edit|Del|Done|RL|RR|R0)$/.test(a)) A.edSel && A.edSel(V, a);
  });
  $('.vsearch input', el).addEventListener('keydown', (e) => e.key === 'Enter' && V.doSearch(e.target.value));
  $('.zbar input', el).addEventListener('input', (e) => V.setZoom(+e.target.value / 100));

  let ly = 0, raf = 0;
  V.sc.addEventListener('scroll', () => {
    const y = V.sc.scrollTop; if (!V.edit && V.dir === 'v' && !V.snap && Math.abs(y - ly) > 12) { el.classList.toggle('hide', y > ly && y > 80); ly = y; }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; V.vis(); });
  }, { passive: true });
  /* tap: hide search bar / toggle bars — double tap: zoom — two fingers: pinch */
  let tap = null, last = 0, pinch = null;
  const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  V.sc.addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY, t: Date.now() }; });
  V.sc.addEventListener('pointerup', (e) => {
    if (!tap || V.edit || pinch || e.target.closest('a.lk')) { tap = null; return; } const mv = Math.hypot(e.clientX - tap.x, e.clientY - tap.y), dt = Date.now() - tap.t; tap = null; if (mv > 10 || dt > 450) return;
    const sb = $('.vsearch', el); if (!sb.hidden) { V.endSearch(); return; } const zb = $('.zbar', el); if (!zb.hidden) { zb.hidden = true; return; }
    const now = Date.now(), r = V.sc.getBoundingClientRect();
    if (now - last < 320) { last = 0; clearTimeout(V.tt); V.setZoom(V.zoom > 1.3 ? 1 : 2.4, e.clientX - r.left, e.clientY - r.top); } else { last = now; V.tt = setTimeout(() => el.classList.toggle('hide'), 260); }
  });
  V.sc.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { V.pinching = true; pinch = { d: dist(e), z: V.zoom, nz: V.zoom }; const r = V.sc.getBoundingClientRect(); pinch.mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left; pinch.my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top; } }, { passive: true });
  V.sc.addEventListener('touchmove', (e) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); pinch.nz = clamp((pinch.z * dist(e)) / pinch.d, 0.5, 5); V.vp.style.transformOrigin = `${V.sc.scrollLeft + pinch.mx}px ${V.sc.scrollTop + pinch.my}px`; V.vp.style.transform = `scale(${pinch.nz / V.zoom})`; }, { passive: false });
  V.sc.addEventListener('touchend', (e) => { if (pinch && e.touches.length < 2) { V.vp.style.transform = ''; const p = pinch; pinch = null; V.setZoom(p.nz, p.mx, p.my); setTimeout(() => (V.pinching = false), 150); } });
  V.flip = (sign) => { const g = V.groups || V.els.map((_, i) => [i]), idx = g.findIndex((x) => x.includes(V.cur - 1)); V.go(g[clamp(idx + sign, 0, g.length - 1)][0] + 1, true); };
  V.sc.addEventListener('wheel', (e) => {
    if (e.ctrlKey) { e.preventDefault(); const r = V.sc.getBoundingClientRect(); return V.setZoom(V.zoom * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX - r.left, e.clientY - r.top); }
    if (V.edit && V.tool !== 'hand') return; const d = e.deltaY || e.deltaX; if (!d) return;
    if (V.snap && V.zoom <= 1.08) { e.preventDefault(); if (V.wlock) return; V.wlock = true; setTimeout(() => (V.wlock = false), 400); V.flip(d > 0 ? 1 : -1); return; }
    if (V.dir === 'h' && V.zoom <= 1.08) { e.preventDefault(); V.sc.scrollLeft += (V.rev ? -1 : 1) * (e.deltaY + e.deltaX); }
  }, { passive: false });
  /* mouse: drag the page like a finger (scroll, or flip pages in page-by-page mode) */
  let pan = null; V.sc.style.cursor = 'grab';
  V.vp.addEventListener('click', (e) => { const a = e.target.closest('a.lk'); if (!a || V.edit) return; e.preventDefault(); if (a.dataset.u) { if (V.linkEdit) return A.toast('This address is plain text, not a link inside the file'); return A.openUrl(a.dataset.u); } const i = +a.closest('.pg').dataset.i, d = (V.linkData[i] || [])[+a.dataset.n]; d && V.openLink(i, d); });
  /* mouse: starting a drag just beside a line of text still selects that text (instead of dragging the page) */
  const nearSpan = (x, y, page) => { let best = null, bd = 14; for (const s of page.querySelectorAll('.textLayer span:not(.markedContent)')) { const r = s.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); if (d < bd) { bd = d; best = r; } } return best; };
  const caretAt = (x, y) => { if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r && [r.startContainer, r.startOffset]; } const c = document.caretPositionFromPoint && document.caretPositionFromPoint(x, y); return c && [c.offsetNode, c.offset]; };
  const assistAt = (x, y, page) => { const r = nearSpan(x, y, page); if (!r) return null; return caretAt(Math.min(Math.max(x, r.left + 1), r.right - 1), r.top + r.height / 2); };
  V.sc.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0 && !V.edit && !e.target.closest('button, a.lk, .textLayer span, .selpop')) { const page = e.target.closest('.pg'); const c = page && assistAt(e.clientX, e.clientY, page); if (c && c[0]) { getSelection().collapse(c[0], c[1]); V.assist = page; e.preventDefault(); return; } }
    if (e.pointerType !== 'mouse' || e.button !== 0 || V.edit || e.target.closest('button') || e.target.closest('a.lk') || e.target.closest('.textLayer span')) return; pan = { x: e.clientX, y: e.clientY, sl: V.sc.scrollLeft, st: V.sc.scrollTop, moved: false }; });
  V.onPm = (e) => { if (V.assist) { if (!(e.buttons & 1)) { V.assist = null; } else { const c = assistAt(e.clientX, e.clientY, V.assist); if (c && c[0]) getSelection().extend(c[0], c[1]); return; } } if (!pan) return; const dx = e.clientX - pan.x, dy = e.clientY - pan.y; if (!pan.moved && Math.hypot(dx, dy) > 5) { pan.moved = true; V.sc.style.cursor = 'grabbing'; V.sc.style.scrollSnapType = 'none'; V.sc.style.userSelect = 'none'; } if (pan.moved) { V.sc.scrollLeft = pan.sl - dx; V.sc.scrollTop = pan.st - dy; } };
  V.onPu = (e) => {
    if (V.assist) { V.assist = null; V.onSel && V.onSel(); }
    if (!pan) return; const p = pan, dx = e.clientX - p.x, dy = e.clientY - p.y; pan = null; if (!p.moved) return; V.sc.style.cursor = 'grab'; V.sc.style.scrollSnapType = ''; V.sc.style.userSelect = '';
    if (V.snap && V.zoom <= 1.08) { if (V.dir === 'h' && Math.abs(dx) > 70) V.flip(dx < 0 ? (V.rev ? -1 : 1) : V.rev ? 1 : -1); else if (V.dir === 'v' && Math.abs(dy) > 70) V.flip(dy < 0 ? 1 : -1); else V.go(V.cur, true); }
  };
  V.onKey = (e) => {
    if (A.stack[A.stack.length - 1] !== undefined && A.stack[A.stack.length - 1].el !== el) return; if (/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return; if (!(V.snap || V.dir === 'h')) return;
    const k = e.key, f = k === 'ArrowRight' ? (V.rev ? -1 : 1) : k === 'ArrowLeft' ? (V.rev ? 1 : -1) : k === 'ArrowDown' || k === 'PageDown' || k === ' ' ? 1 : k === 'ArrowUp' || k === 'PageUp' ? -1 : 0; if (f) { e.preventDefault(); V.flip(f); }
  };
  document.addEventListener('pointermove', V.onPm); document.addEventListener('pointerup', V.onPu); document.addEventListener('keydown', V.onKey);
  /* select text with a finger (long-press) or the mouse; a small bar offers Copy and Highlight */
  const pop = document.createElement('div'); pop.className = 'selpop'; pop.hidden = true; pop.innerHTML = `<button data-s="copy">${A.ic('copy')}Copy</button><button data-s="hl">${A.ic('hl')}Highlight</button>`; el.appendChild(pop);
  const selInfo = () => { const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return null; const r = s.getRangeAt(0), a = r.commonAncestorContainer, host = (a.nodeType === 1 ? a : a.parentElement); if (!host || !host.closest || !host.closest('.textLayer, .pg') || !el.contains(host)) return null; const txt = s.toString().replace(/\u00a0/g, ' ').trim(); return txt ? { r, txt } : null; };
  let st = 0; V.onSel = () => { clearTimeout(st); st = setTimeout(() => { const i = !V.edit && selInfo(); if (!i) { pop.hidden = true; return; } const rects = i.r.getClientRects(), last = rects[rects.length - 1], box = el.getBoundingClientRect(); if (!last) return; pop.hidden = false; pop.style.left = Math.max(8, Math.min(box.width - pop.offsetWidth - 8, last.right - box.left - pop.offsetWidth / 2)) + 'px'; pop.style.top = Math.min(box.height - 130, last.bottom - box.top + 16) + 'px'; }, 180); };
  document.addEventListener('selectionchange', V.onSel);
  pop.addEventListener('pointerdown', (e) => e.preventDefault());
  pop.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); const i = selInfo(); if (!b || !i) return;
    if (b.dataset.s === 'copy') { try { await navigator.clipboard.writeText(i.txt); } catch (x) { document.execCommand('copy'); } A.toast('Copied', 1400); }
    else { const items = []; const pgs = new Map(); [...i.r.getClientRects()].filter((q) => q.width > 2 && q.height > 2).forEach((q) => { const pgEl = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); const host = pgEl && pgEl.closest && pgEl.closest('.pg'); if (!host) return; const idx = V.els.indexOf(host), pr = host.getBoundingClientRect(); if (idx < 0) return; (pgs.get(idx) || pgs.set(idx, []).get(idx)).push([(q.left - pr.left) / V.s, (q.top - pr.top) / V.s, q.width / V.s, q.height / V.s]); }); pgs.forEach((rects, p) => items.push({ p, rects })); if (!items.length) return A.toast('Nothing to highlight here'); await A.edAddHighlights(V, items); }
    getSelection().removeAllRanges(); pop.hidden = true;
  });
  V.onResize = () => { if (A.V === V && V.pdf) { V.layout(); V.vis(); } }; window.addEventListener('resize', V.onResize);
  V.onVis = () => { if (document.visibilityState === 'visible') V.wake(); }; document.addEventListener('visibilitychange', V.onVis);

  A.push(el, () => { document.removeEventListener('pointermove', V.onPm); document.removeEventListener('pointerup', V.onPu); document.removeEventListener('keydown', V.onKey); if (V.pdf && !V.edit) { rec.lastPage = V.cur >= V.N ? 1 : V.cur; A.persist(rec).catch(() => {}); } window.removeEventListener('resize', V.onResize); document.removeEventListener('visibilitychange', V.onVis); Object.values(V.tasks).forEach((t) => t && t.cancel && t.cancel()); V.pdf && V.pdf.destroy(); document.removeEventListener('selectionchange', V.onSel); if (V.wl) V.wl.release().catch(() => {}); if (A.V === V) A.V = null; A.imgs = {}; A.imgData = {}; }, async () => !(V.edit && V.dirty) || A.confirm('You have unsaved edits. Leave without saving?', 'Leave', true));
  V.applyRead(); V.wake();
  const resume = !o.page && rec.lastPage > 1 ? rec.lastPage : 0; const ok = await V.open(blob, o.page || resume || 1); if (!ok) return A.pop(); if (resume && V.N >= resume) A.toast(`Continued from page ${resume}`);
  if (o.edit) A.edToggle && A.edToggle(V, 'edit');
};
