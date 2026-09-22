'use strict';
// Send caps. Deliberately NOT configurable.
//
// These numbers are well below what a warmed, monitored account can take. This tool gets
// installed by people who will not be watching it, on accounts that are not theirs to lose.
// Raising them is how accounts get restricted, so there is no knob to raise them.

const { countActions } = require('./state');

const CAP = {
  connectsPerDay: 15,
  messagesPerDay: 25,
  totalPerDay: 35,
  connectsPerWeek: 80,   // LinkedIn enforces roughly 100 invites per rolling 7 days
};

// A freshly connected account has no history with LinkedIn and tolerates far less volume than
// one it has watched behave normally for weeks.
function rampMultiplier(connectedAt) {
  if (!connectedAt) return 0.25; // unknown age: assume brand new
  const days = (Date.now() - new Date(connectedAt).getTime()) / 86400_000;
  if (days < 4) return 0.25;
  if (days < 8) return 0.5;
  if (days < 15) return 0.75;
  return 1;
}

const scale = (cap, mult) => Math.max(1, Math.round(cap * mult));

function remaining(state) {
  const mult = rampMultiplier(state.account && state.account.connected_at);
  const DAY = 86400_000, WEEK = 7 * DAY;
  const connToday = countActions(state, { type: 'CONNECT', sinceMs: DAY });
  const msgToday = countActions(state, { type: 'MESSAGE', sinceMs: DAY });
  const connWeek = countActions(state, { type: 'CONNECT', sinceMs: WEEK });
  const total = connToday + msgToday;
  return {
    ramp: mult,
    connects: Math.max(0, scale(CAP.connectsPerDay, mult) - connToday),
    messages: Math.max(0, scale(CAP.messagesPerDay, mult) - msgToday),
    connectsWeek: Math.max(0, CAP.connectsPerWeek - connWeek),
    total: Math.max(0, scale(CAP.totalPerDay, mult) - total),
    used: { connToday, msgToday, connWeek },
  };
}

function canRun(state, type) {
  const r = remaining(state);
  if (r.total <= 0) return { ok: false, reason: 'daily total cap reached' };
  if (type === 'CONNECT') {
    if (r.connects <= 0) return { ok: false, reason: 'daily connection cap reached' };
    if (r.connectsWeek <= 0) return { ok: false, reason: 'weekly connection cap reached' };
  }
  if (type === 'MESSAGE' && r.messages <= 0) return { ok: false, reason: 'daily message cap reached' };
  return { ok: true };
}

// Working hours only, Mon-Fri. Sending at 03:00 on a Sunday is the clearest automation tell there is.
function inSendWindow(d = new Date()) {
  const day = d.getDay();
  const hour = d.getHours();
  if (day === 0 || day === 6) return { ok: false, reason: 'weekend' };
  if (hour < 8 || hour >= 18) return { ok: false, reason: 'outside 08:00-18:00 local' };
  return { ok: true };
}

// 60-180s between any two actions, randomized. Never burst.
const GLOBAL_MIN_MS = 60_000, GLOBAL_MAX_MS = 180_000;
const nextGapMs = () => GLOBAL_MIN_MS + Math.random() * (GLOBAL_MAX_MS - GLOBAL_MIN_MS);

module.exports = { CAP, rampMultiplier, remaining, canRun, inSendWindow, nextGapMs, GLOBAL_MIN_MS, GLOBAL_MAX_MS };
