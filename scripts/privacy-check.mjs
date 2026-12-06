// Privacy check, part of `npm run check`. This repo is public: fail on
// anything that looks like household data. Allowed placeholders:
// - phone numbers 555-0100…555-0199 (reserved for fiction)
// - coordinates with 4+ decimals only inside the test box, lat 39.9…40.2,
//   lon -100.2…-99.8
// - *.ts.net names with an `example`, `tail1234` or `your-tailnet` label
// - emails at an `example` domain (example.com, hub.example.ts.net), or
//   noreply addresses
// Prints file:line and the rule only, never the value (CI logs are public).
// No dependencies: node built-ins and git.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SKIP = [/^package-lock\.json$/, /\.(png|jpe?g|gif|webp|ico|ttf|otf|jar|keystore)$/i];

const PHONE = /(?<![\d.])\(?(\d{3})\)?[-. ](\d{3})[-. ](\d{4})(?![\d.])/g;
const PAIR =
  /(?<![\d.])(-?\d{1,2}\.\d{4,})\s*°?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}\.\d{4,})\s*°?\s*([EW])?(?![\d.])/gi;
const NAMED = /\b(lat|latitude|lon|lng|longitude)\b["']?\s*[:=]\s*["']?(-?\d{1,3}\.\d{4,})/gi;
const TSNET = /\b((?:[a-z0-9-]+\.)+)ts\.net\b/gi;
const EMAIL = /[a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi;

const inLat = (v) => v >= 39.9 && v <= 40.2;
const inLon = (v) => v >= -100.2 && v <= -99.8;

function problems(line) {
  const out = [];
  for (const m of line.matchAll(PHONE)) {
    if (!(m[2] === '555' && /^01\d\d$/.test(m[3]))) out.push('phone number (use 555-01xx)');
  }
  for (const m of line.matchAll(PAIR)) {
    const lat = Number(m[1]) * (m[2]?.toUpperCase() === 'S' ? -1 : 1);
    let lon = Number(m[3]);
    if (m[4]) lon = Math.abs(lon) * (m[4].toUpperCase() === 'W' ? -1 : 1);
    if (!(inLat(lat) && inLon(lon)))
      out.push('coordinates outside the test box (lat 40.0x, lon -100.0x)');
  }
  for (const m of line.matchAll(NAMED)) {
    const v = Number(m[2]);
    const ok = /^lat/i.test(m[1]) ? inLat(v) : inLon(v);
    if (!ok) out.push(`${m[1]} outside the test box (lat 40.0x, lon -100.0x)`);
  }
  for (const m of line.matchAll(TSNET)) {
    const labels = m[1].toLowerCase().split('.').filter(Boolean);
    if (!labels.some((l) => ['example', 'tail1234', 'your-tailnet'].includes(l)))
      out.push('tailnet host name (use <name>.example.ts.net or tail1234)');
  }
  for (const m of line.matchAll(EMAIL)) {
    const [local] = m[0].toLowerCase().split('@');
    const domain = m[1].toLowerCase();
    const ok =
      /(^|\.)example(\.|$)/.test(domain) ||
      domain === 'users.noreply.github.com' ||
      /^no-?reply$/.test(local);
    if (!ok) out.push('personal email address (use example.com or a noreply address)');
  }
  return out;
}

function checkText(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const p of problems(line)) found.push({ line: i + 1, rule: p });
  });
  return found;
}

function main() {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter((f) => f && !SKIP.some((r) => r.test(f)));
  let bad = 0;
  for (const f of files) {
    let text;
    try {
      text = readFileSync(f, 'utf8');
    } catch {
      continue; // listed but deleted in the working tree
    }
    for (const p of checkText(text)) {
      console.error(`${f}:${p.line}: ${p.rule}`);
      bad++;
    }
  }
  if (bad) {
    console.error(`privacy check: ${bad} problem(s). This repo is public; use made-up values.`);
    process.exit(1);
  }
  console.log(`privacy check: ${files.length} files OK`);
}

main();
