const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, 'dist');
const htmlPath = path.join(dist, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf-8');

const assetsDir = path.join(dist, 'assets');
const jsFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.js'));
const cssFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.css'));

// Remove ALL external script tags that reference our assets (any format)
// Handles: <script src="...">, <script type="module" src="...">, <script crossorigin src="..."> etc.
for (const js of jsFiles) {
  const escapedName = js.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const search = new RegExp(`<script[^>]*src=["'][^"']*${escapedName}["'][^>]*>\\s*</script>`, 'gi');
  html = html.replace(search, '');
}
for (const css of cssFiles) {
  const escapedName = css.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const search = new RegExp(`<link[^>]*href=["'][^"']*${escapedName}["'][^>]*>`, 'gi');
  html = html.replace(search, '');
}

// Build inline content to insert at end of <body>
let inline = '';

// ── Error-catching header (runs BEFORE the main bundle) ──
inline += `<script>
window.__renderErrors = [];
window.__renderStarted = Date.now();
window.onerror = function(erMsg, erUrl, erLine, erCol, erErr) {
  var obj = {msg: erMsg, url: erUrl, line: erLine, col: erCol, stack: erErr && erErr.stack, time: Date.now()};
  window.__renderErrors.push(obj);
  var ed = document.getElementById('__airtouch_errbox');
  if (ed) { ed.style.display = 'block'; ed.innerHTML += '<div style="border-bottom:1px solid #900;padding:2px 0">[' + new Date().toISOString().slice(11,19) + '] ' + (erMsg||'') + '</div>'; }
  return true;
};
window.addEventListener('unhandledrejection', function(erEv) {
  var r = erEv.reason;
  var obj = {msg: (r && (r.message || r)) + '', stack: r && r.stack, time: Date.now()};
  window.__renderErrors.push(obj);
  var ed = document.getElementById('__airtouch_errbox');
  if (ed) { ed.style.display = 'block'; ed.innerHTML += '<div style="border-bottom:1px solid #960;padding:2px 0">[UNHANDLED] ' + (r && (r.message || r)) + '</div>'; }
});
// Visible error box (hidden until first error)
var _ed = document.createElement('div');
_ed.id = '__airtouch_errbox';
_ed.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#c00;color:#fff;padding:8px;font:11px monospace;z-index:99999;display:none;max-height:180px;overflow-y:auto;white-space:pre-wrap;text-align:left';
document.body.appendChild(_ed);
console.log('[BOOT] Error catcher installed');
</script>\n`;

// ── Main bundle, wrapped in try-catch ──
for (const js of jsFiles) {
  const content = fs.readFileSync(path.join(assetsDir, js), 'utf-8');
  const escaped = content.replace(/<\/script/gi, '<\\/script');
  inline += `<script>try{${escaped}}catch(___e){var ___ed=document.getElementById('__airtouch_errbox');if(___ed){___ed.style.display='block';___ed.innerHTML+='<div style="background:#800;padding:4px;font-weight:bold">CRITICAL BUNDLE ERROR: '+___e.message+'</div><div style="font-size:10px;color:#fcc">'+(___e.stack||'').slice(0,600).replace(/</g,'&lt;')+'</div>';}window.__renderErrors.push({msg:___e.message,stack:___e.stack,time:Date.now()});}</script>\n`;
}
for (const css of cssFiles) {
  const content = fs.readFileSync(path.join(assetsDir, css), 'utf-8');
  inline += `<style>${content}</style>\n`;
}

// ── Post-check: report whether React mounted ──
inline += `<script>
(function(){
  var root = document.getElementById('root');
  var ok = root && root.children && root.children.length > 0;
  console.log('[BOOT] React mount check: root=' + !!root + ' hasChildren=' + ok);
  if (!ok) {
    var ed = document.getElementById('__airtouch_errbox');
    if (ed) {
      ed.style.display = 'block';
      ed.innerHTML += '<div style="background:#600;padding:4px;font-weight:bold">React did NOT render into root. Check errors above.</div>';
    }
  }
})();
</script>\n`;

// Insert before </body> so DOM is fully parsed when scripts run
html = html.replace('</body>', () => `${inline}</body>`);

fs.writeFileSync(htmlPath, html);
console.log(`Inlined ${jsFiles.length} JS + ${cssFiles.length} CSS into index.html`);
