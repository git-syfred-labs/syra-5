'use strict';
// LinkedIn actions over UniPile's REST API. Routes and body shapes verified against
// unipile-node-sdk: POST /users/invite is JSON, POST /chats is multipart/form-data.

const { call } = require('./unipile');

// Every UniPile list endpoint is cursor paginated and returns one page. Reading only page one
// silently truncates: relations come back 20 at a time, so acceptance detection would never see
// a lead beyond the first 20 connections. Always drain.
async function drain(route, params, maxPages = 100) {
  const items = [];
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams(Object.assign({}, params, cursor ? { cursor } : {}));
    const r = await call('GET', `${route}?${q}`);
    if (!r.ok) return { ok: false, status: r.status, error: r.body || r.raw || r.error, items };
    items.push(...((r.body && r.body.items) || []));
    const next = r.body && r.body.cursor;
    if (!next || next === cursor) break;
    cursor = next;
  }
  return { ok: true, items };
}

const listRelations = (accountId) => drain('/users/relations', { account_id: accountId });
const listSentInvitations = (accountId) => drain('/users/invite/sent', { account_id: accountId });

async function resolveProfile(accountId, identifier) {
  const q = new URLSearchParams({ account_id: accountId });
  return call('GET', `/users/${encodeURIComponent(identifier)}?${q}`);
}

// LinkedIn URL -> the public identifier UniPile expects.
function publicIdFromUrl(url) {
  if (!url) return null;
  const m = String(url).match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]) : String(url).trim() || null;
}

const errText = (e) => {
  if (!e) return '';
  if (typeof e === 'string') return e.toLowerCase();
  const o = e;
  const parts = [o.message, o.detail, o.title, o.type, o.reason];
  try { if (o.body) parts.push(JSON.stringify(o.body)); } catch { /* ignore */ }
  return parts.filter(Boolean).map(String).join(' ').toLowerCase();
};

// The NOTE is the problem, not the invite. LinkedIn returns this once the monthly personalized
// invite quota is spent, even for someone never invited before.
const isNoteRejection = (e) => {
  const t = errText(e);
  return ['note', 'personalized', 'add a message', 'free plan', 'customized invitation', 'cannot_resend_yet', 'temporary provider limit', 'resend yet'].some((x) => t.includes(x));
};

// Account-level block: stop the whole run, not just this lead.
function accountBlock(e) {
  const t = errText(e);
  if (['checkpoint', '2fa', 'otp', 'captcha', 'verification', 'challenge'].some((x) => t.includes(x))) return 'checkpoint';
  if (['credential', 'unauthorized', 'reconnect', 'invalid_account', 'disconnected', 'account not found'].some((x) => t.includes(x))) return 'credentials';
  return null;
}

const isThrottle = (e) => {
  const t = errText(e);
  return t.includes('cannot_resend_yet') || t.includes('temporary provider limit') || t.includes('resend yet');
};

const isTransient = (e) => {
  const t = errText(e);
  return ['fetch failed', 'econnreset', 'etimedout', 'enotfound', 'econnrefused', 'eai_again', 'socket hang up', 'network', 'timeout'].some((x) => t.includes(x));
};

// Send a connection request. If the note is rejected, retry clean rather than losing the lead,
// and report it so the caller can stop attaching notes for the rest of the run.
async function sendInvitation(accountId, providerId, message) {
  const body = { account_id: accountId, provider_id: providerId };
  if (message) body.message = message;
  let r = await call('POST', '/users/invite', body);
  if (r.ok) return { ok: true, noteDropped: false, body: r.body };
  if (message && isNoteRejection(r.body || r.raw)) {
    const clean = await call('POST', '/users/invite', { account_id: accountId, provider_id: providerId });
    if (clean.ok) return { ok: true, noteDropped: true, body: clean.body };
    r = clean;
  }
  return { ok: false, status: r.status, error: r.body || r.raw || r.error };
}

// POST /chats is multipart/form-data, with attendees_ids repeated per attendee.
async function startChat(accountId, providerId, text) {
  const { requireCreds } = require('./unipile');
  const { dsn, key } = requireCreds();
  const form = new FormData();
  form.append('account_id', accountId);
  form.append('text', text);
  form.append('attendees_ids', providerId);
  let res, raw;
  try {
    res = await fetch(`https://${dsn}/api/v1/chats`, { method: 'POST', headers: { 'X-API-KEY': key, accept: 'application/json' }, body: form });
    raw = await res.text();
  } catch (e) {
    return { ok: false, status: 0, error: { message: String(e.message || e) } };
  }
  let json = null;
  try { json = JSON.parse(raw); } catch { /* non-JSON */ }
  return res.ok ? { ok: true, body: json } : { ok: false, status: res.status, error: json || raw.slice(0, 400) };
}

module.exports = {
  listRelations, listSentInvitations, resolveProfile, publicIdFromUrl,
  sendInvitation, startChat,
  isNoteRejection, accountBlock, isThrottle, isTransient, errText,
};
