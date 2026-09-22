'use strict';
// Minimal RFC4180-ish CSV. No dependencies: `npx`-free install is the whole point.

function parse(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r') { /* skip */ }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const KEYMAP = {
  first_name: ['first name','firstname','first','fname','given name'],
  last_name:  ['last name','lastname','last','lname','surname','family name'],
  full_name:  ['name','full name','fullname','contact','contact name'],
  role:       ['role','title','job title','position','headline','job'],
  company:    ['company','company name','organisation','organization','account','employer'],
  linkedin:   ['linkedin','linkedin url','profile','profile url','personal linkedin','linkedin profile','li url'],
  website:    ['website','site','domain','company website','url','web'],
  company_li: ['company linkedin','company url','company profile','organisation linkedin'],
  industry:   ['industry','sector','vertical'],
  country:    ['country','location','geo','region'],
  notes:      ['notes','note','about','description','summary','bio'],
};

function normHeader(h) {
  const k = String(h).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  for (const [canon, aliases] of Object.entries(KEYMAP)) if (aliases.includes(k)) return canon;
  return k.replace(/\s+/g, '_');
}

function toLeads(text) {
  const rows = parse(text);
  if (!rows.length) return { leads: [], headers: [] };
  const rawHeaders = rows[0];
  const headers = rawHeaders.map(normHeader);
  const leads = rows.slice(1).map((r, i) => {
    const o = { _row: i + 2 };
    headers.forEach((h, j) => { const v = (r[j] || '').trim(); if (v) o[h] = v; });
    if (!o.first_name && o.full_name) {
      const parts = o.full_name.split(/\s+/);
      o.first_name = parts[0];
      if (parts.length > 1 && !o.last_name) o.last_name = parts.slice(1).join(' ');
    }
    // Only synthesize an id when the file has none. syra-output.csv carries lead_id, and send.js
    // reads that file back to decide who was already contacted: clobbering the column here would
    // change the dedupe key between write and read and re-contact people.
    if (!o.lead_id) o.lead_id = o.linkedin || o.website || `${o.first_name || '?'}-${o.company || i}`;
    return o;
  });
  return { leads, headers: rawHeaders };
}

const escCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
function toCsv(rows, columns) {
  const cols = columns || [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [cols.join(','), ...rows.map((r) => cols.map((c) => escCell(r[c])).join(','))].join('\n') + '\n';
}

module.exports = { parse, toLeads, toCsv, normHeader };

// CLI: node lib/csv.js leads.csv  -> prints normalized leads as JSON
if (require.main === module) {
  const fs = require('fs');
  const file = process.argv[2];
  if (!file) { console.error('usage: node lib/csv.js <leads.csv>'); process.exit(1); }
  const { leads } = toLeads(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify({ count: leads.length, leads }, null, 2));
}
