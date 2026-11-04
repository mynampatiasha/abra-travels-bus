// Turns documentation/abra-master-plan.md into a printable HTML page with the master plan styles.
import fs from 'fs';

const [, , src, out, cssFrom] = process.argv;
const lib = fs.readFileSync(cssFrom, 'utf8');
const css = lib.slice(lib.indexOf('<style>'), lib.indexOf('</style>') + 8);
const lines = fs.readFileSync(src, 'utf8').replace(/\r/g, '').split('\n');

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])_([^_]+)_(?=$|[^\w])/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + esc(codes[i]) + '</code>');
}
const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

const html = [];
let i = 0;
while (i < lines.length) {
  const l = lines[i];
  if (/^```/.test(l)) {
    const buf = []; i++;
    while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
    i++; html.push('<pre>' + esc(buf.join('\n')) + '</pre>'); continue;
  }
  const h = l.match(/^(#{1,5}) (.*)$/);
  if (h) { html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
  if (/^\|/.test(l)) {
    const rows = [];
    while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
    const head = cells(rows[0]);
    const body = rows.slice(/^\|[\s:|-]+\|$/.test(rows[1] || '') ? 2 : 1);
    html.push('<table><thead><tr>' + head.map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
      body.map(r => '<tr>' + cells(r).map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
    continue;
  }
  if (/^>/.test(l)) {
    const buf = [];
    while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
    const t = buf.join(' ');
    const kind = /^\*\*Rule/.test(t) ? ' rule' : /^\*\*(Warning|Careful)/.test(t) ? ' warn' : '';
    html.push(`<div class="note${kind}">${inline(t)}</div>`); continue;
  }
  if (/^[-*] /.test(l) || /^\d+\. /.test(l)) {
    const ordered = /^\d+\. /.test(l), tag = ordered ? 'ol' : 'ul', re = ordered ? /^\d+\. / : /^[-*] /;
    const items = [];
    while (i < lines.length && re.test(lines[i])) items.push(lines[i++].replace(re, ''));
    html.push(`<${tag}>` + items.map(t => `<li>${inline(t)}</li>`).join('') + `</${tag}>`); continue;
  }
  if (!l.trim()) { i++; continue; }
  const buf = [];
  while (i < lines.length && lines[i].trim() && !/^(#{1,5} |\||>|```|[-*] |\d+\. )/.test(lines[i])) buf.push(lines[i++]);
  html.push('<p>' + inline(buf.join(' ')) + '</p>');
}

fs.writeFileSync(out, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Abra Travels: Master Build Plan</title>${css}</head><body>${html.join('\n')}</body></html>`);
console.log('html blocks', html.length);
