// node tools/scope-design-css.js <design/styles.css> renderer/shared/le-debate.css
// Scope Claude Design's stylesheet under .led: every selector, :root's variables and every @keyframes name.
const fs = require('fs');
const [src, out] = process.argv.slice(2);
let css = fs.readFileSync(src, 'utf8').replace(/\/\*[\s\S]*?\*\//g, () => '');
const names = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
// parse into a tree of blocks
let i = 0;
function parse(end) {
  const items = [];
  while (i < css.length) {
    const open = css.indexOf('{', i), close = css.indexOf('}', i);
    if (close !== -1 && (open === -1 || close < open)) { const rest = css.slice(i, close).trim(); if (rest) items.push({ decl: rest }); i = close + 1; return items; }
    if (open === -1) break;
    const head = css.slice(i, open).trim(); i = open + 1;
    if (/^@keyframes/.test(head) || !/^@/.test(head) && false) items.push({ head, raw: grabRaw() });
    else if (/^@(media|supports)/.test(head)) items.push({ head, kids: parse() });
    else items.push({ head, body: grabRaw() });
  }
  return items;
}
function grabRaw() { let depth = 1, j = i; while (depth) { const c = css[j++]; if (c === '{') depth++; else if (c === '}') depth--; } const r = css.slice(i, j - 1); i = j; return r; }
const tree = parse();
const re = new RegExp(`(^|[\\s,:])(${names.join('|')})(?=[\\s,;]|$)`, 'g');
const anim = (body) => body.replace(/(animation(?:-name)?\s*:)([^;}]*)/g, (m, a, v) => a + v.replace(re, (x, pre, n) => pre + 'led-' + n));
const scope = (sel) => sel.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
  if (s === ':root') return '.led';
  if (/^(html|body)\b/.test(s)) return null;
  return '.led ' + s;
}).filter(Boolean).join(',\n');
function emit(items, ind = '') {
  return items.map((it) => {
    if (it.decl) return '';
    if (it.raw != null) return `${ind}${it.head.replace(/@keyframes\s+([\w-]+)/, '@keyframes led-$1')} {${it.raw}}\n`;
    if (it.kids) return `${ind}${it.head} {\n${emit(it.kids, ind + '  ')}${ind}}\n`;
    const s = scope(it.head); if (!s) return '';
    return `${ind}${s} {${anim(it.body)}}\n`;
  }).join('');
}
const header = `/* Lesser Evil's debate night, the green and purple look: Claude Design's projector screens (design/styles.css,
   2026-12-12), scoped under .led so nothing here touches the Vessels screens. Every selector starts .led, :root's
   variables live on .led, and every @keyframes is led-<name>. Regenerate from the design with the scope script rather
   than editing by hand where you can. */\n`;
fs.writeFileSync(out, header + emit(tree));
console.log('keyframes', names.length);
