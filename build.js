// Run:  node build.js
// 1) writes the website pages + app.html from site.config.json   2) writes the file lists and a new version into sw.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
require('./scripts/gen-site.js')();
const root = __dirname;
const skip = new Set(['downloads', '.well-known', 'sw.js', 'build.js', 'scripts', 'site.config.json', 'README.md', '.git', '.github', 'node_modules', 'package.json', 'package-lock.json', '.nojekyll', 'robots.txt', 'sitemap.xml', 'ads.txt', 'CNAME']);
const list = [];
(function walk(d) {
  for (const n of fs.readdirSync(d).sort()) {
    if (skip.has(n)) continue;
    const p = path.join(d, n);
    fs.statSync(p).isDirectory() ? walk(p) : list.push('./' + path.relative(root, p).split(path.sep).join('/'));
  }
})(root);
const OPT = (f) => /^\.\/lib\/(ocr|cmaps|standard_fonts|qpdf)\//.test(f); // big optional files are cached in the background
const core = list.filter((f) => !OPT(f)), opt = list.filter(OPT);
const h = crypto.createHash('sha1');
list.forEach((f) => h.update(f).update(fs.readFileSync(path.join(root, f))));
const ver = 'v' + h.digest('hex').slice(0, 10);
let sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${ver}';`)
  .replace(/\/\*CORE_START\*\/[\s\S]*?\/\*CORE_END\*\//, `/*CORE_START*/\n  './',\n  ${core.map((f) => JSON.stringify(f)).join(',\n  ')}\n  /*CORE_END*/`)
  .replace(/\/\*OPT_START\*\/[\s\S]*?\/\*OPT_END\*\//, `/*OPT_START*/\n  ${opt.map((f) => JSON.stringify(f)).join(',\n  ')}\n  /*OPT_END*/`);
fs.writeFileSync(path.join(root, 'sw.js'), sw);
console.log(`OK: ${core.length} core + ${opt.length} optional files — version ${ver}`);
