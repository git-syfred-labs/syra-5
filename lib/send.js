'use strict';
// Syra outreach executor.
//
// Three commands: plan (no network), connect (send invitations), check (detect acceptances and
// send the queued DM). Everything that touches LinkedIn requires --confirm and refuses to run
// outside working hours. Caps live in limits.js and are not configurable.

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const { toLeads } = require('./csv');
const st = require('./state');
const lim = require('./limits');
const act = require('./actions');
const { call } = require('./unipile');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);

function loadOutput(file) {
  if (!file || !fs.existsSync(file)) throw new Error(`Lead file not found: ${file || '(none given)'}`);
  const { leads } = toLeads(fs.readFileSync(file, 'utf8'));
  // Only rows Syra actually produced shippable copy for.
  return leads.filter((l) => String(l.qualified || '').toLowerCase() !== 'false'
    && String(l.qa_status || 'OK').toUpperCase() === 'OK'
    && (l.connection_note || l.dm));
}

async function resolveAccount(state) {
  if (state.account && state.account.id) return state.account;
  const r = await call('GET', '/accounts');
  if (!r.ok) throw new Error('Could not list UniPile accounts. Run: node lib/unipile.js test');
  const items = (r.body && (r.body.items || r.body.data)) || [];
  const li = items.filter((a) => String(a.type || a.provider || '').toUpperCase() === 'LINKEDIN');
  if (!li.length) throw new Error('No LinkedIn account connected. Run: node lib/unipile.js link');
  if (li.length > 1) throw new Error(`${li.length} LinkedIn accounts connected. Syra sends from one account only. Remove the extras in UniPile.`);
  const a = li[0];
  state.account = { id: a.id, name: a.name || a.username || null, connected_at: a.created_at || new Date().toISOString() };
  return state.account;
}

function summarize(state, leads) {
  const r = lim.remaining(state);
  const known = leads.filter((l) => state.leads[l.lead_id]);
  const fresh = leads.filter((l) => !state.leads[l.lead_id]);
  return { total: leads.length, alreadyKnown: known.length, newLeads: fresh.length, remaining: r };
}

// --- plan ------------------------------------------------------------------

async function cmdPlan(file) {
  const state = st.load();
  const leads = loadOutput(file);
  const s = summarize(state, leads);
  const win = lim.inSendWindow();
  const sendable = Math.min(s.newLeads, s.remaining.connects, s.remaining.connectsWeek, s.remaining.total);
  log('');
  log('  Syra send plan');
  log('  ' + '-'.repeat(50));
  log(`  QA-passed leads in file      ${s.total}`);
  log(`  Already in send history      ${s.alreadyKnown}  (will be skipped)`);
  log(`  New, eligible                ${s.newLeads}`);
  log('');
  log(`  Account age multiplier       ${s.remaining.ramp}x`);
  log(`  Connects left today          ${s.remaining.connects}`);
  log(`  Connects left this week      ${s.remaining.connectsWeek}`);
  log(`  Messages left today          ${s.remaining.messages}`);
  log(`  Total actions left today     ${s.remaining.total}`);
  log('');
  log(`  Send window                  ${win.ok ? 'open' : 'CLOSED (' + win.reason + ')'}`);
  log(`  Would send now               ${win.ok ? sendable : 0} connection requests`);
  log(`  Estimated duration           ~${Math.round(sendable * 2)} minutes (60-180s between actions)`);
  log('');
  log('  Nothing was sent. To send:  node lib/send.js connect ' + (file || '<file>') + ' --confirm');
  log('');
}

// --- connect ---------------------------------------------------------------

async function cmdConnect(file) {
  if (!has('--confirm')) {
    log('\n  Refusing to send without --confirm. Run `plan` first to see what would happen.\n');
    process.exit(1);
  }
  const win = lim.inSendWindow();
  if (!win.ok) {
    log(`\n  Outside the send window (${win.reason}). Syra sends Mon-Fri, 08:00-18:00 local.`);
    log('  This is not overridable: off-hours bursts are the clearest automation signal there is.\n');
    process.exit(1);
  }

  const state = st.load();
  const account = await resolveAccount(state);
  const leads = loadOutput(file).filter((l) => !state.leads[l.lead_id]);
  log(`\n  Sending as: ${account.name || account.id}`);
  log(`  Eligible new leads: ${leads.length}\n`);

  let sent = 0, failed = 0, skipped = 0, notesOff = false;

  for (const lead of leads) {
    const gate = lim.canRun(state, 'CONNECT');
    if (!gate.ok) { log(`  stop: ${gate.reason}`); break; }

    const identifier = act.publicIdFromUrl(lead.linkedin);
    if (!identifier) {
      st.setLead(state, lead.lead_id, { status: 'skipped', reason: 'no LinkedIn URL' });
      skipped++; continue;
    }

    // Resolve the provider id, and skip anyone already connected.
    const prof = await act.resolveProfile(account.id, identifier);
    if (!prof.ok) {
      const block = act.accountBlock(prof.body || prof.error);
      if (block) { log(`  STOP: account ${block}. Reconnect in UniPile before sending again.`); st.save(state); process.exit(1); }
      st.setLead(state, lead.lead_id, { status: 'failed', reason: 'profile not resolved' });
      st.logAction(state, { type: 'RESOLVE', leadId: lead.lead_id, success: false, error: 'not resolved' });
      failed++; st.save(state); await sleep(lim.nextGapMs()); continue;
    }
    const p = prof.body || {};
    const providerId = p.provider_id || p.id;
    const dist = String(p.network_distance || p.distance || '').toUpperCase();
    if (dist.includes('FIRST') || dist === 'DISTANCE_1' || p.is_relationship === true) {
      st.setLead(state, lead.lead_id, { status: 'accepted', provider_id: providerId, reason: 'already connected' });
      skipped++; st.save(state); continue;
    }

    const note = notesOff ? undefined : (lead.connection_note || undefined);
    const r = await act.sendInvitation(account.id, providerId, note);

    if (r.ok) {
      if (r.noteDropped) { notesOff = true; log('  (personalized invite quota spent — sending clean invites for the rest of this run)'); }
      st.setLead(state, lead.lead_id, { status: 'invited', provider_id: providerId, invited_at: new Date().toISOString(), note_sent: !r.noteDropped && !!note, dm: lead.dm || null, first_name: lead.first_name || null, company: lead.company || null });
      st.logAction(state, { type: 'CONNECT', leadId: lead.lead_id, success: true });
      sent++;
      log(`  sent  ${lead.first_name || ''} ${lead.company ? '· ' + lead.company : ''}`.trimEnd());
    } else {
      const block = act.accountBlock(r.error);
      if (block) { st.save(state); log(`  STOP: account ${block}. Reconnect in UniPile before sending again.`); process.exit(1); }
      if (act.isThrottle(r.error)) { st.save(state); log('  STOP: LinkedIn is throttling invitations on this account. Try again tomorrow.'); break; }
      st.setLead(state, lead.lead_id, { status: 'failed', reason: act.errText(r.error).slice(0, 120) });
      st.logAction(state, { type: 'CONNECT', leadId: lead.lead_id, success: false, error: act.errText(r.error).slice(0, 200) });
      failed++;
      log(`  FAIL  ${lead.first_name || lead.lead_id}: ${act.errText(r.error).slice(0, 80)}`);
    }
    st.save(state);
    await sleep(lim.nextGapMs());
  }

  st.save(state);
  log(`\n  sent ${sent} · failed ${failed} · skipped ${skipped}`);
  log('  Check for acceptances tomorrow:  node lib/send.js check --confirm\n');
}

// --- check -----------------------------------------------------------------

async function cmdCheck() {
  const state = st.load();
  const account = await resolveAccount(state);
  const invited = st.byStatus(state, 'invited');
  if (!invited.length) { log('\n  No pending invitations to check.\n'); return; }

  log(`\n  Checking ${invited.length} pending invitations...`);
  const rel = await act.listRelations(account.id);
  if (!rel.ok) { log('  Could not read relations: ' + JSON.stringify(rel.error).slice(0, 200)); process.exit(1); }
  const connected = new Set(rel.items.map((r) => r.member_id || r.provider_id || r.id).filter(Boolean));

  const accepted = invited.filter((l) => l.provider_id && connected.has(l.provider_id));
  for (const l of accepted) st.setLead(state, l.lead_id, { status: 'accepted', accepted_at: new Date().toISOString() });
  st.save(state);
  log(`  ${accepted.length} accepted since last check.`);

  const queue = st.byStatus(state, 'accepted').filter((l) => l.dm);
  if (!queue.length) { log('  No messages to send.\n'); return; }

  if (!has('--confirm')) {
    log(`\n  ${queue.length} accepted leads are waiting for their message.`);
    log('  Re-run with --confirm to send them.\n');
    return;
  }
  const win = lim.inSendWindow();
  if (!win.ok) { log(`\n  Outside the send window (${win.reason}). Messages not sent.\n`); return; }

  let sent = 0, failed = 0;
  for (const l of queue) {
    const gate = lim.canRun(state, 'MESSAGE');
    if (!gate.ok) { log(`  stop: ${gate.reason}`); break; }
    const r = await act.startChat(account.id, l.provider_id, l.dm);
    if (r.ok) {
      st.setLead(state, l.lead_id, { status: 'messaged', messaged_at: new Date().toISOString() });
      st.logAction(state, { type: 'MESSAGE', leadId: l.lead_id, success: true });
      sent++; log(`  sent  ${l.first_name || l.lead_id}`);
    } else {
      const block = act.accountBlock(r.error);
      if (block) { st.save(state); log(`  STOP: account ${block}.`); process.exit(1); }
      st.setLead(state, l.lead_id, { status: 'failed', reason: act.errText(r.error).slice(0, 120) });
      st.logAction(state, { type: 'MESSAGE', leadId: l.lead_id, success: false, error: act.errText(r.error).slice(0, 200) });
      failed++; log(`  FAIL  ${l.first_name || l.lead_id}: ${act.errText(r.error).slice(0, 80)}`);
    }
    st.save(state);
    await sleep(lim.nextGapMs());
  }
  st.save(state);
  log(`\n  messaged ${sent} · failed ${failed}\n`);
}

// --- status ----------------------------------------------------------------

function cmdStatus() {
  const state = st.load();
  const counts = {};
  for (const l of Object.values(state.leads)) counts[l.status] = (counts[l.status] || 0) + 1;
  const r = lim.remaining(state);
  log('\n  Syra status');
  log('  ' + '-'.repeat(40));
  log('  account        ' + (state.account ? (state.account.name || state.account.id) : 'not connected'));
  for (const [k, v] of Object.entries(counts)) log(`  ${k.padEnd(14)} ${v}`);
  log('');
  log(`  today          ${r.used.connToday} connects, ${r.used.msgToday} messages`);
  log(`  this week      ${r.used.connWeek} connects`);
  log(`  left today     ${r.connects} connects, ${r.messages} messages`);
  log('');
}

const USAGE = `Syra outreach executor

  node lib/send.js plan <syra-output.csv>              what would happen; sends nothing
  node lib/send.js connect <syra-output.csv> --confirm send connection requests
  node lib/send.js check [--confirm]                   detect acceptances, send queued DMs
  node lib/send.js status                              send history and remaining caps

Sends Mon-Fri 08:00-18:00 local only, 60-180s between actions, within fixed daily and
weekly caps that scale down for a newly connected account. None of that is configurable.`;

if (require.main === module) {
  const cmd = argv[0];
  const file = argv[1] && !argv[1].startsWith('--') ? argv[1] : null;
  const run = {
    plan: () => cmdPlan(file),
    connect: () => cmdConnect(file),
    check: () => cmdCheck(),
    status: () => { cmdStatus(); return Promise.resolve(); },
  }[cmd];
  if (!run) { log(USAGE); process.exit(cmd ? 1 : 0); }
  run().catch((e) => { log('\n  error: ' + (e.message || e) + '\n'); process.exit(1); });
}

module.exports = { loadOutput, summarize };
