'use strict';
// UniPile connection helper. Node 18+ global fetch, no SDK, no dependencies.
//
// Credentials live in .env (gitignored) or the environment. They are never printed, never
// placed in a URL or query string, and never written to any file Syra generates.

const fs = require('fs');
const path = require('path');

// Node 18 brought global fetch and FormData. On older runtimes the failure is a bare
// "fetch is not defined" deep inside a request, which reads like a Syra bug rather than a
// missing prerequisite.
if (typeof fetch !== 'function' || typeof FormData !== 'function') {
  console.error(`\n  Syra needs Node 18 or newer. You are on ${process.version}.\n  Install a current Node from https://nodejs.org and try again.\n`);
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');

function loadEnv() {
  const f = path.join(ROOT, '.env');
  if (fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2].trim().replace(/^["']|["']$/g, '');
      if (!(m[1] in process.env)) process.env[m[1]] = v;
    }
  }
  const dsn = (process.env.UNIPILE_DSN || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const key = (process.env.UNIPILE_API_KEY || '').trim();
  return { dsn, key };
}

const mask = (s) => (!s ? '(empty)' : s.length <= 8 ? '*'.repeat(s.length) : s.slice(0, 3) + '*'.repeat(s.length - 6) + s.slice(-3));

function requireCreds() {
  const { dsn, key } = loadEnv();
  const missing = [];
  if (!dsn) missing.push('UNIPILE_DSN');
  if (!key) missing.push('UNIPILE_API_KEY');
  if (missing.length) {
    console.log(JSON.stringify({
      ok: false, error: 'missing_credentials', missing,
      hint: 'Create a .env file in the project root with UNIPILE_DSN and UNIPILE_API_KEY. See .env.example. Never commit it.',
    }, null, 2));
    process.exit(1);
  }
  return { dsn, key };
}

async function call(method, route, body) {
  const { dsn, key } = requireCreds();
  const url = `https://${dsn}/api/v1${route}`;
  let res, text;
  try {
    res = await fetch(url, {
      method,
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json', accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    text = await res.text();
  } catch (e) {
    return { ok: false, status: 0, error: 'network_error', detail: String(e.message || e), dsn };
  }
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON body */ }
  return { ok: res.ok, status: res.status, body: json, raw: json ? undefined : text.slice(0, 400) };
}

function diagnose(r) {
  if (r.status === 401 || r.status === 403) return 'The API key was rejected. Check UNIPILE_API_KEY, and that it belongs to this DSN.';
  if (r.status === 404) return 'Endpoint not found. Check UNIPILE_DSN: it is the host only, e.g. api8.unipile.com:13843 with no https:// and no trailing path.';
  if (r.error === 'network_error') return 'Could not reach that DSN. Check the hostname and port from your UniPile dashboard.';
  if (r.status >= 500) return 'UniPile returned a server error. Wait a moment and try again.';
  return null;
}

async function cmdTest() {
  const { dsn, key } = requireCreds();
  const r = await call('GET', '/accounts');
  if (!r.ok) {
    console.log(JSON.stringify({ ok: false, dsn, api_key: mask(key), status: r.status, error: r.body || r.raw || r.error, hint: diagnose(r) }, null, 2));
    process.exit(1);
  }
  const items = (r.body && (r.body.items || r.body.data)) || [];
  const linkedin = items.filter((a) => String(a.type || a.provider || '').toUpperCase() === 'LINKEDIN');
  console.log(JSON.stringify({
    ok: true, dsn, api_key: mask(key),
    accounts_total: items.length,
    linkedin_accounts: linkedin.map((a) => ({ id: a.id, name: a.name || a.username || null, status: a.sources ? a.sources.map((s) => s.status).join(',') : (a.status || 'unknown') })),
  }, null, 2));
}

async function cmdLink() {
  const { dsn } = requireCreds();
  const minutes = Number(process.argv[3] || 30);
  const payload = {
    type: 'create',
    providers: ['LINKEDIN'],
    api_url: `https://${dsn}`,
    expiresOn: new Date(Date.now() + minutes * 60_000).toISOString(),
  };
  const r = await call('POST', '/hosted/accounts/link', payload);
  if (!r.ok) {
    console.log(JSON.stringify({ ok: false, status: r.status, error: r.body || r.raw || r.error, hint: diagnose(r) }, null, 2));
    process.exit(1);
  }
  const url = r.body && (r.body.url || r.body.link);
  console.log(JSON.stringify({ ok: true, url, expires_in_minutes: minutes, note: 'Open this link to connect a LinkedIn account. It is single use and expires.' }, null, 2));
}

async function cmdAccounts() {
  const r = await call('GET', '/accounts');
  if (!r.ok) { console.log(JSON.stringify({ ok: false, status: r.status, error: r.body || r.raw, hint: diagnose(r) }, null, 2)); process.exit(1); }
  const items = (r.body && (r.body.items || r.body.data)) || [];
  console.log(JSON.stringify({ ok: true, count: items.length, accounts: items.map((a) => ({ id: a.id, type: a.type || a.provider, name: a.name || a.username || null, created_at: a.created_at || null })) }, null, 2));
}

const USAGE = `Syra UniPile helper

  node lib/unipile.js test           verify DSN + API key, list connected accounts
  node lib/unipile.js link [minutes] create a hosted LinkedIn auth link (default 30)
  node lib/unipile.js accounts       list all connected accounts

Credentials come from .env (UNIPILE_DSN, UNIPILE_API_KEY). Never commit that file.
This helper connects accounts and reads their status. It does not send anything.`;

if (require.main === module) {
  const cmd = process.argv[2];
  const run = { test: cmdTest, link: cmdLink, accounts: cmdAccounts }[cmd];
  if (!run) { console.log(USAGE); process.exit(cmd ? 1 : 0); }
  run().catch((e) => { console.log(JSON.stringify({ ok: false, error: String(e.message || e) }, null, 2)); process.exit(1); });
}

module.exports = { loadEnv, mask, call, requireCreds, diagnose };
