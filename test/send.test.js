'use strict';
// node test/send.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const lim = require('../lib/limits');
const act = require('../lib/actions');
const { loadOutput, summarize } = require('../lib/send');

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); fail++; }
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'syra-'));
const csv = path.join(tmp, 'out.csv');
fs.writeFileSync(csv, [
  'lead_id,first_name,company,linkedin,qualified,connection_note,dm,qa_status',
  'a,Mia,Northwind,https://linkedin.com/in/mia,true,note a,dm a,OK',
  'b,Dan,Palebridge,https://linkedin.com/in/dan,true,note b,dm b,OK',
  'c,Ingrid,Tacitly,https://linkedin.com/in/ingrid,false,,,DROPPED',
  'd,Owen,Kestrel,https://linkedin.com/in/owen,true,note d,dm d,QA_FAIL',
  'e,Sara,Vale,https://linkedin.com/in/sara,true,,,OK',
].join('\n'));

const mkState = (over) => Object.assign({ version: 1, account: { connected_at: new Date(Date.now() - 30 * 86400_000).toISOString() }, leads: {}, actions: [] }, over);
const logN = (s, type, n, ageMs = 0) => { for (let i = 0; i < n; i++) s.actions.push({ at: new Date(Date.now() - ageMs).toISOString(), type, lead_id: 'x' + i, success: true }); };

console.log('\nlead file filtering');

t('drops unqualified, QA-failed, and copy-less rows', () => {
  const leads = loadOutput(csv);
  assert.deepStrictEqual(leads.map((l) => l.lead_id), ['a', 'b'], 'only qualified + OK + has-copy rows survive');
});

t('a lead already in send history is not counted as new', () => {
  const s = mkState({ leads: { a: { status: 'invited' } } });
  const sum = summarize(s, loadOutput(csv));
  assert.strictEqual(sum.newLeads, 1);
  assert.strictEqual(sum.alreadyKnown, 1);
});

console.log('\ncaps');

t('mature account gets the full daily allowance', () => {
  assert.strictEqual(lim.remaining(mkState()).connects, 15);
});

t('a brand new account is ramped hard', () => {
  const s = mkState({ account: { connected_at: new Date().toISOString() } });
  assert.strictEqual(lim.remaining(s).connects, 4, '25% of 15');
});

t('an account of unknown age is treated as brand new', () => {
  assert.strictEqual(lim.rampMultiplier(null), 0.25);
});

t('daily connect cap blocks further connects', () => {
  const s = mkState(); logN(s, 'CONNECT', 15);
  assert.strictEqual(lim.canRun(s, 'CONNECT').ok, false);
});

t('weekly connect cap blocks even when today is clear', () => {
  const s = mkState();
  logN(s, 'CONNECT', 80, 2 * 86400_000); // 80 connects, two days ago
  const r = lim.canRun(s, 'CONNECT');
  assert.strictEqual(r.ok, false);
  assert.match(r.reason, /weekly/);
});

t('actions older than the window do not count', () => {
  const s = mkState(); logN(s, 'CONNECT', 15, 8 * 86400_000);
  assert.strictEqual(lim.canRun(s, 'CONNECT').ok, true, '8 days old is outside both windows');
});

t('shared daily total caps the mix of connects and messages', () => {
  const s = mkState(); logN(s, 'CONNECT', 15); logN(s, 'MESSAGE', 20);
  assert.strictEqual(lim.canRun(s, 'MESSAGE').ok, false);
  assert.match(lim.canRun(s, 'MESSAGE').reason, /total/);
});

console.log('\nsend window');

t('weekends are closed', () => {
  const sun = new Date('2026-09-20T10:00:00');
  assert.strictEqual(lim.inSendWindow(sun).ok, false);
});

t('nights are closed', () => {
  assert.strictEqual(lim.inSendWindow(new Date('2026-09-22T03:00:00')).ok, false);
  assert.strictEqual(lim.inSendWindow(new Date('2026-09-22T19:30:00')).ok, false);
});

t('a weekday mid-morning is open', () => {
  assert.strictEqual(lim.inSendWindow(new Date('2026-09-22T10:00:00')).ok, true);
});

t('pacing gap always lands between 60 and 180 seconds', () => {
  for (let i = 0; i < 200; i++) {
    const g = lim.nextGapMs();
    assert.ok(g >= lim.GLOBAL_MIN_MS && g <= lim.GLOBAL_MAX_MS, 'gap out of range: ' + g);
  }
});

console.log('\nerror classification');

t('spent personalized-invite quota is read as a note problem', () => {
  assert.ok(act.isNoteRejection({ detail: 'cannot_resend_yet' }));
  assert.ok(act.isNoteRejection({ detail: 'You must upgrade to add a message' }));
  assert.ok(!act.isNoteRejection({ detail: 'some unrelated failure' }));
});

t('checkpoint and credential errors are account-level', () => {
  assert.strictEqual(act.accountBlock({ detail: 'checkpoint required' }), 'checkpoint');
  assert.strictEqual(act.accountBlock({ detail: 'account disconnected' }), 'credentials');
  assert.strictEqual(act.accountBlock({ detail: 'lead not found' }), null);
});

t('network blips are transient, not lead failures', () => {
  assert.ok(act.isTransient({ message: 'fetch failed' }));
  assert.ok(!act.isTransient({ message: 'invalid provider_id' }));
});

console.log('\nprofile identifiers');

t('extracts the public id from assorted LinkedIn URLs', () => {
  assert.strictEqual(act.publicIdFromUrl('https://linkedin.com/in/markjensen'), 'markjensen');
  assert.strictEqual(act.publicIdFromUrl('https://www.linkedin.com/in/sara-lindqvist-1a2b/'), 'sara-lindqvist-1a2b');
  assert.strictEqual(act.publicIdFromUrl('https://www.linkedin.com/in/tom?trk=x'), 'tom');
  assert.strictEqual(act.publicIdFromUrl(''), null);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail ? 1 : 0);
