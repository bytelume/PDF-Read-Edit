'use strict';
/* ===== Link tools: change a target (one or many), link outlines, quality report ===== */

/* choose a new target: page / relative offset / bookmark / web address / none */
A.linkDlg = async ({ N, tree, count = 1, cur = 1 }) => {
  const bms = A.ol.flat(tree || []).filter((x) => x.n.page); let type = 'page';
  const r = await A.modal({
    title: count > 1 ? `Change ${count} links` : 'Change link target',
    body: `<div class="seg" id="lt" style="flex-wrap:wrap"><button data-t="page" class="on">Page</button><button data-t="rel">Relative</button><button data-t="bookmark">Bookmark</button><button data-t="uri">Web link</button><button data-t="none">No link</button></div>
    <div class="lt" data-s="page"><label class="lbl">Go to page number (1 – ${N})</label><input id="lpg" type="number" min="1" max="${N}" value="${cur}"></div>
    <div class="lt" data-s="rel" hidden><label class="lbl">Pages forward (+) or back (−) from the page the link is on</label><div style="display:flex;gap:8px"><button class="btn" id="lm" style="flex:none;min-width:54px">−1</button><input id="lr" type="number" value="1" style="text-align:center"><button class="btn" id="lpl" style="flex:none;min-width:54px">+1</button></div><div class="hint">Duplicated pages re-aim automatically: a “+1” link always goes to the page after <b>its own copy</b>.</div></div>
    <div class="lt" data-s="bookmark" hidden><label class="lbl">Go to the page of the bookmark</label>${bms.length ? `<select id="lb">${bms.map((x, i) => `<option value="${i}">${'– '.repeat(x.depth)}${esc(x.n.title)}  (p.${x.n.page})</option>`).join('')}</select>` : '<div class="hint">This file has no bookmarks yet.</div>'}</div>
    <div class="lt" data-s="uri" hidden><label class="lbl">Web address</label><input id="lu" dir="ltr" placeholder="https://…"></div>
    <div class="lt" data-s="none" hidden><div class="hint">The link stays on the page but does nothing.</div></div>`,
    actions: [{ k: 'c', label: 'Cancel' }, { k: 'ok', label: 'Apply', p: 1 }],
    onOpen: (o) => {
      $('#lt', o).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.t; $$('#lt button', o).forEach((x) => x.classList.toggle('on', x === b)); $$('.lt', o).forEach((s) => (s.hidden = s.dataset.s !== type)); };
      const rel = $('#lr', o); $('#lm', o).onclick = () => (rel.value = (parseInt(rel.value) || 0) - 1); $('#lpl', o).onclick = () => (rel.value = (parseInt(rel.value) || 0) + 1);
    },
    collect: (o) => ({ type, page: parseInt($('#lpg', o).value), rel: parseInt($('#lr', o).value), bm: $('#lb', o) ? bms[+$('#lb', o).value] : null, uri: $('#lu', o).value.trim() }),
  });
  if (r.k !== 'ok') return null; const v = r.v;
  if (v.type === 'page') { if (!(v.page >= 1 && v.page <= N)) { A.toast(`Page must be between 1 and ${N}`); return null; } return { type: 'page', page: v.page }; }
  if (v.type === 'rel') { if (!v.rel) { A.toast('Enter a number other than 0'); return null; } return { type: 'rel', rel: v.rel }; }
  if (v.type === 'bookmark') { if (!v.bm) { A.toast('Choose a bookmark'); return null; } return { type: 'bookmark', title: v.bm.n.title }; }
  if (v.type === 'uri') { if (!v.uri) { A.toast('Type the web address'); return null; } const u = /^[a-z][a-z0-9+.-]*:/i.test(v.uri) ? v.uri : 'https://' + v.uri; if (!/^(https?|mailto|tel):/i.test(u)) { A.toast('Only http, https, mailto and tel addresses are allowed'); return null; } return { type: 'uri', uri: u }; }
  return { type: 'none' };
};

/* write the changes and save (as a new copy by default) */
A.linkSave = async (V, changes) => {
  const b = A.busy('Changing links…'); let res;
  try { res = await A.links.apply(V.bytes, changes, V.getTree()); } catch (e) { b.done(); console.error(e); A.toast('Could not change the links'); return false; } b.done();
  const blob = new Blob([res.bytes], { type: 'application/pdf' });
  const ok = await A.saveChoice({ rec: V.rec, blob, suffix: '-links.pdf', V, before: V.bytes.length, note: `${res.done} link(s) changed` }); if (ok) A.toast(`${res.done} link(s) changed`, 3000); return ok;
};
/* tapping one link while "change links" mode is on */
A.linkEditAt = async (V, i, a) => {
  const scan = await V.ensureScan(); const l = scan.links.find((x) => x.page === i && x.rect.every((v, k) => Math.abs(v - a.rect[k]) < 0.6));
  if (!l) return A.toast('Could not identify that link');
  const t = await A.linkDlg({ N: V.N, tree: V.getTree(), count: 1, cur: l.kind === 'page' ? l.target + 1 : V.cur }); if (!t) return;
  if (await A.linkSave(V, [{ page: l.page, k: l.k, target: t }])) V.linkEdit = false;
};

/* similar position = same place on the page (within 3% of the page size) — e.g. a “Next” button repeated on every page */
const similar = (a, b) => { const f = (l, k, d) => l.rect[k] / d; return Math.abs(f(a, 0, a.pw) - f(b, 0, b.pw)) < 0.03 && Math.abs(f(a, 2, a.pw) - f(b, 2, b.pw)) < 0.03 && Math.abs(f(a, 1, a.ph) - f(b, 1, b.ph)) < 0.03 && Math.abs(f(a, 3, a.ph) - f(b, 3, b.ph)) < 0.03; };
A.links.similar = similar;
const PROB = { notarget: ['No target', 'red'], range: ['Target missing / out of range', 'red'], small: ['Smaller than 80×80 px', 'amber'] };

A.linksManager = async (V) => {
  const b0 = A.busy('Reading links…'); let scan;
  try { scan = await A.links.scan(V.bytes, V.getTree()); await A.links.labels(scan.links, V.pdf, (p) => b0.set('Reading link labels…', p)); } catch (e) { b0.done(); console.error(e); return A.toast('Could not read the links'); } b0.done();
  V.scan = scan; const links = scan.links; if (!links.length) return A.toast('This file has no links');
  const sel = new Set(); let tab = 'links', q = '', limit = 150;
  const el = document.createElement('div'); el.className = 'screen';
  el.innerHTML = `<header class="top"><button class="ib" data-m="back">${A.ic('back')}</button><div class="ttl" style="font-size:18px">Links <small style="color:var(--tx2)">(${links.length})</small></div><button class="ib" data-m="outline" title="Show link outlines on the pages">${A.ic('eye')}</button></header>
  <div style="padding:0 14px"><div class="seg" id="mt"><button data-t="links" class="on">All links</button><button data-t="report" id="rtab">Check</button></div></div>
  <div class="sbody" style="padding-bottom:96px"><div id="mb"></div></div>
  <div id="mf" style="position:absolute;left:0;right:0;bottom:0;padding:12px 14px calc(12px + env(safe-area-inset-bottom));background:var(--bg)"><button class="btn p" data-m="change" style="width:100%;padding:15px">Change target…</button></div>`;
  const body = $('#mb', el), counts = () => ({ notarget: links.filter((l) => l.prob.includes('notarget')).length, range: links.filter((l) => l.prob.includes('range')).length, small: links.filter((l) => l.prob.includes('small')).length });
  const matches = (l) => { if (!q) return true; const s = q.toLowerCase(); return (l.label || '').toLowerCase().includes(s) || A.links.describe(l).toLowerCase().includes(s) || String(l.page + 1) === s; };
  const row = (l) => `<div class="srow lkrow" data-id="${l.id}" style="cursor:pointer"><span class="ck2 ${sel.has(l.id) ? 'on' : ''}">${A.ic('check')}</span><div style="flex:1;min-width:0"><div class="sn" dir="auto" style="font-size:14px">${esc(l.label || 'Link')}</div><div style="font-size:12px;color:var(--tx2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" dir="auto">p.${l.page + 1} → ${esc(A.links.describe(l))} ${l.prob.map((p) => `<span class="pill ${PROB[p][1]}">${PROB[p][0]}</span>`).join(' ')}</div></div></div>`;
  const render = () => {
    const c = counts(); $('#rtab', el).innerHTML = `Check${c.notarget + c.range + c.small ? ` <span class="pill red">${c.notarget + c.range + c.small}</span>` : ''}`; $$('#mt button', el).forEach((x) => x.classList.toggle('on', x.dataset.t === tab));
    $('#mf', el).hidden = tab !== 'links'; $('[data-m=change]', el).textContent = sel.size ? `Change target of ${sel.size} link${sel.size > 1 ? 's' : ''}…` : 'Select links to change';
    if (tab === 'links') {
      const list = links.filter(matches);
      body.innerHTML = `<input id="mq" value="${esc(q)}" placeholder="Search by name, target or page number" dir="auto" style="margin-bottom:10px"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"><button class="chip" data-m="all">${list.length && list.every((l) => sel.has(l.id)) ? 'Clear' : `Select all${q ? ' matching' : ''} (${list.length})`}</button><button class="chip" data-m="sim" ${sel.size === 1 ? '' : 'style="opacity:.45"'}>Select similar position</button>${sel.size ? '<button class="chip" data-m="clr">Clear selection</button>' : ''}</div><div class="hint" style="margin:0 2px 8px">${sel.size === 1 ? 'Tip: with one link selected, “Select similar position” picks the links in the same place on every page.' : ''}</div>${list.slice(0, limit).map(row).join('')}${list.length > limit ? `<button class="addbtn" data-m="more">Show more (${list.length - limit})</button>` : ''}${list.length ? '' : '<div class="empty" style="padding:30px">No links match</div>'}`;
      const mq = $('#mq', body); mq.oninput = () => { q = mq.value.trim(); const pos = mq.selectionStart; render(); const n = $('#mq', body); n.focus(); n.setSelectionRange(pos, pos); };
    } else {
      const c = counts(), total = c.notarget + c.range + c.small;
      body.innerHTML = `<div class="hint" style="margin:0 2px 10px">Checks every link: no target, a target that does not exist, and links smaller than 80×80 px on a 1620×2160 page (hard to tap).</div>${total ? '' : `<div class="empty">${A.ic('check')}<br>All ${links.length} links look good</div>`}` + Object.entries(PROB).map(([k, [name, col]]) => (c[k] ? `<div class="card"><div class="ch"><span class="pill ${col}">${c[k]}</span><span class="cn" style="margin-left:8px">${name}</span></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="chip" data-m="pick" data-k="${k}">Select these</button><button class="chip" data-m="show" data-k="${k}">Show on pages</button></div>${links.filter((l) => l.prob.includes(k)).slice(0, 8).map((l) => `<div class="srow" data-go="${l.page + 1}" style="cursor:pointer"><div style="flex:1;min-width:0"><div class="sn" dir="auto" style="font-size:14px">${esc(l.label || 'Link')}</div><div style="font-size:12px;color:var(--tx2)">p.${l.page + 1} · ${l.pxW}×${l.pxH} px · ${esc(A.links.describe(l))}</div></div>${A.ic('chR')}</div>`).join('')}${c[k] > 8 ? `<div class="hint">…and ${c[k] - 8} more (use “Select these”)</div>` : ''}</div>` : '')).join('');
    }
  };
  el.addEventListener('click', async (e) => {
    const g = e.target.closest('[data-go]'); if (g) { V.go(+g.dataset.go, true); return A.pop(); }
    const r = e.target.closest('.lkrow'); if (r) { const id = r.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id); return render(); }
    const t = e.target.closest('#mt button'); if (t) { tab = t.dataset.t; return render(); }
    const b = e.target.closest('[data-m]'); if (!b) return; const a = b.dataset.m;
    if (a === 'back') A.pop();
    else if (a === 'outline') { A.pop(); V.toggleShowLinks(true); }
    else if (a === 'more') { limit += 300; render(); }
    else if (a === 'clr') { sel.clear(); render(); }
    else if (a === 'all') { const list = links.filter(matches); if (list.every((l) => sel.has(l.id))) list.forEach((l) => sel.delete(l.id)); else list.forEach((l) => sel.add(l.id)); render(); }
    else if (a === 'sim') { if (sel.size !== 1) return A.toast('Select one link first'); const base = links.find((l) => l.id === [...sel][0]); links.filter((l) => similar(base, l)).forEach((l) => sel.add(l.id)); A.toast(`${sel.size} links in the same position`); render(); }
    else if (a === 'pick') { sel.clear(); links.filter((l) => l.prob.includes(b.dataset.k)).forEach((l) => sel.add(l.id)); tab = 'links'; q = ''; render(); }
    else if (a === 'show') { const k = b.dataset.k; A.pop(); await V.toggleShowLinks(true); const f = links.find((l) => l.prob.includes(k)); f && V.go(f.page + 1, true); }
    else if (a === 'change') {
      if (!sel.size) return A.toast('Select the links you want to change');
      const first = links.find((l) => sel.has(l.id)), t = await A.linkDlg({ N: V.N, tree: V.getTree(), count: sel.size, cur: first.kind === 'page' ? first.target + 1 : V.cur }); if (!t) return;
      const changes = links.filter((l) => sel.has(l.id)).map((l) => ({ page: l.page, k: l.k, target: t }));
      if (await A.linkSave(V, changes)) A.pop();
    }
  });
  A.push(el); render();
};
