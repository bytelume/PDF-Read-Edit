'use strict';
/* Some PDFs open without a password but forbid editing (set by their author). pdf-lib cannot read those, so they are unlocked here with QPDF
   (compiled to WebAssembly, loaded only when needed). Nothing leaves the device. If a password is needed it must be supplied. */
A.loadQpdf = () => A._qp || (A._qp = new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'lib/qpdf/qpdf.js';
  s.onload = () => { try { Module({ locateFile: () => 'lib/qpdf/qpdf.wasm', noInitialRun: true, print: () => {}, printErr: () => {} }).then(res, rej); } catch (e) { rej(e); } };
  s.onerror = () => rej(new Error('Could not load the unlock tool')); document.head.appendChild(s);
}));
/* returns decrypted bytes (Uint8Array). password is optional. */
A.decryptPdf = async (bytes, password) => {
  const q = await A.loadQpdf(), id = Math.random().toString(36).slice(2), inp = `/in-${id}.pdf`, out = `/out-${id}.pdf`;
  q.FS.writeFile(inp, new Uint8Array(bytes));
  try {
    const args = password ? [`--password=${password}`] : [];
    let code = 0; try { code = q.callMain([...args, '--decrypt', inp, out]); } catch (e) { code = e && typeof e.status === 'number' ? e.status : 2; }
    if (code === 3 || code === 0) { try { return q.FS.readFile(out); } catch (e) { /* fall through */ } } /* 3 = finished with warnings */
    throw new Error('Could not unlock this PDF');
  } finally { try { q.FS.unlink(inp); } catch (e) { /* ignore */ } try { q.FS.unlink(out); } catch (e) { /* ignore */ } }
};
/* load with pdf-lib; restricted (encrypted) files are unlocked first */
A.pdfLoad = async (bytes, opts, password) => {
  try { return await PDFLib.PDFDocument.load(bytes, opts); }
  catch (e) { if (!/encrypt/i.test(String(e && e.message))) throw e; const plain = await A.decryptPdf(bytes, password); const d = await PDFLib.PDFDocument.load(plain, opts); d._plainBytes = plain; return d; }
};
/* cheap check: does the file declare an /Encrypt dictionary? */
A.hasEncrypt = async (blob) => /\/Encrypt\b/.test(await blob.slice(0, 4096).text()) || /\/Encrypt\b/.test(await blob.slice(Math.max(0, blob.size - 8192)).text());
