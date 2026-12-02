// Monthly check for jeevan.plus: tests every scheme link and reports how old the data is.
// It never edits schemes.json. A person must still confirm each scheme on its official site.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const data = JSON.parse(readFileSync('schemes.json', 'utf8'));

// collect every link with the names that use it
const links = new Map();
const add = (name, url) => { if (url) links.set(url, [...(links.get(url) || []), name]); };
data.central.forEach(s => add(s.n, s.u));
for (const st of Object.values(data.states)) {
  (st.schemes || []).forEach(s => add(`${st.name}: ${s.n}`, s.u));
  (st.scholarships || []).forEach(s => add(`${st.name} scholarship: ${s.n}`, s.u));
  add(`${st.name} portal`, st.portal);
  add(`${st.name} scholarship portal`, st.scholarship_portal);
}

async function check(url) {
  try {
    const r = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(25000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; jeevan-plus-link-check)' },
    });
    if (r.status === 404 || r.status === 410) return ['broken', `HTTP ${r.status}`];
    if (r.ok) return ['ok', `HTTP ${r.status}`];
    return ['unsure', `HTTP ${r.status} (site may block checkers)`];
  } catch (e) {
    return ['unsure', String(e.cause?.code || e.name || e.message)];
  }
}

const results = [];
for (const [url, names] of links) {
  const [state, note] = await check(url);
  results.push({ url, names, state, note });
}

const days = Math.floor((Date.now() - new Date(`${data.updated_iso}T00:00:00Z`)) / 864e5);
const broken = results.filter(r => r.state === 'broken');
const unsure = results.filter(r => r.state === 'unsure');
const okCount = results.length - broken.length - unsure.length;

let md = `# Monthly scheme check\n\n`;
md += `Data last checked by a person: **${data.updated}** (${isNaN(days) ? 'date unknown' : days + ' days ago'}).\n\n`;
if (isNaN(days) || days > 30) md += `> The data is older than 30 days. The app already shows visitors a warning. Please re-check the schemes.\n\n`;
md += `Links tested: ${results.length}. Working: ${okCount}. Broken: ${broken.length}. Could not confirm: ${unsure.length}.\n\n`;
if (broken.length) {
  md += `## Broken links (fix these first)\n`;
  broken.forEach(r => (md += `- ${r.url} - ${r.note} - used by: ${r.names.join('; ')}\n`));
  md += `\n`;
}
if (unsure.length) {
  md += `## Could not confirm (open them yourself)\n`;
  unsure.forEach(r => (md += `- ${r.url} - ${r.note}\n`));
  md += `\n`;
}
md += `## Your checklist\n`;
md += `1. Open each scheme's official website and confirm the amount, age limits and dates.\n`;
md += `2. Edit schemes.json in GitHub. Change \`updated\` and \`updated_iso\` to today's date.\n`;
md += `3. Commit. The app loads the new file next time it opens. No Play Store update is needed.\n\n`;
md += `Schemes to confirm:\n`;
data.central.forEach(s => (md += `- [ ] ${s.n}\n`));
for (const st of Object.values(data.states)) {
  (st.schemes || []).forEach(s => (md += `- [ ] ${st.name}: ${s.n}\n`));
  (st.scholarships || []).forEach(s => (md += `- [ ] ${st.name} scholarship: ${s.n}\n`));
}
writeFileSync('report.md', md);
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
