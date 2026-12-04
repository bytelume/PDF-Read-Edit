'use strict';
/* ===== Bookmarks = the PDF's real outline (/Outlines) =====
   Tree: [{ title, page (1-based), url?, children: [...] }]. Only annotations and the outline are ever changed —
   page content and images are never touched or recompressed. */
A.ol = {};
A.ol.MAX_DEPTH = 3;
A.ol.clone = (t) => JSON.parse(JSON.stringify(t));

/* old versions kept flat bookmarks in rec.bm — convert them once */
A.ol.migrate = (rec) => {
  if (!rec.tree) {
    rec.tree = (rec.bm || []).map((b) => (typeof b === 'number' ? { title: 'Page ' + b, page: b, children: [] } : { title: b.name || 'Page ' + b.p, page: b.p, children: [] }));
    if (rec.tree.length) rec.treeDirty = true; delete rec.bm;
  }
  return rec.tree;
};
/* which tree to show: unsaved edits win; otherwise the file's own outline; legacy in-app bookmarks stay (marked "not in the PDF yet") */
A.ol.sync = (rec, fileTree) => {
  A.ol.migrate(rec); if (rec.treeDirty) return rec.tree;
  if (fileTree.length) rec.tree = fileTree; else if (rec.tree.length) rec.treeDirty = true;
  return rec.tree;
};
A.ol.destPage = async (pdf, dest) => {
  let d = dest; try { if (typeof d === 'string') d = await pdf.getDestination(d); } catch (e) { return null; } if (!Array.isArray(d)) return null; const r = d[0];
  if (typeof r === 'number') return r + 1; if (r && typeof r === 'object') { try { return (await pdf.getPageIndex(r)) + 1; } catch (e) { return null; } } return null;
};
A.ol.fromPdfjs = async (pdf) => {
  let o; try { o = await pdf.getOutline(); } catch (e) { return []; } if (!o) return [];
  const conv = async (items, depth) => Promise.all(items.map(async (it) => ({ title: String(it.title || '').replace(/\u0000/g, '').trim() || 'Untitled', page: it.dest ? await A.ol.destPage(pdf, it.dest) : null, url: it.url || undefined, children: depth < 8 ? await conv(it.items || [], depth + 1) : [] })));
  return conv(o, 1);
};
A.ol.flat = (tree) => { const out = []; const walk = (nodes, depth, parent) => nodes.forEach((n, i) => { out.push({ n, depth, parent, i, list: nodes }); walk(n.children || [], depth + 1, n); }); walk(tree, 0, null); return out; };
A.ol.depthOf = (n) => 1 + Math.max(0, ...(n.children || []).map(A.ol.depthOf));
A.ol.find = (tree, title) => { const f = A.ol.flat(tree).find((x) => x.n.title === title); return f && f.n; };
A.ol.count = (tree) => A.ol.flat(tree).length;
A.ol.validate = (arr, N) => {
  if (!Array.isArray(arr)) throw new Error('The file must contain a list of bookmarks');
  const walk = (nodes, d) => nodes.map((x) => { if (!x || typeof x !== 'object') throw new Error('Bad bookmark entry'); const p = parseInt(x.page); return { title: String(x.title == null ? '' : x.title).trim() || 'Untitled', page: p >= 1 && p <= N ? p : null, children: d < 6 && Array.isArray(x.children) ? walk(x.children, d + 1) : [] }; });
  return walk(arr, 1);
};
A.ol.toJson = (tree) => JSON.stringify(A.ol.clone(tree).map(function strip(n) { return { title: n.title, page: n.page, children: (n.children || []).map(strip) }; }), null, 2);

/* after page operations: items = new page order [{src, dup?, img?}]. Every bookmark keeps pointing at the same page content.
   mode: 'none' | 'copy' (also bookmark each copy of a bookmarked page) | 'all' (a bookmark for every duplicated page) */
A.ol.remap = (tree, items, mode = 'none') => {
  const canon = new Map(), copies = new Map(); let removed = 0, added = 0;
  items.forEach((it, i) => { if (it.img) return; if (!it.dup) { if (!canon.has(it.src)) canon.set(it.src, i + 1); } else (copies.get(it.src) || copies.set(it.src, []).get(it.src)).push(i + 1); });
  items.forEach((it, i) => { if (!it.img && it.dup && !canon.has(it.src)) canon.set(it.src, i + 1); });
  const walk = (nodes) => nodes.flatMap((n) => {
    const kids = walk(n.children || []); const np = n.page ? canon.get(n.page - 1) : null;
    if (n.page && !np) { removed++; return kids; } /* its page is gone: children move up one level */
    const res = [{ ...n, page: np || n.page, children: kids }];
    if (mode === 'copy' && n.page) for (const cp of copies.get(n.page - 1) || []) { res.push({ title: n.title + ' (copy)', page: cp, children: [] }); added++; }
    return res;
  });
  const out = walk(tree);
  if (mode === 'all') items.forEach((it, i) => { if (it.dup && !it.img) { out.push({ title: `Page ${it.src + 1} (copy)`, page: i + 1, children: [] }); added++; } });
  return { tree: out, removed, added, canon };
};
A.ol.dupDlg = async () => {
  let mode = 'copy';
  const r = await A.modal({ title: 'Bookmarks for duplicated pages', body: '<div class="seg" id="odm" style="flex-direction:column"><button data-m="copy" class="on">Copy the bookmarks of duplicated pages</button><button data-m="all">Add a bookmark for every duplicated page</button><button data-m="none">Do not add any bookmarks</button></div><div style="font-size:12px;color:var(--tx2);margin-top:10px;line-height:1.7">Existing bookmarks always keep pointing to the right pages.</div>', actions: [{ k: 'ok', label: 'Continue', p: 1 }], onOpen: (o) => { $('#odm', o).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.m; $$('#odm button', o).forEach((x) => x.classList.toggle('on', x === b)); }; }, collect: () => mode });
  return r.k === 'ok' ? r.v : 'copy';
};

/* write the tree into a pdf-lib document as a real /Outlines tree (titles stored as UTF-16BE with BOM) */
A.ol.write = (doc, tree) => {
  const { PDFName, PDFNumber, PDFHexString, PDFString, PDFRef, PDFDict, PDFNull } = PDFLib; const ctx = doc.context, cat = doc.catalog, N = (s) => PDFName.of(s);
  const removeOld = () => {
    const old = cat.get(N('Outlines')); if (!(old instanceof PDFRef)) return; const seen = new Set();
    const delList = (first) => { let cur = first; while (cur instanceof PDFRef && !seen.has(cur.objectNumber)) { seen.add(cur.objectNumber); const nd = ctx.lookup(cur); const next = nd instanceof PDFDict ? nd.get(N('Next')) : null; if (nd instanceof PDFDict) delList(nd.get(N('First'))); ctx.delete(cur); cur = next; } };
    const root = ctx.lookup(old); if (root instanceof PDFDict) delList(root.get(N('First'))); ctx.delete(old);
  };
  removeOld(); if (!tree || !tree.length) { cat.delete(N('Outlines')); return 0; }
  const pages = doc.getPages(), rootRef = ctx.nextRef(); const desc = (n) => (n.children || []).reduce((s, c) => s + 1 + desc(c), 0);
  const build = (nodes, parentRef) => {
    const refs = nodes.map(() => ctx.nextRef());
    nodes.forEach((n, i) => {
      const d = ctx.obj({}); d.set(N('Title'), PDFHexString.fromText(n.title || ' ')); d.set(N('Parent'), parentRef);
      if (i > 0) d.set(N('Prev'), refs[i - 1]); if (i < nodes.length - 1) d.set(N('Next'), refs[i + 1]);
      if (n.page && pages[n.page - 1]) d.set(N('Dest'), ctx.obj([pages[n.page - 1].ref, N('XYZ'), PDFNull, PDFNull, PDFNull]));
      else if (n.url) d.set(N('A'), ctx.obj({ S: 'URI', URI: PDFString.of(encodeURI(n.url)) }));
      if (n.children && n.children.length) { const k = build(n.children, refs[i]); d.set(N('First'), k.first); d.set(N('Last'), k.last); d.set(N('Count'), PDFNumber.of(desc(n))); }
      ctx.assign(refs[i], d);
    });
    return { first: refs[0], last: refs[refs.length - 1] };
  };
  const k = build(tree, rootRef); const root = ctx.obj({ Type: 'Outlines' }); root.set(N('First'), k.first); root.set(N('Last'), k.last); root.set(N('Count'), PDFNumber.of(tree.reduce((s, n) => s + 1 + desc(n), 0)));
  ctx.assign(rootRef, root); cat.set(N('Outlines'), rootRef); cat.set(N('PageMode'), N('UseOutlines')); return A.ol.count(tree);
};
