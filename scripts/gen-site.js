/* Generates the website pages (home, guides, about, privacy, terms, contact) and app.html from site.config.json.
   Run automatically by  node build.js  */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
module.exports = function genSite() {
  const root = path.join(__dirname, '..');
  const cfg = Object.assign({ name: 'PDF Reader', url: '', email: '', adsenseClient: '', googleClientId: '', updated: '' }, JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8')));
  const e = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const base = cfg.url.replace(/\/+$/, ''), N = cfg.name, ads = !!cfg.adsenseClient, email = cfg.email || 'YOUR-EMAIL@example.com';
  const gh = (/^https:\/\/([\w-]+)\.github\.io\/([\w.-]+)/.exec(cfg.url) || []), ghIssues = gh[1] ? `https://github.com/${gh[1]}/${gh[2]}/issues` : '';
  const ct = cfg.email ? `<a href="mailto:${e(email)}">${e(email)}</a>` : ghIssues ? `<a href="${ghIssues}" rel="noopener">our GitHub page (open an issue)</a>` : `<a href="mailto:${e(email)}">${e(email)}</a>`;
  if (!cfg.email && !ghIssues) console.warn('!! site.config.json: "email" is empty — the Contact and Privacy pages show a placeholder. Set it before publishing.');
  if (!cfg.url) console.warn('!! site.config.json: "url" is empty — sitemap.xml and canonical links are skipped.');
  const w = (f, s) => fs.writeFileSync(path.join(root, f), s);

  /* the service-worker registration stays written inline in the HTML (PWABuilder looks for it there); the CSP allows exactly this script by its hash */
  const REG = `
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(function (reg) { console.log('Service Worker registered, scope:', reg.scope); })
      .catch(function (err) { console.error('Service Worker registration failed:', err); });
  });
}
`;
  const H = "'sha256-" + crypto.createHash('sha256').update(REG, 'utf8').digest('base64') + "'";
  const AI = 'https://generativelanguage.googleapis.com https://api.anthropic.com https://api.openai.com';
  const G = !!cfg.googleClientId; /* optional Google sign-in + Drive sync */
  const cspApp = `default-src 'self'; script-src 'self' ${H} 'wasm-unsafe-eval'${G ? ' https://accounts.google.com/gsi/client' : ''}; style-src 'self' 'unsafe-inline'${G ? ' https://accounts.google.com/gsi/style' : ''}; img-src 'self' data: blob:${G ? ' https://*.googleusercontent.com' : ''}; font-src 'self' data:; connect-src 'self' blob: data: ${AI}${G ? ' https://www.googleapis.com https://accounts.google.com/gsi/' : ''}; worker-src 'self' blob:; frame-src blob: data:${G ? ' https://accounts.google.com/gsi/' : ''}; object-src 'none'; base-uri 'self'; form-action 'self'`;
  w('js/app-config.js', `window.APPCFG = ${JSON.stringify({ googleClientId: cfg.googleClientId || '' })};\n`);
  const cspSite = `default-src 'self'; script-src 'self' ${H}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`;
  const icons = `<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" type="image/png" href="icons/favicon-32.png">\n<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`;

  /* ---------- app.html : the web app ---------- */
  const scripts = ['lib/pdf.min.js', 'lib/pdf-lib.min.js', 'lib/mammoth.browser.min.js', 'lib/xlsx.full.min.js', 'lib/jszip.min.js', 'lib/docx.iife.js', 'lib/ocr/tesseract.min.js', 'js/app-config.js', 'js/core.js', 'js/decrypt.js', 'js/library.js', 'js/viewer.js', 'js/editor.js', 'js/outline.js', 'js/links.js', 'js/pages.js', 'js/bookmarks.js', 'js/linksui.js', 'js/ocr.js', 'js/tools.js', 'js/sync.js', 'js/main.js'];
  w('app.html', `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(N)}</title>
<meta name="description" content="Read, edit, merge, split and convert PDF files. Works offline; your files stay on your device.">
<meta name="theme-color" content="#f6f7fb">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${e(N)}">
<meta http-equiv="Content-Security-Policy" content="${cspApp}">
${icons}
<link rel="stylesheet" href="css/app.css">
</head>
<body>
<!-- Splash: the icon only, no square or frame -->
<div id="boot"><img src="icons/logo-splash.png" alt="" width="96" height="96"></div>
<div id="app"></div>
<noscript><p style="padding:24px;font-family:sans-serif">${e(N)} needs JavaScript. Please turn it on, or read about the app on the <a href="index.html">home page</a>.</p></noscript>

<!-- Service worker registration is written explicitly here in the HTML (PWABuilder looks for it in the page) -->
<script>${REG}</script>

${scripts.map((s) => `<script src="${s}"></script>`).join('\n')}
</body>
</html>
`);

  /* ---------- website pages ---------- */
  const nav = [['index.html', 'Home'], ['guides.html', 'Guides'], ['about.html', 'About']];
  const guides = [
    ['merge-pdf-files.html', 'How to merge PDF files', 'Combine several PDFs into one in the right order.'],
    ['organize-pdf-pages.html', 'How to reorder, rotate and delete PDF pages', 'Rearrange pages, duplicate them, insert images and keep links and bookmarks.'],
    ['scanned-arabic-pdf-to-text.html', 'Convert a scanned Arabic PDF to Word or text', 'Offline OCR for Arabic and English, with an optional AI mode.'],
    ['sign-and-annotate-pdf.html', 'How to sign, highlight and annotate a PDF', 'Draw a signature, highlight text, add notes and images.'],
  ];
  const page = ({ file, title, desc, body, adsOn }) => {
    const useAds = ads && adsOn;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<meta name="description" content="${e(desc)}">
<meta name="theme-color" content="#f6f7fb">
${base ? `<link rel="canonical" href="${base}/${file === 'index.html' ? '' : file}">\n` : ''}<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(desc)}">
<meta property="og:type" content="website">
${useAds ? '' : `<meta http-equiv="Content-Security-Policy" content="${cspSite}">\n`}${icons}
<link rel="stylesheet" href="css/site.css">
${useAds ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${e(cfg.adsenseClient)}" crossorigin="anonymous"></script>\n` : ''}</head>
<body>
<header class="s"><div><a class="brand" href="index.html"><img src="icons/icon-192.png" alt="" width="30" height="30">${e(N)}</a><nav>${nav.map(([h, t]) => `<a href="${h}">${t}</a>`).join('')}</nav><a class="btn" href="app.html">Open the app</a></div></header>
<main>
${body}
</main>
<footer class="s"><div><span>© ${new Date().getFullYear()} ${e(N)}</span><a href="privacy.html">Privacy policy</a><a href="terms.html">Terms of use</a><a href="contact.html">Contact</a><a href="about.html">About</a></div></footer>
<script>${REG}</script>
<script src="js/site.js"></script>
</body>
</html>
`;
  };
  const tools = [['Edit PDF', 'Highlight, draw, add text, images and signatures, then save as a new file.'], ['Organize pages', 'Reorder by dragging, rotate, delete, duplicate, extract and insert images.'], ['Merge PDF', 'Join several PDFs; every page is checked so none comes out blank.'], ['Split PDF', 'Pick pages from a file and save them as separate PDFs.'], ['Compress PDF', 'Reduce size by recompressing pages (strong modes turn pages into images).'], ['PDF to Word', 'Convert to .docx, with OCR for scanned or garbled Arabic text.'], ['PDF to Text / Markdown', 'Extract text as .txt or .md.'], ['Word to PDF', 'Convert .docx files to PDF.'], ['Text to PDF', 'Type or paste text and save it as a PDF.'], ['TXT to PDF', 'Convert .txt and .md files to PDF in one go.'], ['Images to PDF', 'Turn photos and scans into one PDF (A4, Letter or image size).'], ['PDF to Images', 'Export pages as PNG, JPG or WebP in a ZIP file.'], ['Page numbers', 'Add page numbers in the corner you choose.'], ['Watermark', 'Add a text watermark, Arabic supported.'], ['Remove protection', 'Make an unprotected copy of a PDF (text, links and bookmarks are kept) when you know its password.'], ['My signatures', 'Draw and keep signatures on your device.']];
  const faq = [['Is it free?', 'Yes. You can use every tool without an account.'], ['Are my files uploaded?', 'No. Files are opened and saved inside your browser on your own device. The only exception is the optional “AI text recognition”: if you choose it and add your own API key, the page images you pick are sent to the provider you selected.'], ['Does it work offline?', 'Yes. After the first visit the app is stored on your device and works without internet.'], ['Does it support Arabic?', 'Yes: Arabic search (ignoring diacritics), Arabic text in annotations and watermarks, and offline Arabic OCR.'], ['Can it really edit existing PDF text?', 'It can replace a line of text, but the old text is only covered, not deleted, and new text is added as an image. Use it for corrections, not to hide private information.']];
  const pages = [];
  pages.push({ file: 'index.html', title: `${N} — free PDF reader, editor and converter that works offline`, desc: 'Read, edit, merge, split, compress and convert PDF files in your browser. Arabic OCR, offline use, your files never leave your device.', adsOn: true, body: `<section class="hero"><h1>PDF reader, editor and converter — in your browser</h1><p>Open, annotate, merge, split, compress and convert PDF files. It works offline and your files stay on your device.</p><div class="btns"><a class="btn" href="app.html">Open the app</a><button class="btn o" id="installBtn" hidden>Install on this device</button><a class="btn o" href="guides.html">Read the guides</a></div></section>
<h2>What you can do</h2><div class="grid">${tools.map(([t, d]) => `<div class="card"><b>${e(t)}</b><span>${e(d)}</span></div>`).join('')}</div>
<h2>Built for privacy and for Arabic</h2><p>${e(N)} runs entirely in your browser. Documents are stored in your browser's own storage and are never uploaded to our servers. Arabic is a first-class language: search ignores diacritics, scanned Arabic pages can be read with an offline OCR model, and conversions use a bundled Arabic font so results look the same on every device.</p>
<h2>Frequently asked questions</h2>${faq.map(([q, a]) => `<details><summary>${e(q)}</summary><p>${e(a)}</p></details>`).join('')}
<h2>Guides</h2><ul>${guides.map(([f, t, d]) => `<li><a href="${f}">${e(t)}</a> — ${e(d)}</li>`).join('')}</ul>` });
  pages.push({ file: 'guides.html', title: `Guides — ${N}`, desc: 'Step-by-step guides for merging, organizing, signing and converting PDF files.', adsOn: true, body: `<h1>Guides</h1><p>Short, practical guides for the most common PDF tasks.</p><div class="grid">${guides.map(([f, t, d]) => `<a class="card" href="${f}" style="text-decoration:none;color:inherit"><b>${e(t)}</b><span>${e(d)}</span></a>`).join('')}</div>` });
  const guide = (file, title, desc, intro, steps, tips) => pages.push({ file, title: `${title} — ${N}`, desc, adsOn: true, body: `<h1>${e(title)}</h1><p>${intro}</p><h2>Steps</h2><ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol><h2>Good to know</h2><ul>${tips.map((s) => `<li>${s}</li>`).join('')}</ul><p><a class="btn" href="app.html">Open the app</a></p><p><a href="guides.html">← All guides</a></p>` });
  guide('merge-pdf-files.html', 'How to merge PDF files', 'Merge several PDF files into one document in the order you choose, in your browser and without uploading anything.', 'Merging joins several PDFs into a single file. In the app everything happens on your device, so private documents never leave it.', ['Open the app and go to <b>Tools → Merge PDF</b>.', 'Choose the PDFs from <b>My Files</b>, or tap <b>From device</b> to pick files from your phone or computer.', 'Reorder the list by dragging the handle or using the arrows; tap <b>Add more</b> to include other files.', 'Type a name and tap <b>Save</b>. The merged file appears in My Files.'], ['After merging, every page is checked. If one came out blank, it is replaced by a picture of the original page so nothing is lost.', 'PDFs that need a password to open cannot be merged: remove the protection first (Tools → Remove protection). Files that only forbid editing are unlocked automatically.', 'Bookmarks and links are kept: every file gets one bookmark named after it, with its own bookmarks inside.']);
  guide('organize-pdf-pages.html', 'How to reorder, rotate and delete PDF pages', 'Rearrange, rotate, duplicate and delete PDF pages, insert images and extract pages — with links and bookmarks kept in sync.', 'The page organizer shows every page as a thumbnail so you can fix the order of a scan or remove pages you do not need.', ['Open a PDF and tap <b>Organize</b> in the bottom bar.', 'Tap pages to select them, or press a round tick and slide across several pages. Press and hold a page (or drag with the mouse) to move it; selected pages move together.', 'Use <b>Rotate</b>, <b>Delete</b>, <b>Duplicate</b>, <b>Insert image</b> or <b>Extract</b>. With nothing selected, <b>Extract</b> asks for page numbers such as <b>1-5, 8 6-7</b>; the <b>Split</b> button turns every range into its own file.', 'Tap the check mark, choose to save as a new file or replace the current one.'], ['Internal links and bookmarks keep pointing to the same content after you move pages.', 'Pages are rearranged inside the original file, so form fields, page labels, layers, accessibility tags and attached files normally stay. In rare cases (for example a deleted page that is still referenced from somewhere) the app must build a clean copy instead; it then tells you what cannot be kept and saves the result as a new file so your original is safe.']);
  guide('scanned-arabic-pdf-to-text.html', 'Convert a scanned Arabic PDF to Word or text', 'Turn a scanned or garbled Arabic PDF into editable Word or text using offline OCR, with an optional AI mode.', 'Scanned books are pictures, so their text cannot be selected. OCR reads the picture and gives you editable text.', ['Go to <b>Tools → PDF to Word</b> (or <b>PDF to Text / MD</b>) and choose the file.', 'Leave <b>Text source</b> on <b>Auto</b>: the app reads the file\'s own text and uses OCR only on scanned or garbled pages.', 'Choose <b>Offline</b> and <b>Arabic + English</b>, then tap <b>Save</b>.', 'Open the saved file from My Files, or download it.'], ['Offline OCR works without internet but is slower and less exact on decorated or very low-quality pages.', 'The optional <b>AI</b> engine is more accurate for books; it sends the page images to the provider you choose with your own API key, so use it only for documents you are happy to share with that provider.', 'Always proofread — especially names, numbers and Qur\'anic or religious texts.']);
  guide('sign-and-annotate-pdf.html', 'How to sign, highlight and annotate a PDF', 'Draw a signature, highlight text, underline, write notes and add images to a PDF, then save a copy.', 'The editor lets you mark up a PDF without changing the original unless you choose to.', ['Open a PDF and tap <b>Edit</b>.', 'Pick a tool: <b>Highlight</b>, <b>Line</b>, <b>Draw</b>, <b>Text</b>, <b>Signature</b> or <b>Image</b>.', 'Tap an item to move or resize it; use Undo and Redo as needed.', 'Tap the check mark and choose <b>Save as a new file</b> (recommended) or replace the current file.'], ['A drawn signature is an image placed on the page. It is not a certified digital signature.', '<b>Replace text</b> covers the old text with a box in the background colour and adds the new text on top. The old text is still inside the file, so do not rely on it to hide private information.', 'Added text is stored as an image, so it cannot be selected or searched afterwards.']);
  pages.push({ file: 'about.html', title: `About — ${N}`, desc: `About ${N}, a free offline PDF reader and editor that keeps your files on your device.`, adsOn: false, body: `<h1>About ${e(N)}</h1><p>${e(N)} is a free PDF reader, editor and converter that runs entirely in your browser. It was built for people who work with PDF files every day — students, teachers and freelancers — and who need Arabic to work properly.</p><h2>Principles</h2><ul><li><b>Private by design:</b> no accounts, no uploads, no tracking inside the app.</li><li><b>Works offline:</b> install it once and use it anywhere.</li><li><b>Honest tools:</b> where a tool has limits, the app and the guides say so.</li></ul><p>Questions or feedback? See the <a href="contact.html">contact page</a>.</p>` });
  pages.push({ file: 'contact.html', title: `Contact — ${N}`, desc: `Contact the ${N} team for help, feedback or privacy questions.`, adsOn: false, body: `<h1>Contact</h1><p>For help, bug reports, feedback or privacy requests, write to ${ct}. We try to reply within a few working days.</p><p>Please do not send confidential documents by email; describe the problem and the type of file instead.</p>` });
  pages.push({ file: 'terms.html', title: `Terms of use — ${N}`, desc: `Terms of use for ${N}.`, adsOn: false, body: `<h1>Terms of use</h1><p>Last updated: ${e(cfg.updated)}</p><p>By using ${e(N)} you agree to these terms.</p><h2>Your files</h2><p>You are responsible for the files you open and for having the right to use them. Files are processed on your device. Keep your own backups; clearing your browser data removes files stored inside the app.</p><h2>No warranty</h2><p>The app is provided “as is”, without warranties of any kind. Conversion, OCR and editing results can contain errors, so check important documents before relying on them. A drawn signature is not a certified digital signature.</p><h2>Acceptable use</h2><p>Do not use the app for unlawful purposes, to infringe others' rights, or to remove protection from files you are not allowed to open.</p><h2>Changes</h2><p>We may update the app and these terms. Continued use means you accept the updated terms.</p><h2>Contact</h2><p>${ct}</p>` });
  pages.push({ file: 'privacy.html', title: `Privacy policy — ${N}`, desc: `How ${N} handles your files and data.`, adsOn: false, body: `<h1>Privacy policy</h1><p>Last updated: ${e(cfg.updated)}</p>
<h2>The app (app.html)</h2><ul><li><b>Your files</b> are opened, edited and stored on your own device (browser storage). They are not uploaded to our servers.</li><li><b>Settings</b> (theme, view options) are stored in your browser.</li><li><b>No analytics, no advertising and no tracking</b> run inside the app.</li><li><b>Device folders:</b> if you link a folder or file, the browser keeps a permission handle; the files are read only when you open them.</li></ul>
<h2>Optional Google sign-in and sync</h2><p>${G ? 'If you sign in with Google, the app can copy your files and folder list to the hidden “app data” area of your own Google Drive so they appear on your other devices. That area is private to this app; we never receive your files and have no server. The app only asks for access to its own app-data folder, not to the rest of your Drive. Syncing runs by itself while you are signed in and the Google permission is still active; when it has expired the app waits until you tap the account button (you can turn automatic syncing off in the account menu). Signing out stops syncing; the copies in your Drive can be removed from Google Account → Manage third-party access.' : 'Google sign-in and sync are not enabled.'}</p>\n<h2>Optional AI text recognition</h2><p>If you choose the “AI” engine and enter your own API key, the images of the pages you selected are sent directly from your device to the provider you chose (OpenAI, Google Gemini or Anthropic) to read the text. We do not receive them. The provider's own privacy terms apply. The key is kept only for the current session unless you tick “Remember the key on this device”. You can remove it at any time in Settings.</p>
<h2>This website</h2><p>The hosting provider may keep standard server logs (such as IP address and browser type) for security. ${ads ? 'Some website pages (home page and guides, never the app) show advertisements provided by Google AdSense. Google and its partners may use cookies to show ads based on your previous visits. You can manage this at <a href="https://adssettings.google.com" rel="noopener">Google Ads Settings</a> or <a href="https://www.aboutads.info" rel="noopener">aboutads.info</a>. Where required by law, a consent choice is shown first.' : 'The website pages currently show no advertising.'}</p>
<h2>Your choices and deleting data</h2><p>To delete everything the app stores, clear this site's data in your browser settings, or use the bin and delete options inside the app.</p>
<h2>Children</h2><p>The app is not directed at children under 13 and does not knowingly collect personal data.</p>
<h2>Contact</h2><p>Questions about privacy: ${ct}</p>` });
  pages.forEach((p) => w(p.file, page(p)));

  /* ---------- robots / sitemap / ads.txt ---------- */
  w('robots.txt', `User-agent: *\nAllow: /\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ''}`);
  if (base) w('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${base}/${p.file === 'index.html' ? '' : p.file}</loc></url>`).join('\n')}\n</urlset>\n`); else if (fs.existsSync(path.join(root, 'sitemap.xml'))) fs.unlinkSync(path.join(root, 'sitemap.xml'));
  if (ads) w('ads.txt', `google.com, ${cfg.adsenseClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`); else if (fs.existsSync(path.join(root, 'ads.txt'))) fs.unlinkSync(path.join(root, 'ads.txt'));
  console.log(`site: ${pages.length + 1} pages written (ads ${ads ? 'ON' : 'off'})`);
};
