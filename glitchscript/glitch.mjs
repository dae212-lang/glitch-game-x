#!/usr/bin/env node
/* Glitch Script command line. Same language as the site's playground, plus files and web calls. */
import fs from 'node:fs';
import readline from 'node:readline';

export const VERSION = '0.1.0';
const AF = Object.getPrototypeOf(async function () {}).constructor;
const ANSI = { cyan: 36, pink: 95, lime: 92, amber: 33, red: 91, blue: 94, green: 32, white: 97 };
const CC = (n, t) => '\u0003' + n + '\u0004' + t + '\u0005';

export function translate(src) {
  const st = []; let o = '', i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if ((c === '#' && n === '#') || (c === '/' && n === '/')) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; } const inner = src.slice(i + 1, j); st.push(c === '"' ? '"' + inner + '"' : '"' + inner.replace(/"/g, '\\"') + '"'); o += '\u0001' + (st.length - 1) + '\u0002'; i = j + 1; continue; }
    o += c; i++;
  }
  let t = o; const fns = []; t.replace(/\bfunc\s+([A-Za-z_]\w*)/g, (m, n) => fns.push(n));
  if (/\bbot\s+[A-Za-z_]\w*/.test(t)) throw new Error('"bot" is not supported yet.');
  t = t.replace(/\bfunc\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(->\s*[^{]+?)?\s*\{/g, (m, n, p) => 'async function ' + n + '(' + p.split(',').map(x => x.trim().split(/\s+/).pop()).filter(Boolean).join(', ') + ') {');
  fns.forEach(n => { t = t.replace(new RegExp('(?<!function\\s)(?<![\\w.])' + n + '\\s*\\(', 'g'), m => 'await ' + m); });
  t = t.replace(/\bboot\s*(\(\s*\))?\s*\{/, 'async function __boot() {');
  t = t.replace(/\bloop\s+forever\s*\{/g, 'while (true) {').replace(/\bloop\s+each\s+(\w+)\s+in\s+([^\n{]+?)\s*\{/g, 'for (const $1 of $2) {')
    .replace(/\bloop\s+(\w+)\s+from\s+([^\n{]+?)\s+down\s+to\s+([^\n{]+?)\s*\{/g, 'for (let $1 = $2; $1 >= ($3); $1--) {')
    .replace(/\bloop\s+(\w+)\s+from\s+([^\n{]+?)\s+to\s+([^\n{]+?)(?:\s+step\s+([^\n{]+?))?\s*\{/g, (m, v, a, b, s) => 'for (let ' + v + ' = ' + a + '; ' + v + ' <= (' + b + '); ' + v + ' += ' + (s || 1) + ') {')
    .replace(/\bloop\s+([^\n{]+?)\s+times\s*\{/g, (m, c) => 'for (let _i = 0; _i < (' + c + '); _i++) {');
  t = t.replace(/\blist\s*<[^>]*>\s*(\w+)\s*=\s*\{/g, 'let $1 = [').replace(/\b(num|words|flag|letter)\s+(\w+)/g, 'let $2').replace(/\blet\s+(\w+)\s*=\s*\[([^;]*?)\}\s*;/g, 'let $1 = [$2];');
  t = t.replace(/\bask\s+line\s+(\w+)\s*;/g, '$1 = await ask();').replace(/\bask\s+(\w+)\s*;/g, '$1 = await ask(); if ($1 !== "" && !isNaN($1)) $1 = Number($1);');
  t = t.replace(/(?<![\w.])(say|show)\b\s*([^;]*);/g, '$1($2);');
  t = t.replace(/\botherwise\s+if\b/g, 'else if').replace(/\belsewhen\b/g, 'else if').replace(/\botherwise\b/g, 'else').replace(/\bnot\b/g, '!').replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bon\b/g, 'true').replace(/\boff\b/g, 'false');
  t = t.replace(/\u0001(\d+)\u0002/g, (m, k) => st[+k]);
  return t + '\nawait __boot();';
}

export async function run(src, io) {
  const out = t => io.out(String(t));
  const say = (...a) => out(a.join(' ') + '\n'), show = (...a) => out(a.join(' '));
  const lib = {
    say, show, len: x => x.length, random: (a, b) => a + Math.floor(Math.random() * (b - a + 1)), wait: s => new Promise(r => setTimeout(r, s * 1000)),
    glitchy: w => w, upper: s => String(s).toUpperCase(), lower: s => String(s).toLowerCase(), banner: s => say(CC('cyan', '=== ' + s + ' ===')), ask: () => io.ask(),
    readfile: p => fs.readFileSync(String(p), 'utf8'), writefile: (p, d) => { fs.writeFileSync(String(p), String(d)); return true; }, appendfile: (p, d) => { fs.appendFileSync(String(p), String(d)); return true; },
    fileexists: p => fs.existsSync(String(p)), geturl: async u => { const r = await fetch(String(u)); return await r.text(); },
  };
  Object.keys(ANSI).forEach(n => lib[n] = t => CC(n, t));
  await new AF(...Object.keys(lib), translate(src))(...Object.values(lib));
}

const paint = (s, color) => s.replace(/\u0003(\w+)\u0004([\s\S]*?)\u0005/g, (m, n, t) => color && ANSI[n] ? '\u001b[' + ANSI[n] + 'm' + t + '\u001b[0m' : t);

export async function main(argv) {
  const a = argv.slice(2);
  if (!a.length || a[0] === '-h' || a[0] === '--help') { console.log('Glitch Script ' + VERSION + '\n\nUsage:\n  glitch <file.glt>     run a program\n  glitch --version\n  glitch --help\n\nExtra commands in this tool: readfile, writefile, appendfile, fileexists, geturl'); return a.length ? 0 : 1; }
  if (a[0] === '-v' || a[0] === '--version') { console.log(VERSION); return 0; }
  let src; try { src = fs.readFileSync(a[0], 'utf8'); } catch (e) { console.error('Cannot read ' + a[0]); return 2; }
  const color = process.stdout.isTTY && !process.env.NO_COLOR; let rl = null;
  const io = { out: t => process.stdout.write(paint(t, color)), ask: () => new Promise(r => { rl = rl || readline.createInterface({ input: process.stdin }); rl.once('line', r); }) };
  try { await run(src, io); if (rl) rl.close(); return 0; } catch (e) { if (rl) rl.close(); console.error('\n[stopped] ' + (e && e.message || e)); return 3; }
}
