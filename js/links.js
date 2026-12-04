'use strict';
/* ===== Links: keep them alive through page operations, inspect them, change their targets =====
   Only annotations are touched. Page content and images are never changed or recompressed. */
A.links = {};
const LK = () => { const P = PDFLib; return { N: (s) => P.PDFName.of(s), Dict: P.PDFDict, Arr: P.PDFArray, Ref: P.PDFRef, Num: P.PDFNumber, Name: P.PDFName, Null: P.PDFNull }; };
const eachAnnot = (page, fn) => { const a = page.node.Annots(); if (!a) return; const ctx = page.doc.context, { Dict } = LK(); for (let k = 0; k < a.size(); k++) { const d = ctx.lookup(a.get(k)); if (d instanceof Dict) fn(d, k, a); } };
const isLink = (d) => { const { N, Name } = LK(); const s = d.lookup(N('Subtype')); return s instanceof Name && s.decodeText() === 'Link'; };
const txt = (o) => (o && typeof o.decodeText === 'function' ? o.decodeText() : '');

/* named destinations → arrays (catalog /Dests dictionary and /Names tree) */
const nameMapOf = (doc) => {
  const { N, Dict, Arr } = LK(), ctx = doc.context, m = new Map(), cat = doc.catalog;
  const old = cat.lookup(N('Dests')); if (old instanceof Dict) old.entries().forEach(([k, v]) => m.set(k.decodeText(), ctx.lookup(v)));
  const names = cat.lookup(N('Names')), tree = names instanceof Dict ? names.lookup(N('Dests')) : null;
  const walk = (node, depth) => {
    if (!(node instanceof Dict) || depth > 12) return; const arr = node.lookup(N('Names'));
    if (arr instanceof Arr) for (let i = 0; i + 1 < arr.size(); i += 2) { const k = ctx.lookup(arr.get(i)); if (k && k.decodeText) m.set(k.decodeText(), ctx.lookup(arr.get(i + 1))); }
    const kids = node.lookup(N('Kids')); if (kids instanceof Arr) for (let i = 0; i < kids.size(); i++) walk(ctx.lookup(kids.get(i)), depth + 1);
  };
  if (tree) walk(tree, 0); return m;
};
/* what does this link point at? → {kind:'page', page(0-based), rest} | {kind:'uri', uri} | 'none' | 'invalid' | 'other' */
const targetOf = (doc, d, idxByObj, getNames) => {
  const { N, Dict, Arr, Ref, Num, Name } = LK(); let dest = d.lookup(N('Dest')); const act = d.lookup(N('A'));
  if (!dest && act instanceof Dict) {
    const s = act.lookup(N('S')), sn = s instanceof Name ? s.decodeText() : '';
    if (sn === 'GoTo') dest = act.lookup(N('D')); else if (sn === 'URI') return { kind: 'uri', uri: txt(act.lookup(N('URI'))) }; else return { kind: 'other' };
  }
  if (!dest) return { kind: 'none' };
  if (!(dest instanceof Arr) && !(dest instanceof Dict) && typeof dest.decodeText === 'function') dest = getNames().get(txt(dest));
  if (dest instanceof Dict) dest = dest.lookup(N('D'));
  if (dest instanceof Arr) {
    const f = dest.get(0);
    if (f instanceof Ref) { const pi = idxByObj.get(f.objectNumber); return pi === undefined ? { kind: 'invalid' } : { kind: 'page', page: pi, rest: dest.asArray().slice(1) }; }
    if (f instanceof Num) return { kind: 'page', page: f.asNumber(), rest: dest.asArray().slice(1) };
  }
  return { kind: 'invalid' };
};

/* STEP 1 (before copying pages): turn internal links into "page index" markers so they can be re-pointed afterwards.
   Also drops /P (the back-pointer that would drag whole pages along when copying). */
A.links.prepare = (src, off = 0) => {
  const { N, Num } = LK(), ctx = src.context, pages = src.getPages(); let names = null; const getNames = () => names || (names = nameMapOf(src));
  const idx = new Map(pages.map((p, i) => [p.ref.objectNumber, i])); let n = 0;
  pages.forEach((page) => eachAnnot(page, (d) => {
    d.delete(N('P')); if (!isLink(d)) return; const t = targetOf(src, d, idx, getNames);
    if (t.kind === 'page') {
      d.set(N('FA_Dest'), Num.of(t.page + off)); if (t.rest && t.rest.length) d.set(N('FA_Rest'), ctx.obj(t.rest)); d.delete(N('Dest'));
      const act = d.lookup(N('A')); if (act && act.lookup && txt(act.lookup(N('S'))) === 'GoTo') d.delete(N('A')); n++;
    }
  }));
  return n;
};
/* STEP 2 (after the new document is assembled): point every internal link at the right new page.
   first: Map(old page index → new page index); bmPage(title) → 1-based page of a bookmark. Returns how many links were removed (their page is gone). */
A.links.finalize = (out, first, bmPage) => {
  const { N, Dict, Num, Null, Ref } = LK(), ctx = out.context, pages = out.getPages(), nPages = pages.length; let dropped = 0;
  pages.forEach((page, j) => {
    const a0 = page.node.Annots(); if (!a0) return;
    const a = ctx.obj(a0.asArray()); page.node.set(N('Annots'), a); /* duplicated pages share one /Annots array — give each page its own */
    for (let k = a.size() - 1; k >= 0; k--) {
      let raw = a.get(k), d = ctx.lookup(raw); if (!(d instanceof Dict)) continue;
      /* ...and its own copy of every link object */
      if (isLink(d)) { const c = d.clone(); const nr = ctx.register(c); a.set(k, nr); raw = nr; d = c; }
      const fd = d.lookup(N('FA_Dest')), rel = d.lookup(N('FA_Rel')), bm = d.lookup(N('FA_Bm')), rest = d.lookup(N('FA_Rest'));
      if (!fd && !rel && !bm) continue; let target = null;
      if (bm && bmPage) { const t = bmPage(txt(bm)); if (t) target = t - 1; }
      if (target === null && rel instanceof Num) target = Math.max(0, Math.min(nPages - 1, j + rel.asNumber()));   /* relative links re-aim from EACH copy */
      if (target === null && fd instanceof Num) { const t = first.get(fd.asNumber()); if (t !== undefined) target = t; }
      d.delete(N('FA_Dest')); d.delete(N('FA_Rest'));
      if (target === null) { a.remove(k); if (raw instanceof Ref) ctx.delete(raw); dropped++; continue; }
      d.set(N('Dest'), ctx.obj([pages[target].ref, ...(rest && rest.asArray ? rest.asArray() : [N('XYZ'), Null, Null, Null])]));
    }
  });
  return dropped;
};

/* list every link of a document: where it is, what it points at, and its quality */
A.links.scan = async (bytes, tree) => {
  const P = PDFLib, doc = await P.PDFDocument.load(bytes, { updateMetadata: false }), { N, Num } = LK(), pages = doc.getPages(), nPages = pages.length;
  const idx = new Map(pages.map((p, i) => [p.ref.objectNumber, i])); let names = null; const getNames = () => names || (names = nameMapOf(doc)); const links = [];
  pages.forEach((page, pi) => {
    const { width: pw, height: ph } = page.getSize(), rot = ((page.getRotation().angle % 360) + 360) % 360;
    eachAnnot(page, (d, k) => {
      if (!isLink(d)) return; const r = d.lookup(N('Rect')); if (!r || !r.asArray) return; const v = r.asArray().map((x) => (x && x.asNumber ? x.asNumber() : 0));
      const rect = [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])], t = targetOf(doc, d, idx, getNames), rel = d.lookup(N('FA_Rel')), bm = d.lookup(N('FA_Bm'));
      const l = { id: pi + ':' + k, page: pi, k, rect, pw, ph, rot, kind: bm ? 'bookmark' : rel instanceof Num ? 'rel' : t.kind, target: t.page, uri: t.uri || '', rel: rel instanceof Num ? rel.asNumber() : null, bm: bm ? txt(bm) : null, contents: txt(d.lookup(N('Contents'))), label: '' };
      const prob = []; if (l.kind === 'none') prob.push('notarget'); if (l.kind === 'invalid') prob.push('range');
      if (l.kind === 'page' && (l.target < 0 || l.target >= nPages)) prob.push('range'); if (l.kind === 'rel' && (pi + l.rel < 0 || pi + l.rel >= nPages)) prob.push('range');
      if (l.kind === 'bookmark' && tree && !A.ol.find(tree, l.bm)) prob.push('range');
      const swap = rot === 90 || rot === 270, vw = swap ? ph : pw, vh = swap ? pw : ph, landscape = vw > vh, refW = landscape ? 2160 : 1620, refH = landscape ? 1620 : 2160;
      const rw = rect[2] - rect[0], rh = rect[3] - rect[1], seenW = swap ? rh : rw, seenH = swap ? rw : rh; l.pxW = Math.round((seenW / vw) * refW); l.pxH = Math.round((seenH / vh) * refH);
      if (l.pxW < 80 || l.pxH < 80) prob.push('small'); l.prob = prob; links.push(l);
    });
  });
  return { doc, links, nPages };
};
A.links.describe = (l) => (l.kind === 'page' ? `Page ${l.target + 1}` : l.kind === 'uri' ? l.uri || 'Web link' : l.kind === 'rel' ? `${l.rel > 0 ? '+' : ''}${l.rel} page${Math.abs(l.rel) === 1 ? '' : 's'} (relative)` : l.kind === 'bookmark' ? `Bookmark “${l.bm}”` : l.kind === 'none' ? 'No target' : l.kind === 'invalid' ? 'Missing page' : 'Other action');
/* words under each link rectangle (pdf.js text and annotation rects are both in PDF user space) */
A.links.labels = async (links, pdf, onProg) => {
  const byPage = new Map(); links.forEach((l) => (byPage.get(l.page) || byPage.set(l.page, []).get(l.page)).push(l)); let n = 0;
  for (const [pi, ls] of byPage) {
    onProg && onProg(++n / byPage.size); let items = []; try { items = (await (await pdf.getPage(pi + 1)).getTextContent()).items; } catch (e) { /* ignore */ }
    for (const l of ls) { const [x1, y1, x2, y2] = l.rect; const inside = items.filter((it) => it.str && it.str.trim() && it.transform[4] >= x1 - 2 && it.transform[4] <= x2 + 2 && it.transform[5] >= y1 - 4 && it.transform[5] <= y2 + 2).sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]); l.label = inside.map((it) => it.str.trim()).join(' ').slice(0, 60) || l.contents || ''; }
  }
};
/* change the target of many links at once. changes: [{page, k, target:{type:'page'|'rel'|'bookmark'|'uri'|'none', ...}}] */
A.links.apply = async (bytes, changes, tree) => {
  const P = PDFLib, doc = await P.PDFDocument.load(bytes, { updateMetadata: false }), { N, Num, Null } = LK(), ctx = doc.context, pages = doc.getPages(), nPages = pages.length; let done = 0;
  const dest = (pi) => ctx.obj([pages[pi].ref, N('XYZ'), Null, Null, Null]);
  for (const ch of changes) {
    const a = pages[ch.page] && pages[ch.page].node.Annots(); if (!a) continue; const d = ctx.lookup(a.get(ch.k)); if (!d || !d.set) continue; const t = ch.target;
    ['Dest', 'A', 'FA_Rel', 'FA_Bm', 'FA_Dest', 'FA_Rest'].forEach((k) => d.delete(N(k)));
    if (t.type === 'page') d.set(N('Dest'), dest(Math.max(0, Math.min(nPages - 1, t.page - 1))));
    else if (t.type === 'rel') { d.set(N('FA_Rel'), Num.of(t.rel)); d.set(N('Dest'), dest(Math.max(0, Math.min(nPages - 1, ch.page + t.rel)))); }
    else if (t.type === 'bookmark') { const bm = tree && A.ol.find(tree, t.title); d.set(N('FA_Bm'), P.PDFHexString.fromText(t.title)); if (bm && bm.page) d.set(N('Dest'), dest(bm.page - 1)); }
    else if (t.type === 'uri') d.set(N('A'), ctx.obj({ S: 'URI', URI: P.PDFString.of(encodeURI(t.uri)) }));
    done++;
  }
  return { bytes: await doc.save(), done };
};
