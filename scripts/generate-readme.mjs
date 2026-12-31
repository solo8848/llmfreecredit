#!/usr/bin/env node
// Regenerate README.md from the single source of truth, data/offers.json.
//
// Source resolution (first hit wins):
//   1. ../data/offers.json  — the site repo layout (this repo lives in
//      free-token-site/github-repo/, the site data in free-token-site/data/).
//      When this source is used, data/offers.json (and data/changes.json if
//      present) in this repo are refreshed from the same place, so the
//      published snapshot can never drift from the README counts.
//   2. ./data/offers.json   — standalone clone of this repo.
//
// Provider detail pages: vendors in TOP_PROVIDER_NAMES (parsed from
// ../scripts/build.mjs when available, otherwise the fallback copy below —
// keep it in sync with build.mjs) link to /providers/<slug>/; every other
// row links to the homepage anchor /#offer-<slug>. All links go to
// llmfreecredit.com with UTM tags, never directly to vendor claim pages:
// the site shows barriers, verified dates and the official claim link.
//
// Usage: node scripts/generate-readme.mjs
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://llmfreecredit.com';
const UTM = 'utm_source=github&utm_medium=readme';
const DAILY_CATS = ['permanent_free', 'renewable_credits', 'one_time_trial'];
const TYPE_LABEL = {
  permanent_free: 'Permanent free',
  renewable_credits: 'Renewable credits',
  one_time_trial: 'One-time trial',
  startup_program: 'Startup/student program',
};
// Fallback copy of TOP_PROVIDER_NAMES in ../scripts/build.mjs (vendors with
// a /providers/<slug>/ detail page). Parsed live from build.mjs when present.
const FALLBACK_TOP_PROVIDERS = ['Google Gemini', 'Groq', 'OpenRouter', 'Cloudflare Workers AI', 'Deepgram', 'Exa', 'Tavily', 'Brave Search API', 'Cerebras', 'SambaNova', 'Mistral', 'Cohere', 'Fireworks AI', 'Zhipu GLM', 'Alibaba Cloud Model Studio (Bailian)', 'Moonshot Kimi API', 'SiliconFlow', 'Voyage AI', 'AssemblyAI', 'Kilo AI Gateway'];

function topProviderNames() {
  const buildPath = join(repoRoot, '..', 'scripts', 'build.mjs');
  if (existsSync(buildPath)) {
    const m = readFileSync(buildPath, 'utf8').match(/const TOP_PROVIDER_NAMES=\[(.*?)\];/s);
    if (m) {
      const names = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
      if (names.length) return names;
    }
  }
  return FALLBACK_TOP_PROVIDERS;
}

const siblingData = join(repoRoot, '..', 'data', 'offers.json');
const localData = join(repoRoot, 'data', 'offers.json');
const sourcePath = existsSync(siblingData) ? siblingData : localData;
const data = JSON.parse(readFileSync(sourcePath, 'utf8'));
const offers = data.offers;
const generated = data.generated || new Date().toISOString().slice(0, 10);

if (sourcePath === siblingData) {
  copyFileSync(siblingData, localData);
  const siblingChanges = join(repoRoot, '..', 'data', 'changes.json');
  if (existsSync(siblingChanges)) copyFileSync(siblingChanges, join(repoRoot, 'data', 'changes.json'));
}

const active = offers.filter(o => o.status !== 'ended');
const ended = offers.filter(o => o.status === 'ended');
const daily = active.filter(o => DAILY_CATS.includes(o.category));
const startup = active.filter(o => o.category === 'startup_program');
const dailyNoCard = daily.filter(o => !o.barriers?.card_required);
const dailyValue = Math.round(daily.reduce((a, o) => a + (o.est_value_usd || 0), 0) * 10) / 10;
const topSlugs = new Set(topProviderNames().map(slugify));

function slugify(v) {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
const siteLink = path => `${SITE}${path}${path.includes('?') ? '&' : '?'}${UTM}`;
function offerLink(o) {
  const slug = slugify(o.vendor);
  // UTM before the fragment: /?utm_...#offer-<slug> keeps the anchor working.
  return topSlugs.has(slug)
    ? siteLink(`/providers/${slug}/`)
    : `${SITE}/?${UTM}#offer-${slug}`;
}
const cell = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
function truncate(s, max = 160) {
  s = cell(s);
  if (s.length <= max) return s;
  return s.slice(0, s.lastIndexOf(' ', max))
    .replace(/\s+(catch|note|warning)$/i, '')
    .replace(/[,;:.]+$/, '') + '…';
}
function barriers(o, { card = true } = {}) {
  const b = o.barriers || {};
  const parts = [];
  if (card) parts.push(b.card_required ? 'card required' : 'no card');
  if (b.application_required) parts.push('application required');
  if (b.company_required) parts.push('company required');
  if (b.region) parts.push(`region: ${b.region}`);
  return cell(parts.join('; '));
}
function estValue(o) {
  const v = o.est_value_usd || 0;
  if (o.category === 'startup_program') return v ? `~$${v} once*` : 'not counted ($0 est.)';
  return v ? `~$${v}/mo` : 'not counted ($0 est.)';
}
const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Top 15: daily-claimable + no credit card, ranked by estimated value.
const top15 = [...dailyNoCard]
  .sort((a, b) => (b.est_value_usd || 0) - (a.est_value_usd || 0) || a.vendor.localeCompare(b.vendor))
  .slice(0, 15);

// Ending soon: active offers with a claim deadline within 14 days of the
// data's generated date (deterministic — not wall-clock dependent).
const windowEnd = new Date(Date.parse(generated + 'T00:00:00Z') + 14 * 864e5).toISOString().slice(0, 10);
const endingSoon = active
  .filter(o => o.claim_deadline && o.claim_deadline.slice(0, 10) >= generated && o.claim_deadline.slice(0, 10) <= windowEnd)
  .sort((a, b) => a.claim_deadline.localeCompare(b.claim_deadline) || a.vendor.localeCompare(b.vendor));

const topRows = top15.map((o, i) =>
  `| ${i + 1} | [${cell(o.vendor)}](${offerLink(o)}) | ${TYPE_LABEL[o.category] || o.category} | ${estValue(o)} | ${truncate(o.quota)} | ${barriers(o, { card: false })} | ${o.verified_date || generated} |`
).join('\n');

const endingRows = endingSoon.map(o => {
  const scope = o.deadline_scope === 'component'
    ? `One component only${o.deadline_note_en ? ` — ${cell(o.deadline_note_en)}` : ''}`
    : 'Whole offer ends';
  return `| [${cell(o.vendor)}](${offerLink(o)}) | ${cell(o.claim_deadline)} | ${scope} | ${TYPE_LABEL[o.category] || o.category} | ${estValue(o)} | ${barriers(o)} |`;
}).join('\n');

const readme = `<!-- Auto-generated by scripts/generate-readme.mjs from data/offers.json — do not edit by hand. -->
# LLM Free Credit

Daily-verified directory of free AI API credits and LLM free tiers — every listing cross-checked against the vendor's official page, with card/application/region barriers and a last-verified date shown before you click.

**Live site: [llmfreecredit.com](${siteLink('/')})** · [中文](${siteLink('/zh/')}) · [繁體](${siteLink('/zh-tw/')}) · [Español](${siteLink('/es/')})

## Current figures (${generated})

- **${active.length}** active listings, verified daily against official vendor pages
- **${daily.length}** daily-claimable offers (permanent free tiers, renewable credits, one-time trials), estimated **~${money(dailyValue)}/month** combined
- **${dailyNoCard.length}** of the daily-claimable offers need **no credit card**
- **${startup.length}** startup/student programs, counted separately (application-based; not in the $/month figure)
- **${ended.length}** ended offers kept in the graveyard for the record, never silently deleted

## Top 15 no-card, daily-claimable offers

Ranked by estimated monthly-equivalent value (methodology below). Rows link to the listing on llmfreecredit.com, where you get the barriers, verified date and the official claim link — this README never links straight to a vendor signup page.

| # | Provider | Type | Est. value | What you get | Other barriers | Verified |
| --- | --- | --- | --- | --- | --- | --- |
${topRows}

**[See the full list of ${active.length} active offers →](${siteLink('/')})**

## Ending soon (claim deadline within 14 days of ${generated})

| Provider | Claim deadline | Scope | Type | Est. value | Barriers |
| --- | --- | --- | --- | --- | --- |
${endingRows || '| — | — | No deadlines in this window | — | — | — |'}

Note: \\* Startup/student values are one-time, application-based achievement credits, excluded from the monthly total. More deadlines and the full graveyard: [Ending Soon](${siteLink('/ending-soon/')}) · [change timeline](${siteLink('/changes/')})

## Build a 429-proof fallback chain from free tiers

Free tiers rate-limit (HTTP 429) — so chain several of your own keys and fall through on 429/5xx:

- [\`examples/429-fallback.py\`](examples/429-fallback.py) — dependency-free Python: tries OpenAI-compatible providers in order, keys from environment variables only.
- [\`examples/litellm-config.example.yaml\`](examples/litellm-config.example.yaml) — the same idea as a LiteLLM router config with fallbacks.
- **[Fallback config generator →](${siteLink('/tools/fallback-config/')})** — pick verified no-card providers on llmfreecredit.com and generate a ready-to-paste config.

## Highlights

- 🇨🇳 **China LLM Zone** — DeepSeek, Qwen, GLM, Kimi and more: [open-weight & budget LLM APIs](${siteLink('/picks/open-weight-budget-llm-apis/')})
- 🤖 **Claude Code on free providers** — Anthropic-compatible free tiers with config and pitfalls: [llmfreecredit.com/claude-code](${siteLink('/claude-code/')})
- 🔎 Search by model name or need (text / image / video / audio / coding / search / embedding / GPU) on the [homepage](${siteLink('/')})
- 🕒 **Change timeline** — quota changes, additions and expirations: [llmfreecredit.com/changes](${siteLink('/changes/')})
- 📬 Email alerts for free-tier changes (footer signup on the site)
- 🤖 Machine-readable: [offers.json](${siteLink('/api/offers.json')}) · [changes.json](${siteLink('/api/changes.json')}) · [llms.txt](${siteLink('/llms.txt')}) · [MCP](${siteLink('/mcp/')}) · agent skill in [\`skills/free-ai-credits/\`](skills/free-ai-credits/SKILL.md)

## How the estimated values work

Estimated value is a monthly-equivalent figure based on vendor list prices; one-time grants are amortized (e.g. a $200 one-time credit counts as ~$17/month over a year). Startup/student grants are application-based and mostly one-off, so they are reported separately and never folded into the $/month headline. A $0 estimate means free compute or a tier we don't assign a dollar value to — not that it's worthless. Estimates are a floor for comparison, not a promise: quotas, card barriers and terms change, so always confirm on the vendor's official page (linked from each listing) before relying on an offer.

## Data

- [\`data/offers.json\`](data/offers.json) — full listings snapshot, synced daily
- [\`data/changes.json\`](data/changes.json) — change timeline snapshot, synced daily

Each listing records the official source URL and verified date. This README is regenerated from the same data:

\`\`\`bash
node scripts/generate-readme.mjs
\`\`\`

## License

Data licensed under [CC BY 4.0](LICENSE) — attribution: llmfreecredit.com.

> Information site only. We do not sell credits, resell APIs, or handle payments. Always confirm terms on the vendor's official page before claiming.
`;

writeFileSync(join(repoRoot, 'README.md'), readme);
console.log(`README.md regenerated from ${sourcePath}`);
console.log(`generated=${generated} active=${active.length} daily=${daily.length} dailyNoCard=${dailyNoCard.length} dailyValue=${dailyValue} startup=${startup.length} ended=${ended.length} top15=${top15.length} endingSoon=${endingSoon.length} (window to ${windowEnd})`);
