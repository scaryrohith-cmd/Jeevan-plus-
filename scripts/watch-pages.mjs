// Daily watch for jeevan.plus. Reads the official pages listed in watch-list.json and compares them
// with the last saved copy in watch/. It NEVER edits schemes.json. A person decides what to change.
//  - first time a page is seen   -> saved straight into watch/ (baseline)
//  - page text changed           -> new copy saved in pending/ and described in pr-body.md
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, appendFileSync } from 'node:fs';

const list = JSON.parse(readFileSync('watch-list.json', 'utf8'));
rmSync('pending', { recursive: true, force: true });
mkdirSync('watch', { recursive: true });
mkdirSync('pending', { recursive: true });

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', rupee: '₹' };
const decode = s => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
// lines that change every day without meaning anything (counters, clocks, "last updated")
const NOISE = /visitor|visits?\b|hit counter|page views?|last (updated|modified|reviewed)|copyright|©|today|current date|\bIST\b|\b\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?\b/i;

// keep a line only if it is real content: not too short, not noise, not a bare counter like 5849542
const keep = l => l.length >= 4 && !NOISE.test(l) && !/^\d{5,}$/.test(l);
// compare copies without the noise lines, so old saved copies are judged by the same rules
const norm = t => t.split('\n').filter((l, i) => i < 2 || keep(l)).join('\n');

function clean(html) {
  let t = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|table|ul|ol)>|<br\s*\/?>|<li[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const out = [];
  for (const raw of decode(t).split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!keep(line)) continue;
    if (out[out.length - 1] !== line) out.push(line);
  }
  return out.slice(0, 400);
}

const trunc = (s, n = 220) => (s.length > n ? s.slice(0, n) + '…' : s);
const changed = [], baseline = [], failed = [];

for (const p of list) {
  try {
    const r = await fetch(p.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; jeevan-plus-page-watch)' },
    });
    if (!r.ok) { failed.push(`${p.name} - HTTP ${r.status}`); continue; }
    const type = r.headers.get('content-type') || '';
    if (!/html|text|xml/i.test(type)) { failed.push(`${p.name} - not a web page (${type || 'unknown type'})`); continue; }
    const lines = clean(await r.text());
    if (lines.length < 3) { failed.push(`${p.name} - page had almost no readable text (needs JavaScript?)`); continue; }
    const body = `# ${p.name}\n# ${p.url}\n` + lines.join('\n') + '\n';
    const file = `watch/${p.id}.txt`;
    if (!existsSync(file)) { writeFileSync(file, body); baseline.push(p.name); continue; }
    const old = norm(readFileSync(file, 'utf8'));
    if (old === norm(body)) continue;
    const oldSet = new Set(old.split('\n')), newSet = new Set(body.split('\n'));
    const added = body.split('\n').filter(l => l && !oldSet.has(l));
    const removed = old.split('\n').filter(l => l && !newSet.has(l));
    writeFileSync(`pending/${p.id}.txt`, body);
    changed.push({ ...p, added, removed });
  } catch (e) {
    failed.push(`${p.name} - ${e.cause?.code || e.name || e.message}`);
  }
}

let md = `# Official pages changed\n\n`;
md += `${changed.length} official page(s) changed since the last copy. **Nothing in the app has changed yet.**\n\n`;
md += `## What to do\n1. Open each page below and read what changed.\n`;
md += `2. If a scheme's amount, age limit, dates or link changed, edit \`schemes.json\` in GitHub. Change \`updated\` and \`updated_iso\` to today's date, then commit.\n`;
md += `3. Come back here and tap **Merge pull request**. Merging means "I have reviewed this" and saves the new copy as the one to compare with tomorrow. It does not change the app.\n`;
md += `4. If you want to be reminded again, tap **Close** instead. The same change will show up tomorrow.\n\n`;
for (const c of changed) {
  md += `## ${c.name}\n${c.url}\n\n`;
  if (c.added.length) md += `New or changed lines:\n${c.added.slice(0, 12).map(l => `- ${trunc(l)}`).join('\n')}${c.added.length > 12 ? `\n- …and ${c.added.length - 12} more` : ''}\n\n`;
  if (c.removed.length) md += `Lines that disappeared:\n${c.removed.slice(0, 12).map(l => `- ${trunc(l)}`).join('\n')}${c.removed.length > 12 ? `\n- …and ${c.removed.length - 12} more` : ''}\n\n`;
}
if (failed.length) md += `## Pages that could not be read today\n${failed.map(f => `- ${f}`).join('\n')}\n`;
writeFileSync('pr-body.md', md);

const summary = `Changed: ${changed.length}. First copies saved: ${baseline.length}. Could not read: ${failed.length}.\n` + (failed.length ? failed.map(f => `- ${f}`).join('\n') + '\n' : '');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed.length > 0}\nbaseline=${baseline.length > 0}\n`);
