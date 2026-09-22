'use strict';
// Syra 5 — deterministic QA gates.
// This is the part that makes a cheap model usable: copy is judged by code, not by a model
// grading itself. Every failure maps to a rewrite tip the generator gets on the next attempt.

const fs = require('fs');
const path = require('path');

function loadConfig(dir) {
  const base = dir || process.cwd();
  const real = path.join(base, 'syra.config.json');
  const example = path.join(base, 'syra.config.example.json');
  const src = fs.existsSync(real) ? real : example;
  const cfg = JSON.parse(fs.readFileSync(src, 'utf8'));
  // Unconfigured: the operator hasn't run "Start Syra" yet. Fill a demo identity so the
  // validator stays runnable standalone, and flag it so nothing mistakes this for real config.
  if (!cfg.sender_name) {
    cfg.sender_name = 'Alex';
    cfg.signature = 'Best,\nAlex';
    cfg._unconfigured = true;
  }
  return cfg;
}

const SUB_PAIRS = [
  ['long-term','long term'],['short-term','short term'],['cross-border','cross border'],['last-mile','last mile'],
  ['real-world','real world'],['day-to-day','day to day'],['hands-on','hands on'],['peak-season','peak season'],
  ['non-stop','non stop'],['e-commerce','ecommerce'],['E-commerce','Ecommerce'],['first-party','first party'],
  ['low-code','low code'],['no-code','no code'],['high-growth','high growth'],['go-to-market','go to market'],
  ['top-of-funnel','top of funnel'],['product-led','product led'],['sales-led','sales led'],['customer-led','customer led'],
  ['self-serve','self serve'],['open-source','open source'],['end-to-end','end to end'],['AI-powered','AI powered'],
  ['AI-driven','AI driven'],['data-driven','data driven'],['decision-maker','decision maker'],['decision-makers','decision makers'],
  ['mid-market','midmarket'],['mid-sized','midsized'],['full-stack','full stack'],['in-house','inhouse'],
];
const SUBS = SUB_PAIRS.map(([a, b]) => [new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), b]);

function autofix(s) {
  if (!s) return s || '';
  let out = String(s);
  for (const [re, rep] of SUBS) out = out.replace(re, rep);
  out = out.replace(/(?<=\w)-(?=\w)/g, ' ');
  out = out.replace(/—/g, ', ').replace(/–/g, ', ');
  out = out.replace(/_/g, ' ');
  out = out.replace(/ {2,}/g, ' ');
  return out;
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Strips a trailing sign-off and whatever name follows it, not just the configured name.
// The model often signs with a name it invented; without this the normalizer appends the real
// signature underneath and the copy ships with two sign-offs. Anchored to the start of a line so
// a body ending "...we do our best work" is never mistaken for a sign-off.
const SIGNOFF_WORDS = 'best regards|kind regards|warm regards|med venlig hilsen|venlig hilsen|best|bedste|regards|cheers|warmly|sincerely|thanks|br|mvh';
const NAME = "[A-Za-z\\u00C0-\\u024F'\u2019-]+";
function signoffRe() {
  return new RegExp(
    '(?:^|\\n)[ \\t]*(?:' + SIGNOFF_WORDS + ')[.,!]?' +
    '(?:(?:[ \\t]*\\n[ \\t]*|[ \\t]+)' + NAME + '(?:[ \\t]+' + NAME + ')?\\.?)?[ \\t]*$', 'i');
}

function normalizeSignature(s, cfg) {
  let body = String(s).replace(/\s+$/, '');
  for (let i = 0; i < 3 && signoffRe().test(body); i++) body = body.replace(signoffRe(), '').replace(/\s+$/, '');
  return body + '\n\n' + cfg.signature;
}
function withSig(s, cfg) {
  const t = autofix(s);
  if (!t.trim()) return '';
  return normalizeSignature(t, cfg);
}

const TAXONOMY = /\b(the trigger|trigger is|is the trigger|problem[\s_-]?prompter|show me you know me|smykm|agoge|four[\s_-]?t|4[\s-]t)\b/i;
const ANALYST  = /(?:^|[.\n]\s*)this (?:suggests|implies|approach|focus|highlights|often|directly impacts|type of|kind of|recognition|dedication|emphasis|positive)\b/i;

function greetingRes(cfg) {
  return [
    /^Great to connect [^,]+,$/,
    /^Pleasure connecting with you [^,]+,$/,
    /^Godt at connecte, [^,]+,$/,
    /^Rart at være forbundet, [^,]+,$/,
  ];
}

function normalizeAssets(parsed, cfg) {
  return {
    connection_note: autofix(String(parsed.connection_note || '')),
    dm: withSig(String(parsed.dm || ''), cfg),
    followup: withSig(String(parsed.followup || ''), cfg),
  };
}

function validateAll(a, cfg) {
  const lb = cfg.length_bands;
  const banned = cfg.qa.banned_words.map((w) => w.toLowerCase());
  const badOpeners = cfg.qa.bad_openers.map((w) => w.toLowerCase());
  const cliches = cfg.qa.cliches.map((w) => w.toLowerCase());
  const FORBIDDEN = cfg.qa.forbidden_chars;
  const sig = cfg.signature;
  const noForbidden = (s) => FORBIDDEN.every((c) => !s.includes(c));
  const hasCliche = (s) => cliches.some((c) => s.toLowerCase().includes(c));
  const failures = [];
  let soft = 0;

  // --- connection note: <=N chars, zero questions, no forbidden chars, no taxonomy leak
  const note = a.connection_note;
  const notePass = note.length > 0 && note.length <= lb.connection_note_max_chars
    && !note.includes('?') && noForbidden(note) && !TAXONOMY.test(note);
  if (!notePass) {
    if (!note.length) failures.push('NOTE_EMPTY');
    if (note.length > lb.connection_note_max_chars) failures.push('NOTE_CHAR');
    if (note.includes('?')) failures.push('NOTE_Q');
    if (!noForbidden(note)) failures.push('NOTE_CHAR');
    if (TAXONOMY.test(note)) failures.push('TAXONOMY');
  }

  // --- DM: length band, exactly one question, approved greeting, exact signature
  const dm = a.dm;
  const dmBody = dm.replace(new RegExp('\\n\\n' + esc(sig) + '\\s*$'), '').replace(/\n\nBest,\n[\s\S]*$/, '').trim();
  const dmFirst = (dm.split('\n')[0] || '').trim();
  const dmQ = (dmBody.match(/\?/g) || []).length;
  const greetOk = greetingRes(cfg).some((r) => r.test(dmFirst));
  const dmPass = dmBody.length >= lb.dm_body_min_chars && dmBody.length <= lb.dm_body_max_chars
    && dmQ === 1 && noForbidden(dmBody) && greetOk
    && dm.trimEnd().endsWith(sig) && !TAXONOMY.test(dmBody);
  if (!dmPass) {
    if (dmBody.length < lb.dm_body_min_chars) failures.push('DM_LEN<');
    if (dmBody.length > lb.dm_body_max_chars) failures.push('DM_LEN>');
    if (dmQ !== 1) failures.push('DM_Q');
    if (!greetOk) failures.push('BAD_GREET');
    if (!noForbidden(dmBody)) failures.push('DM_CHAR');
    if (!dm.trimEnd().endsWith(sig)) failures.push('BAD_SIG');
    if (TAXONOMY.test(dmBody)) failures.push('TAXONOMY');
  }
  if (hasCliche(dmBody)) { failures.push('CLICHE'); soft++; }

  // --- follow-up: word band, one question, no greeting, no banned abstractions
  const fu = a.followup;
  const fuBody = fu.split('\n\n' + sig.split('\n')[0])[0].trim();
  const words = fuBody.split(/\s+/).filter(Boolean).length;
  const opener = fuBody.slice(0, 30).toLowerCase();
  const fuQ = (fuBody.match(/\?/g) || []).length;
  const hasBanned = banned.some((w) => new RegExp('\\b' + esc(w) + '\\w*\\b', 'i').test(fuBody));
  const openerBad = badOpeners.some((o) => opener.startsWith(o));
  const fuPass = fu.length > 0 && words >= lb.followup_min_words && words <= lb.followup_max_words
    && fuQ === 1 && noForbidden(fuBody) && fu.trimEnd().endsWith(sig)
    && !openerBad && !hasBanned && !TAXONOMY.test(fuBody);
  if (!fuPass) {
    if (words < lb.followup_min_words) failures.push('WORDS<');
    if (words > lb.followup_max_words) failures.push('WORDS>');
    if (fuQ !== 1) failures.push('FU_Q');
    if (openerBad) failures.push('OPENER');
    if (hasBanned) failures.push('BANNED');
    if (!noForbidden(fuBody)) failures.push('FU_CHAR');
    if (!fu.trimEnd().endsWith(sig)) failures.push('FU_SIG');
    if (TAXONOMY.test(fuBody)) failures.push('TAXONOMY');
  }
  if (ANALYST.test(fuBody)) { failures.push('ANALYST'); soft++; }
  if (hasCliche(fuBody)) { failures.push('CLICHE'); soft++; }

  const perAsset = { note: notePass, dm: dmPass, followup: fuPass };
  return {
    perAsset,
    allPass: notePass && dmPass && fuPass && soft === 0,
    failures: [...new Set(failures)],
    metrics: { noteChars: note.length, dmChars: dmBody.length, dmQuestions: dmQ, followupWords: words },
  };
}

const TIPS = {
  NOTE_EMPTY: 'The connection note is empty. Write one.',
  'DM_LEN<': 'Expand the DM body toward the middle of the band: add one concrete detail from the signal.',
  'DM_LEN>': 'Trim the DM body. Remove any peer proof or second reaction sentence.',
  DM_Q: 'Exactly one ? in the DM, as the final sentence before the signature.',
  BAD_GREET: 'Line one must be exactly an approved greeting, e.g. "Great to connect <FirstName>,".',
  DM_CHAR: 'No em dash, en dash, hyphen, or underscore. Rewrite compounds as two words or one word.',
  NOTE_CHAR: 'Connection note must fit the char cap and contain none of em dash, en dash, hyphen, underscore.',
  NOTE_Q: 'The connection note must contain zero questions.',
  'WORDS<': 'Expand the follow-up with a buyer type, geography, or company size qualifier. No adverb padding.',
  'WORDS>': 'Trim the follow-up hard: one short sentence per paragraph, cut every adjective that is not load bearing.',
  OPENER: 'Open the follow-up cold with the substantive observation. No greeting phrase.',
  BANNED: 'Remove banned abstract words. Use plain concrete nouns.',
  FU_Q: 'Exactly one ? in the follow-up, permission style.',
  BAD_SIG: 'End the DM with the exact configured signature.',
  FU_SIG: 'End the follow-up with the exact configured signature.',
  FU_CHAR: 'No em dash, en dash, hyphen, or underscore in the follow-up.',
  TAXONOMY: 'Remove internal framework words (trigger, problem prompter, SMYKM, Agoge, 4-T). Reasoning only, never shown.',
  ANALYST: 'Do not start sentences with "This suggests / This implies / This approach / This focus / This highlights" and do not summarize their business back to them.',
  CLICHE: 'Drop generic phrasing. Tie the question to the specific detail, number, or decision in the signal.',
};
const buildTips = (v) => v.failures.map((f) => '- ' + (TIPS[f] || f)).join('\n');

module.exports = { loadConfig, autofix, normalizeAssets, validateAll, buildTips, TIPS };

// CLI: echo '{"connection_note":"...","dm":"...","followup":"..."}' | node lib/qa.js
if (require.main === module) {
  const dir = process.env.SYRA_DIR || path.resolve(__dirname, '..');
  const cfg = loadConfig(dir);
  let raw = '';
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch (e) {
      console.log(JSON.stringify({ ok: false, failures: ['UNPARSEABLE'], tips: '- Return ONLY a JSON object with connection_note, dm, followup.' }));
      process.exit(0);
    }
    const assets = normalizeAssets(parsed, cfg);
    const v = validateAll(assets, cfg);
    const out = { ok: v.allPass, ship: v.perAsset, failures: v.failures,
      metrics: v.metrics, tips: buildTips(v), assets };
    if (cfg._unconfigured) {
      // Never let a half-finished setup ship copy signed with the placeholder identity.
      // The gates below still ran, so `ship` and `metrics` remain useful as a demo.
      out.ok = false;
      out.failures = ['UNCONFIGURED', ...out.failures];
      out.tips = '- Syra is not configured: syra.config.json is missing or sender_name is empty.\n  Say "Start Syra" to set it up. Nothing should be sent until then.\n' + out.tips;
    }
    console.log(JSON.stringify(out, null, 2));
  });
}
