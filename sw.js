/* Service Worker — do not edit the lists by hand: run  node build.js  after any change.
   CORE files are stored when the app is installed (the app then works offline).
   OPTIONAL files (OCR models, CJK maps, PDF fonts) are stored in the background so a slow connection can never break the install. */
const VERSION = 'vfb99316323';
const CACHE = 'pdfreader-' + VERSION;
const SHARE = 'pdfreader-share';
const CORE = [/*CORE_START*/
  './',
  "./about.html",
  "./app.html",
  "./contact.html",
  "./css/app.css",
  "./css/site.css",
  "./guides.html",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/logo-splash.png",
  "./icons/maskable-192.png",
  "./icons/maskable-512.png",
  "./index.html",
  "./js/app-config.js",
  "./js/bookmarks.js",
  "./js/core.js",
  "./js/decrypt.js",
  "./js/editor.js",
  "./js/library.js",
  "./js/links.js",
  "./js/linksui.js",
  "./js/main.js",
  "./js/ocr.js",
  "./js/outline.js",
  "./js/pages.js",
  "./js/site.js",
  "./js/sync.js",
  "./js/tools.js",
  "./js/viewer.js",
  "./lib/docx.iife.js",
  "./lib/fonts/LICENSE_OFL",
  "./lib/fonts/NotoNaskhArabic.woff2",
  "./lib/jszip.min.js",
  "./lib/mammoth.browser.min.js",
  "./lib/pdf-lib.min.js",
  "./lib/pdf.min.js",
  "./lib/pdf.worker.min.js",
  "./lib/xlsx.full.min.js",
  "./manifest.webmanifest",
  "./merge-pdf-files.html",
  "./organize-pdf-pages.html",
  "./privacy.html",
  "./scanned-arabic-pdf-to-text.html",
  "./sign-and-annotate-pdf.html",
  "./terms.html"
  /*CORE_END*/];
const OPTIONAL = [/*OPT_START*/
  "./lib/cmaps/78-EUC-H.bcmap",
  "./lib/cmaps/78-EUC-V.bcmap",
  "./lib/cmaps/78-H.bcmap",
  "./lib/cmaps/78-RKSJ-H.bcmap",
  "./lib/cmaps/78-RKSJ-V.bcmap",
  "./lib/cmaps/78-V.bcmap",
  "./lib/cmaps/78ms-RKSJ-H.bcmap",
  "./lib/cmaps/78ms-RKSJ-V.bcmap",
  "./lib/cmaps/83pv-RKSJ-H.bcmap",
  "./lib/cmaps/90ms-RKSJ-H.bcmap",
  "./lib/cmaps/90ms-RKSJ-V.bcmap",
  "./lib/cmaps/90msp-RKSJ-H.bcmap",
  "./lib/cmaps/90msp-RKSJ-V.bcmap",
  "./lib/cmaps/90pv-RKSJ-H.bcmap",
  "./lib/cmaps/90pv-RKSJ-V.bcmap",
  "./lib/cmaps/Add-H.bcmap",
  "./lib/cmaps/Add-RKSJ-H.bcmap",
  "./lib/cmaps/Add-RKSJ-V.bcmap",
  "./lib/cmaps/Add-V.bcmap",
  "./lib/cmaps/Adobe-CNS1-0.bcmap",
  "./lib/cmaps/Adobe-CNS1-1.bcmap",
  "./lib/cmaps/Adobe-CNS1-2.bcmap",
  "./lib/cmaps/Adobe-CNS1-3.bcmap",
  "./lib/cmaps/Adobe-CNS1-4.bcmap",
  "./lib/cmaps/Adobe-CNS1-5.bcmap",
  "./lib/cmaps/Adobe-CNS1-6.bcmap",
  "./lib/cmaps/Adobe-CNS1-UCS2.bcmap",
  "./lib/cmaps/Adobe-GB1-0.bcmap",
  "./lib/cmaps/Adobe-GB1-1.bcmap",
  "./lib/cmaps/Adobe-GB1-2.bcmap",
  "./lib/cmaps/Adobe-GB1-3.bcmap",
  "./lib/cmaps/Adobe-GB1-4.bcmap",
  "./lib/cmaps/Adobe-GB1-5.bcmap",
  "./lib/cmaps/Adobe-GB1-UCS2.bcmap",
  "./lib/cmaps/Adobe-Japan1-0.bcmap",
  "./lib/cmaps/Adobe-Japan1-1.bcmap",
  "./lib/cmaps/Adobe-Japan1-2.bcmap",
  "./lib/cmaps/Adobe-Japan1-3.bcmap",
  "./lib/cmaps/Adobe-Japan1-4.bcmap",
  "./lib/cmaps/Adobe-Japan1-5.bcmap",
  "./lib/cmaps/Adobe-Japan1-6.bcmap",
  "./lib/cmaps/Adobe-Japan1-UCS2.bcmap",
  "./lib/cmaps/Adobe-Korea1-0.bcmap",
  "./lib/cmaps/Adobe-Korea1-1.bcmap",
  "./lib/cmaps/Adobe-Korea1-2.bcmap",
  "./lib/cmaps/Adobe-Korea1-UCS2.bcmap",
  "./lib/cmaps/B5-H.bcmap",
  "./lib/cmaps/B5-V.bcmap",
  "./lib/cmaps/B5pc-H.bcmap",
  "./lib/cmaps/B5pc-V.bcmap",
  "./lib/cmaps/CNS-EUC-H.bcmap",
  "./lib/cmaps/CNS-EUC-V.bcmap",
  "./lib/cmaps/CNS1-H.bcmap",
  "./lib/cmaps/CNS1-V.bcmap",
  "./lib/cmaps/CNS2-H.bcmap",
  "./lib/cmaps/CNS2-V.bcmap",
  "./lib/cmaps/ETHK-B5-H.bcmap",
  "./lib/cmaps/ETHK-B5-V.bcmap",
  "./lib/cmaps/ETen-B5-H.bcmap",
  "./lib/cmaps/ETen-B5-V.bcmap",
  "./lib/cmaps/ETenms-B5-H.bcmap",
  "./lib/cmaps/ETenms-B5-V.bcmap",
  "./lib/cmaps/EUC-H.bcmap",
  "./lib/cmaps/EUC-V.bcmap",
  "./lib/cmaps/Ext-H.bcmap",
  "./lib/cmaps/Ext-RKSJ-H.bcmap",
  "./lib/cmaps/Ext-RKSJ-V.bcmap",
  "./lib/cmaps/Ext-V.bcmap",
  "./lib/cmaps/GB-EUC-H.bcmap",
  "./lib/cmaps/GB-EUC-V.bcmap",
  "./lib/cmaps/GB-H.bcmap",
  "./lib/cmaps/GB-V.bcmap",
  "./lib/cmaps/GBK-EUC-H.bcmap",
  "./lib/cmaps/GBK-EUC-V.bcmap",
  "./lib/cmaps/GBK2K-H.bcmap",
  "./lib/cmaps/GBK2K-V.bcmap",
  "./lib/cmaps/GBKp-EUC-H.bcmap",
  "./lib/cmaps/GBKp-EUC-V.bcmap",
  "./lib/cmaps/GBT-EUC-H.bcmap",
  "./lib/cmaps/GBT-EUC-V.bcmap",
  "./lib/cmaps/GBT-H.bcmap",
  "./lib/cmaps/GBT-V.bcmap",
  "./lib/cmaps/GBTpc-EUC-H.bcmap",
  "./lib/cmaps/GBTpc-EUC-V.bcmap",
  "./lib/cmaps/GBpc-EUC-H.bcmap",
  "./lib/cmaps/GBpc-EUC-V.bcmap",
  "./lib/cmaps/H.bcmap",
  "./lib/cmaps/HKdla-B5-H.bcmap",
  "./lib/cmaps/HKdla-B5-V.bcmap",
  "./lib/cmaps/HKdlb-B5-H.bcmap",
  "./lib/cmaps/HKdlb-B5-V.bcmap",
  "./lib/cmaps/HKgccs-B5-H.bcmap",
  "./lib/cmaps/HKgccs-B5-V.bcmap",
  "./lib/cmaps/HKm314-B5-H.bcmap",
  "./lib/cmaps/HKm314-B5-V.bcmap",
  "./lib/cmaps/HKm471-B5-H.bcmap",
  "./lib/cmaps/HKm471-B5-V.bcmap",
  "./lib/cmaps/HKscs-B5-H.bcmap",
  "./lib/cmaps/HKscs-B5-V.bcmap",
  "./lib/cmaps/Hankaku.bcmap",
  "./lib/cmaps/Hiragana.bcmap",
  "./lib/cmaps/KSC-EUC-H.bcmap",
  "./lib/cmaps/KSC-EUC-V.bcmap",
  "./lib/cmaps/KSC-H.bcmap",
  "./lib/cmaps/KSC-Johab-H.bcmap",
  "./lib/cmaps/KSC-Johab-V.bcmap",
  "./lib/cmaps/KSC-V.bcmap",
  "./lib/cmaps/KSCms-UHC-H.bcmap",
  "./lib/cmaps/KSCms-UHC-HW-H.bcmap",
  "./lib/cmaps/KSCms-UHC-HW-V.bcmap",
  "./lib/cmaps/KSCms-UHC-V.bcmap",
  "./lib/cmaps/KSCpc-EUC-H.bcmap",
  "./lib/cmaps/KSCpc-EUC-V.bcmap",
  "./lib/cmaps/Katakana.bcmap",
  "./lib/cmaps/LICENSE",
  "./lib/cmaps/NWP-H.bcmap",
  "./lib/cmaps/NWP-V.bcmap",
  "./lib/cmaps/RKSJ-H.bcmap",
  "./lib/cmaps/RKSJ-V.bcmap",
  "./lib/cmaps/Roman.bcmap",
  "./lib/cmaps/UniCNS-UCS2-H.bcmap",
  "./lib/cmaps/UniCNS-UCS2-V.bcmap",
  "./lib/cmaps/UniCNS-UTF16-H.bcmap",
  "./lib/cmaps/UniCNS-UTF16-V.bcmap",
  "./lib/cmaps/UniCNS-UTF32-H.bcmap",
  "./lib/cmaps/UniCNS-UTF32-V.bcmap",
  "./lib/cmaps/UniCNS-UTF8-H.bcmap",
  "./lib/cmaps/UniCNS-UTF8-V.bcmap",
  "./lib/cmaps/UniGB-UCS2-H.bcmap",
  "./lib/cmaps/UniGB-UCS2-V.bcmap",
  "./lib/cmaps/UniGB-UTF16-H.bcmap",
  "./lib/cmaps/UniGB-UTF16-V.bcmap",
  "./lib/cmaps/UniGB-UTF32-H.bcmap",
  "./lib/cmaps/UniGB-UTF32-V.bcmap",
  "./lib/cmaps/UniGB-UTF8-H.bcmap",
  "./lib/cmaps/UniGB-UTF8-V.bcmap",
  "./lib/cmaps/UniJIS-UCS2-H.bcmap",
  "./lib/cmaps/UniJIS-UCS2-HW-H.bcmap",
  "./lib/cmaps/UniJIS-UCS2-HW-V.bcmap",
  "./lib/cmaps/UniJIS-UCS2-V.bcmap",
  "./lib/cmaps/UniJIS-UTF16-H.bcmap",
  "./lib/cmaps/UniJIS-UTF16-V.bcmap",
  "./lib/cmaps/UniJIS-UTF32-H.bcmap",
  "./lib/cmaps/UniJIS-UTF32-V.bcmap",
  "./lib/cmaps/UniJIS-UTF8-H.bcmap",
  "./lib/cmaps/UniJIS-UTF8-V.bcmap",
  "./lib/cmaps/UniJIS2004-UTF16-H.bcmap",
  "./lib/cmaps/UniJIS2004-UTF16-V.bcmap",
  "./lib/cmaps/UniJIS2004-UTF32-H.bcmap",
  "./lib/cmaps/UniJIS2004-UTF32-V.bcmap",
  "./lib/cmaps/UniJIS2004-UTF8-H.bcmap",
  "./lib/cmaps/UniJIS2004-UTF8-V.bcmap",
  "./lib/cmaps/UniJISPro-UCS2-HW-V.bcmap",
  "./lib/cmaps/UniJISPro-UCS2-V.bcmap",
  "./lib/cmaps/UniJISPro-UTF8-V.bcmap",
  "./lib/cmaps/UniJISX0213-UTF32-H.bcmap",
  "./lib/cmaps/UniJISX0213-UTF32-V.bcmap",
  "./lib/cmaps/UniJISX02132004-UTF32-H.bcmap",
  "./lib/cmaps/UniJISX02132004-UTF32-V.bcmap",
  "./lib/cmaps/UniKS-UCS2-H.bcmap",
  "./lib/cmaps/UniKS-UCS2-V.bcmap",
  "./lib/cmaps/UniKS-UTF16-H.bcmap",
  "./lib/cmaps/UniKS-UTF16-V.bcmap",
  "./lib/cmaps/UniKS-UTF32-H.bcmap",
  "./lib/cmaps/UniKS-UTF32-V.bcmap",
  "./lib/cmaps/UniKS-UTF8-H.bcmap",
  "./lib/cmaps/UniKS-UTF8-V.bcmap",
  "./lib/cmaps/V.bcmap",
  "./lib/cmaps/WP-Symbol.bcmap",
  "./lib/ocr/lang/ara.traineddata.gz",
  "./lib/ocr/lang/eng.traineddata.gz",
  "./lib/ocr/tesseract-core-lstm.wasm.js",
  "./lib/ocr/tesseract-core-simd-lstm.wasm.js",
  "./lib/ocr/tesseract.min.js",
  "./lib/ocr/worker.min.js",
  "./lib/qpdf/LICENSE-qpdf-wasm.txt",
  "./lib/qpdf/qpdf.js",
  "./lib/qpdf/qpdf.wasm",
  "./lib/standard_fonts/FoxitDingbats.pfb",
  "./lib/standard_fonts/FoxitFixed.pfb",
  "./lib/standard_fonts/FoxitFixedBold.pfb",
  "./lib/standard_fonts/FoxitFixedBoldItalic.pfb",
  "./lib/standard_fonts/FoxitFixedItalic.pfb",
  "./lib/standard_fonts/FoxitSerif.pfb",
  "./lib/standard_fonts/FoxitSerifBold.pfb",
  "./lib/standard_fonts/FoxitSerifBoldItalic.pfb",
  "./lib/standard_fonts/FoxitSerifItalic.pfb",
  "./lib/standard_fonts/FoxitSymbol.pfb",
  "./lib/standard_fonts/LICENSE_FOXIT",
  "./lib/standard_fonts/LICENSE_LIBERATION",
  "./lib/standard_fonts/LiberationSans-Bold.ttf",
  "./lib/standard_fonts/LiberationSans-BoldItalic.ttf",
  "./lib/standard_fonts/LiberationSans-Italic.ttf",
  "./lib/standard_fonts/LiberationSans-Regular.ttf"
  /*OPT_END*/];

self.addEventListener('install', (e) => {
  // cache:'reload' = always fetch fresh copies from the server so an update can't store stale files.
  // No automatic skipWaiting: a new version waits until the person agrees (see main.js), so a running page is never mixed with new files.
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(new Request(u, { cache: 'reload' }))))));
});

self.addEventListener('message', (e) => {
  const t = e.data && e.data.type;
  if (t === 'SKIP_WAITING') self.skipWaiting();
  if (t === 'CACHE_OPTIONAL') e.waitUntil(cacheOptional());
});

async function cacheOptional() {
  const c = await caches.open(CACHE);
  await Promise.allSettled(OPTIONAL.map(async (u) => { if (!(await c.match(u))) await c.add(new Request(u, { cache: 'reload' })); }));
}

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pdfreader-') && k !== CACHE && k !== SHARE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (url.origin !== location.origin) return; // other sites (optional AI provider, ads on website pages) go straight to the network; the page's CSP decides what is allowed
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) { e.respondWith(handleShare(req)); return; }
  if (req.method !== 'GET' || req.headers.has('range')) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(async (hit) => {
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.status === 200 && res.type === 'basic' && !url.pathname.includes('/downloads/')) { const c = await caches.open(CACHE); c.put(req, res.clone()).catch(() => {}); }
        return res;
      } catch (err) {
        if (req.mode === 'navigate') return (await caches.match('./app.html')) || Response.error();
        return new Response('', { status: 504 });
      }
    })
  );
});

async function handleShare(req) {
  try {
    const form = await req.formData(), files = form.getAll('files'), c = await caches.open(SHARE); let i = 0;
    for (const f of files) {
      if (!f || !f.name) continue;
      await c.put('/shared/' + (i++) + '/' + encodeURIComponent(f.name), new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
    }
  } catch (err) { /* ignore */ }
  return Response.redirect('./app.html?share=1', 303);
}
