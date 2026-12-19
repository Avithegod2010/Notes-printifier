/**
 * i18n-missing.ts — translation audit + generator.
 *
 * Default (no flags): regenerates MISSING_TRANSLATIONS.md +
 * i18n-progress.json from the DICT (en/hi) and EXTRA locale dictionaries.
 *
 * --check: non-mutating CI mode. Writes NOTHING, exits 1 when the i18n data
 * is inconsistent:
 *   - an EXTRA key that doesn't exist in DICT (orphan — usually a typo),
 *   - a DICT entry that isn't a proper [en, hi] pair,
 *   - i18n-progress.json that no longer matches the actual key counts.
 * MISSING translations are explicitly NOT a failure — they fall back to
 * English by design; the report + badges exist to show the gap honestly.
 *
 * Percentages use Math.floor so a language is only "100%" when literally
 * every key is translated (809/811 used to render as a fake "100%").
 *
 * Run:  bun scripts/i18n-missing.ts          (generate)
 *       bun scripts/i18n-missing.ts --check  (CI gate, no writes)
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DICT, EXTRA } from '../src/lib/i18n';

const ROOT = join(import.meta.dir, '..');
const OUT = join(ROOT, 'MISSING_TRANSLATIONS.md');
const OUT_JSON = join(ROOT, 'i18n-progress.json');

const LANG_META: Record<keyof typeof EXTRA, { name: string; note: string }> = {
  es: { name: 'Español (Spanish)', note: '`src/lib/i18n-es.ts`' },
  mr: { name: 'मराठी (Marathi)', note: '`mr` in `src/lib/i18n.ts` → `EXTRA.mr`' },
  ta: { name: 'தமிழ் (Tamil)', note: '`ta` in `src/lib/i18n.ts` → `EXTRA.ta`' },
  bn: { name: 'বাংলা (Bengali)', note: '`bn` in `src/lib/i18n.ts` → `EXTRA.bn`' },
  gu: { name: 'ગુજરાતી (Gujarati)', note: '`gu` in `src/lib/i18n.ts` → `EXTRA.gu`' },
  pa: { name: 'ਪੰਜਾਬੀ (Punjabi)', note: '`pa` in `src/lib/i18n.ts` → `EXTRA.pa`' },
};

const allKeys = Object.keys(DICT).sort();

/** Floor — never show 100% until the last key lands. */
const pctOf = (lang: keyof typeof EXTRA): number => {
  const missing = allKeys.filter((k) => !EXTRA[lang][k]).length;
  return Math.floor(((allKeys.length - missing) / Math.max(1, allKeys.length)) * 100);
};

const check = process.argv.includes('--check');

if (check) {
  let failures = 0;
  // 1. every EXTRA key must exist in DICT (typo/orphan detection)
  for (const lang of Object.keys(EXTRA) as Array<keyof typeof EXTRA>) {
    for (const k of Object.keys(EXTRA[lang])) {
      if (!(k in DICT)) {
        console.error(`  ✗ orphan key in EXTRA.${lang}: '${k}' is not in DICT`);
        failures++;
      }
    }
  }
  // 2. every DICT entry must be a proper [en, hi] pair of non-empty strings
  for (const [k, pair] of Object.entries(DICT)) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== 'string' || pair[0].length === 0 ||
      typeof pair[1] !== 'string' || pair[1].length === 0
    ) {
      console.error(`  ✗ malformed DICT entry: '${k}' must be [string, string]`);
      failures++;
    }
  }
  // Spanish is advertised as complete; verify coverage and replacement tokens.
  const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const k of allKeys) {
    const value = EXTRA.es[k];
    if (!value?.trim() || JSON.stringify(tokens(value)) !== JSON.stringify(tokens(DICT[k][0]))) {
      console.error(`  ✗ Spanish translation or replacement tokens missing for '${k}'`);
      failures++;
    }
  }

  // 3. committed i18n-progress.json must match reality (floor %)
  try {
    const committed = JSON.parse(readFileSync(OUT_JSON, 'utf8')) as Record<string, number>;
    for (const lang of Object.keys(EXTRA) as Array<keyof typeof EXTRA>) {
      const actual = pctOf(lang);
      if (committed[lang] !== actual) {
        console.error(
          `  ✗ i18n-progress.json ${lang}=${committed[lang]} but actual is ${actual} — regenerate with: bun run i18n:gen`,
        );
        failures++;
      }
    }
    if (committed.totalKeys !== allKeys.length) {
      console.error(
        `  ✗ i18n-progress.json totalKeys=${committed.totalKeys} but DICT has ${allKeys.length} — regenerate`,
      );
      failures++;
    }
  } catch {
    console.error('  ✗ i18n-progress.json missing/unreadable — regenerate with: bun run i18n:gen');
    failures++;
  }

  if (failures > 0) {
    console.error(`\ni18n check FAILED (${failures} problem(s)).`);
    process.exit(1);
  }
  console.log(`i18n check OK — ${allKeys.length} keys, all EXTRA keys valid, progress file current`);
  process.exit(0);
}

// ── generation mode (default) ────────────────────────────────────────────────

let total = 0;
const sections: string[] = [];

for (const lang of Object.keys(LANG_META) as Array<keyof typeof EXTRA>) {
  const missing = allKeys.filter((k) => !EXTRA[lang][k]);
  total += missing.length;
  const done = allKeys.length - missing.length;
  const pct = pctOf(lang);

  sections.push(
    `\n## ${LANG_META[lang].name} — ${missing.length} missing (${done}/${allKeys.length} done, ${pct}%)\n`,
  );
  sections.push(`Translate into the language and add them to ${LANG_META[lang].note}:\n`);
  sections.push('| Key | English text |');
  sections.push('| --- | --- |');
  for (const k of missing) {
    const text = DICT[k][0].replace(/\|/g, '\\|');
    sections.push(`| \`${k}\` | ${text} |`);
  }
}

const localeIds = Object.keys(LANG_META) as Array<keyof typeof EXTRA>;
const complete = localeIds.filter((lang) => pctOf(lang) === 100).map((l) => LANG_META[l].name);
const partial = localeIds.filter((lang) => pctOf(lang) !== 100).map((l) => LANG_META[l].name);
const coverageSummary = [
  'Complete dictionaries: English, हिन्दी, ' + complete.join(', ') + '.',
  ...(partial.length ? ['Partial dictionaries: ' + partial.join(', ') + '. Missing strings fall back to English.'] : []),
].join('\n');

const header = `<!-- Generated by scripts/i18n-missing.ts — DO NOT EDIT BY HAND.
     Regenerate with: bun run i18n:gen -->

# Missing translations — help make Printifier multilingual! 🌍

${coverageSummary}

**How to contribute a string:**

1. Pick a key from a table below.
2. Open \`src/lib/i18n.ts\` and find \`EXTRA\`.
3. Add one line to the language section, e.g. for Marathi:

   \`\`\`ts
   const EXTRA = {
     mr: {
       // …existing lines…
       'rs.download': 'डाउनलोड',   // ← your new line
   \`\`\`

4. Send a Pull Request. That's it — the app picks it up automatically.

**Rules of thumb**

- Keep \`{placeholders}\` like \`{n}\`, \`{size}\` exactly as they are.
- Keep the tone short, friendly and student-oriented.
- Technical terms (PDF, OCR, QR) usually stay in Latin script.
- Long strings are fine — the UI wraps.

**Priority order:** strings shown on the main flow (upload → arrange →
enhance → layout → result) matter most; FAQ / marketing strings are nice to
have but less urgent.
`;

const md = header + sections.join('\n') + '\n';
writeFileSync(OUT, md, 'utf8');

// ---- i18n-progress.json (README badges) ----------------------------------
// Hindi is baked into DICT itself (fully translated by definition);
// the partial languages live in EXTRA and are measured against the full
// key set — gu/pa are picked up automatically from the EXTRA keys.
const extraLangs = Object.keys(EXTRA) as Array<keyof typeof EXTRA>;
const progress: Record<string, number | string> = {
  hi: 100,
};
for (const lang of extraLangs) progress[lang] = pctOf(lang);
progress.overall = Math.floor(
  extraLangs.reduce((sum, lang) => sum + pctOf(lang), 0) / Math.max(1, extraLangs.length),
);
progress.totalKeys = allKeys.length;
writeFileSync(OUT_JSON, JSON.stringify(progress, null, 2) + '\n', 'utf8');

console.log(
  `MISSING_TRANSLATIONS.md + i18n-progress.json written — ${allKeys.length} total keys, ${total} missing across ${extraLangs.length} languages.`,
);
console.log(
  `Progress: ${extraLangs.map((l) => `${l} ${progress[l]}%`).join(' · ')} (hi 100%)`,
);
