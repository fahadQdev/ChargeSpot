// Builds the GitHub Pages version into docs/: the web client plus the in-browser API (web/demo.js).
// Run: npm run build:pages
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'docs');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const shim = (f) => path.join(root, 'web', 'shims', f);

esbuild.buildSync({
  entryPoints: [path.join(root, 'web', 'demo.js')],
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(out, 'demo-api.js'),
  alias: {
    'node:sqlite': shim('sqlite.js'),
    crypto: shim('crypto.js'),
    jsonwebtoken: shim('jsonwebtoken.js'),
    express: shim('express.js'),
    fs: shim('empty.js'),
    path: shim('empty.js'),
  },
  define: { 'process.env.JWT_SECRET': 'undefined', 'process.env.DB_PATH': 'undefined', 'process.env.PORT': 'undefined', 'process.argv': '[]' },
  logLevel: 'warning',
});

fs.copyFileSync(path.join(root, 'public', 'app.js'), path.join(out, 'app.js'));
fs.copyFileSync(path.join(root, 'public', 'styles.css'), path.join(out, 'styles.css'));
fs.cpSync(path.join(root, 'public', 'vendor'), path.join(out, 'vendor'), { recursive: true });
fs.cpSync(path.join(root, 'public', 'fonts'), path.join(out, 'fonts'), { recursive: true });
fs.copyFileSync(path.join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.js'), path.join(out, 'sql-wasm.js'));
fs.copyFileSync(path.join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm'), path.join(out, 'sql-wasm-browser.wasm'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');

// index.html: same page as the server version, plus the demo banner and the in-browser API.
let html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
// Version stamp on every file name, so phones and browsers load the new files after each release
// instead of an old cached copy.
const v = require('crypto').createHash('sha1')
  .update(['app.js', 'styles.css', 'demo-api.js'].map((f) => fs.readFileSync(path.join(out, f))).join('')).digest('hex').slice(0, 8);
html = html.replace('href="styles.css"', `href="styles.css?v=${v}"`);
html = html.replace('<script src="app.js"></script>', `<script src="sql-wasm.js?v=${v}"></script>
  <script src="demo-api.js?v=${v}"></script>
  <script>window.__apiReady.then(function () { var s = document.createElement('script'); s.src = 'app.js?v=${v}'; document.body.appendChild(s); })
    .catch(function (e) { document.getElementById('view').innerHTML = '<div class="card">The demo could not start: ' + e.message + '</div>'; });</script>`);
html = html.replace('<main id="view">', `<div class="demo-banner"><span class="long">Online demo: everything runs in your browser and the data is saved only on this device.</span><span class="short">Demo · data saved on this phone only</span> <button class="link" onclick="resetDemo()">Reset demo data</button></div>
  <main id="view">`);
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('GitHub Pages build written to docs/');
