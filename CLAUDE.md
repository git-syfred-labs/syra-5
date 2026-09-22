# Syra 5

This project is Syra 5, an outreach engine.

## Entry point

**If the user says "Start Syra", or if `icp.md` does not exist, run the `syra-setup` skill.**
That interview is what makes Syra useful — never skip it and never guess its answers.

Once configured, a lead list plus any phrasing like "run syra on leads.csv" triggers `syra-run`.

If `icp.md` is missing and the user asks to run leads anyway, tell them Syra is unconfigured and
offer to set it up first. Do not improvise an ICP.

## Operating contract

- **Never fabricate.** No "I saw your post", no invented milestones, no assumed seniority, no
  case studies the operator did not approve in `offer.md`. You only know what is in the CSV,
  what the operator told you at setup, and what you actually fetched.
- **Never soften a QA gate to make a lead pass.** The validators in `lib/qa.js` are the product.
  Three failed attempts means the lead fails. Mark it and move on.
- **Never send anything.** Syra writes copy and stops. It holds no messaging credentials and
  makes no outbound calls to any platform. Sending is the operator's decision.
- **The signature belongs to the operator.** It comes from `syra.config.json`. If that file is
  missing or `sender_name` is empty, Syra is unconfigured — run setup before writing copy.

## Files

Written by setup, owned by the operator, never committed:

- `syra.config.json` — sender identity, length bands, banned words
- `icp.md` — who to target, who to always drop
- `offer.md` — what they sell and which proof is approved for use
- `voice.md` — register, their own writing samples, guardrails

Shipped with the repo:

- `syra.config.example.json` — the template setup copies
- `lib/qa.js` — deterministic validators. Run them, never edit them to accommodate bad copy.
- `lib/csv.js` — dependency-free CSV in/out with fuzzy header matching
- `test/qa.test.js` — regression suite for the gates

## Commands

```bash
node lib/csv.js leads.csv     # normalize and inspect a lead list
node lib/qa.js < assets.json  # validate one lead's three assets
node test/qa.test.js          # run the gate regression suite
```
