// ERD §9.7 guard rails for the UI string catalogs. Runs under
// `node --test` (part of `pnpm test` in CI).
//
// 1. Every namespace has the same keys in every language.
// 2. Every message parses as ICU MessageFormat.
// 3. No CJK text remains in non-comment source under src/ or
//    packages/core/src — UI copy belongs in src/locales. Mark a deliberate exception with a
//    trailing `// i18n-ignore` (or `{/* i18n-ignore */}` in JSX).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { IntlMessageFormat } from 'intl-messageformat';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../src');
const localesDir = path.join(src, 'locales');
const LANGS = ['en', 'zh-CN'];

function flatten(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v, key));
    else out[key] = v;
  }
  return out;
}

function loadCatalog(lang) {
  const dir = path.join(localesDir, lang);
  const out = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    out[f.replace(/\.json$/, '')] = flatten(JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
  }
  return out;
}

const catalogs = Object.fromEntries(LANGS.map((l) => [l, loadCatalog(l)]));

test('every language has the same namespaces and keys', () => {
  const [base, ...others] = LANGS;
  for (const other of others) {
    assert.deepEqual(
      Object.keys(catalogs[other]).sort(),
      Object.keys(catalogs[base]).sort(),
      `namespace files differ between ${base} and ${other}`,
    );
    for (const ns of Object.keys(catalogs[base])) {
      const a = Object.keys(catalogs[base][ns]).sort();
      const b = Object.keys(catalogs[other][ns]).sort();
      const missing = a.filter((k) => !b.includes(k));
      const extra = b.filter((k) => !a.includes(k));
      assert.deepEqual(
        { missing, extra },
        { missing: [], extra: [] },
        `${ns}.json: keys in ${base} but not ${other} (missing) / only in ${other} (extra)`,
      );
    }
  }
});

test('every message is a non-empty string that parses as ICU', () => {
  const problems = [];
  for (const lang of LANGS) {
    for (const [ns, entries] of Object.entries(catalogs[lang])) {
      for (const [key, msg] of Object.entries(entries)) {
        if (typeof msg !== 'string' || msg.length === 0) {
          problems.push(`${lang}/${ns}:${key} is not a non-empty string`);
          continue;
        }
        try {
          new IntlMessageFormat(msg, lang === 'en' ? 'en-US' : 'zh-CN', undefined, { ignoreTag: true });
        } catch (err) {
          problems.push(`${lang}/${ns}:${key} → ${err.message}`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});

const CJK = /[㐀-鿿豈-﫿　-〿＀-￯]/;
const coreSrc = path.resolve(here, '../../../packages/core/src');
// AI prompts are model-facing, not UI; they quote Chinese on purpose.
const SKIP_DIRS = new Set([localesDir, path.join(src, 'data', 'holidays'), path.join(coreSrc, 'ai')]);

function* sourceFiles(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(p) && name !== '__tests__') yield* sourceFiles(p);
    } else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) {
      yield p;
    }
  }
}

/** Remove comments so only code/string content is scanned. Line
 *  structure is preserved for reporting. Handles //, /* *\/ and JSX
 *  {/* *\/}; good enough for this codebase's style. */
function stripComments(text) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '/' && n === '/') {
      const end = text.indexOf('\n', i);
      const comment = text.slice(i, end === -1 ? text.length : end);
      // Keep the marker so the ignore check below can see it.
      out += comment.includes('i18n-ignore') ? '/*i18n-ignore*/' : '';
      i = end === -1 ? text.length : end;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2);
      const comment = text.slice(i, end === -1 ? text.length : end + 2);
      out += comment.includes('i18n-ignore') ? '/*i18n-ignore*/' : comment.replace(/[^\n]/g, '');
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    out += c;
    i += 1;
  }
  return out;
}

test('no CJK text outside comments and catalogs', () => {
  const hits = [];
  for (const file of [...sourceFiles(src), ...sourceFiles(coreSrc)]) {
    const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
    lines.forEach((line, idx) => {
      if (CJK.test(line) && !line.includes('i18n-ignore')) {
        hits.push(`${path.relative(path.resolve(src, '../../..'), file)}:${idx + 1}: ${line.trim().slice(0, 100)}`);
      }
    });
  }
  assert.deepEqual(hits, [], `move these strings into src/locales:\n${hits.join('\n')}`);
});
