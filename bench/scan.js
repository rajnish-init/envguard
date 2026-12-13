// Rough throughput check for the line scanner: node bench/scan.js
// Generates ordinary source-like text (no secrets) and times scanText.
import { scanText } from '../src/rules.js';

const words = ['const', 'value', 'return', 'function', 'import', 'from', 'config', 'user', 'name', 'id', 'await', 'fetch', 'if', 'else', 'true', 'false', 'data', 'items', 'map', 'filter'];
let seed = 1;
const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
const line = () => {
  const n = 3 + rnd(12);
  let s = ' '.repeat(rnd(4) * 2);
  for (let i = 0; i < n; i++) s += words[rnd(words.length)] + (rnd(5) === 0 ? '("' + words[rnd(words.length)] + '")' : ' ');
  return s;
};
const text = Array.from({ length: 200_000 }, line).join('\n');
const mb = Buffer.byteLength(text) / 1e6;

scanText(text.slice(0, 10000), 'warmup.js');
const runs = 5;
const t0 = process.hrtime.bigint();
for (let i = 0; i < runs; i++) scanText(text, 'bench.js');
const ms = Number(process.hrtime.bigint() - t0) / 1e6 / runs;
console.log(`${mb.toFixed(1)} MB, 200k lines: ${ms.toFixed(0)} ms/run, ${(mb / (ms / 1000)).toFixed(1)} MB/s`);
