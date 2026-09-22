'use strict';
// Local JSON state. No database: a lead magnet that needs a migration step does not get installed.
// syra-state.json is gitignored and holds the operator's send history.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'syra-state.json');

const EMPTY = { version: 1, account: null, leads: {}, actions: [] };

function load() {
  if (!fs.existsSync(FILE)) return JSON.parse(JSON.stringify(EMPTY));
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return Object.assign(JSON.parse(JSON.stringify(EMPTY)), s);
  } catch (e) {
    // A corrupt state file must never cause a re-send of the whole list.
    const backup = FILE + '.corrupt-' + Date.now();
    fs.copyFileSync(FILE, backup);
    throw new Error('syra-state.json is unreadable and was backed up to ' + path.basename(backup) + '. Fix or delete it before sending; continuing would re-send to people who were already contacted.');
  }
}

function save(state) {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, FILE); // atomic: a crash mid-write must not truncate send history
}

// --- leads -----------------------------------------------------------------
// status: pending -> invited -> accepted -> messaged | failed | skipped

function upsertLead(state, lead) {
  const id = lead.lead_id;
  const prev = state.leads[id] || {};
  state.leads[id] = Object.assign({ status: 'pending', attempts: 0, created_at: new Date().toISOString() }, prev, lead);
  return state.leads[id];
}

function setLead(state, id, patch) {
  state.leads[id] = Object.assign({}, state.leads[id] || {}, patch, { updated_at: new Date().toISOString() });
  return state.leads[id];
}

const byStatus = (state, status) => Object.entries(state.leads).filter(([, l]) => l.status === status).map(([id, l]) => Object.assign({ lead_id: id }, l));

// --- action log ------------------------------------------------------------

function logAction(state, { type, leadId, success, error, detail }) {
  state.actions.push({ at: new Date().toISOString(), type, lead_id: leadId || null, success: !!success, error: error || null, detail: detail || null });
  // Caps only ever look back 7 days; keep the file from growing without bound.
  const cutoff = Date.now() - 30 * 86400_000;
  state.actions = state.actions.filter((a) => new Date(a.at).getTime() >= cutoff);
}

function countActions(state, { type, sinceMs, successOnly = true }) {
  const cutoff = Date.now() - sinceMs;
  return state.actions.filter((a) => (!type || a.type === type) && (!successOnly || a.success) && new Date(a.at).getTime() >= cutoff).length;
}

module.exports = { FILE, load, save, upsertLead, setLead, byStatus, logAction, countActions };
