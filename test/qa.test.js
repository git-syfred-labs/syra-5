'use strict';
// Plain node, no framework: node test/qa.test.js
const { normalizeAssets, validateAll } = require('../lib/qa.js');

const cfg = {
  sender_name: 'Maria',
  signature: 'Best,\nMaria',
  length_bands: { connection_note_max_chars: 200, dm_body_min_chars: 260, dm_body_max_chars: 520, followup_min_words: 35, followup_max_words: 85 },
  qa: {
    forbidden_chars: ['—', '–', '-', '_'],
    banned_words: ['momentum', 'strategic', 'positioning'],
    bad_openers: ['thanks', 'just following up', 'checking in'],
    cliches: ['scaling your outbound'],
  },
};

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
};
const eq = (a, b, m) => { if (a !== b) throw new Error((m || '') + '\n       expected: ' + JSON.stringify(b) + '\n       actual:   ' + JSON.stringify(a)); };
const ok = (c, m) => { if (!c) throw new Error(m); };

const GOOD_DM_BODY = 'Great to connect Daniel,\n\nI build outbound systems for B2B teams, so Palebridge caught my eye. Coordinating rates across a partner network is the kind of thing that only looks simple from the outside, and the fact that partners trust you with that logic says something about how deep the product goes.\n\nThat depth usually changes how a company finds its next customer. Is Palebridge winning partners mostly through referrals, or is a more deliberate motion starting to build?';
const GOOD_FU_BODY = 'Partner software tends to spread by reputation inside a fairly closed network, which works well until the obvious names are already customers.\n\nThe teams that keep growing past that point usually start reaching partners who have never heard of them.\n\nWorth a short conversation about what that looked like for similar companies?';
const GOOD_NOTE = 'Palebridge sits between partners and their rate logic, which is a messy place to build software. Sending a note because that problem space is genuinely interesting to me.';

console.log('\nsignature normalization');

t('strips a sign-off using a DIFFERENT name and does not double up', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY + '\n\nBest,\nAndreas', followup: GOOD_FU_BODY + '\n\nBest,\nAndreas' }, cfg);
  eq((a.dm.match(/Best,/g) || []).length, 1, 'DM should carry exactly one sign-off');
  ok(a.dm.endsWith('Best,\nMaria'), 'DM must end with the configured signature');
  ok(!a.dm.includes('Andreas'), 'the invented name must be gone');
});

t('does not duplicate when the name already matches', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY + '\n\nBest,\nMaria', followup: GOOD_FU_BODY + '\n\nBest,\nMaria' }, cfg);
  eq((a.dm.match(/Best,/g) || []).length, 1, 'no duplication');
});

t('handles a two word name and a comma-style sign-off', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY + '\n\nCheers, Tom Weber', followup: GOOD_FU_BODY + '\n\nBest,\nMaria' }, cfg);
  ok(a.dm.endsWith('Best,\nMaria'), 'must end with configured signature');
  ok(!/Tom Weber/.test(a.dm), 'invented name removed');
});

t('does not eat body text that merely contains a sign-off word', () => {
  const body = GOOD_DM_BODY.replace('starting to build?', 'the best route in?');
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: body + '\n\nBest,\nMaria', followup: GOOD_FU_BODY + '\n\nBest,\nMaria' }, cfg);
  ok(a.dm.includes('the best route in?'), 'body text with "best" must survive');
});

console.log('\nvalidation gates');

t('clean copy passes every gate', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY, followup: GOOD_FU_BODY }, cfg);
  const v = validateAll(a, cfg);
  eq(v.failures.length, 0, 'unexpected failures: ' + v.failures.join(', '));
  eq(v.allPass, true);
});

t('question in the connection note is rejected', () => {
  const a = normalizeAssets({ connection_note: 'Nice work on the rate engine. Want to connect?', dm: GOOD_DM_BODY, followup: GOOD_FU_BODY }, cfg);
  ok(validateAll(a, cfg).failures.includes('NOTE_Q'));
});

t('two questions in the DM are rejected', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY + ' Does that track?', followup: GOOD_FU_BODY }, cfg);
  ok(validateAll(a, cfg).failures.includes('DM_Q'));
});

t('wrong greeting is rejected', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY.replace('Great to connect Daniel,', 'Hi Daniel,'), followup: GOOD_FU_BODY }, cfg);
  ok(validateAll(a, cfg).failures.includes('BAD_GREET'));
});

t('em dash is auto-fixed rather than failed', () => {
  const a = normalizeAssets({ connection_note: 'Palebridge sits between partners and rate logic — a messy place to build software. Sending a note because it is interesting.', dm: GOOD_DM_BODY, followup: GOOD_FU_BODY }, cfg);
  ok(!a.connection_note.includes('—'), 'em dash should be rewritten');
  ok(!validateAll(a, cfg).failures.includes('NOTE_CHAR'));
});

t('banned abstraction in the follow-up is caught', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY, followup: GOOD_FU_BODY.replace('reputation', 'strategic momentum') }, cfg);
  ok(validateAll(a, cfg).failures.includes('BANNED'));
});

t('framework taxonomy leak is caught', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE.replace('Sending a note', 'The trigger here is clear, so sending a note'), dm: GOOD_DM_BODY, followup: GOOD_FU_BODY }, cfg);
  ok(validateAll(a, cfg).failures.includes('TAXONOMY'));
});

t('analyst voice in the follow-up is flagged', () => {
  const a = normalizeAssets({ connection_note: GOOD_NOTE, dm: GOOD_DM_BODY, followup: GOOD_FU_BODY.replace('The teams that keep', 'This suggests the teams that keep') }, cfg);
  ok(validateAll(a, cfg).failures.includes('ANALYST'));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail ? 1 : 0);
