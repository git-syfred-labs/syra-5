# Syra 5

This project is Syra 5, an outreach engine.

## Entry point

**If the user says "Start Syra", or if `icp.md` does not exist, run the `syra-setup` skill.**
"Connect LinkedIn" or "set up UniPile" on an already-configured install runs Round 7 of that
skill on its own.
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
- **Sending requires a yes for that batch.** Run `node lib/send.js plan` first, show the operator
  the numbers, and only pass `--confirm` after they agree to that specific run. An earlier
  approval never carries over. See the `syra-send` skill.
- **The caps are not negotiable.** `lib/limits.js` is fixed: working hours only, 60-180s between
  actions, daily and weekly ceilings that ramp down for a new account. Never edit it, never
  suggest editing it, never work around it.
- **Never re-contact.** `syra-state.json` is the record of who has been reached. If it is corrupt,
  stop and say so. Deleting it and re-running messages everyone a second time.
- **Guard the UniPile key.** If the operator connected LinkedIn, an API key lives in `.env`.
  Never print it, never put it in a URL or query string, never copy it into any other file.
  `.env` is gitignored and must stay that way.
- **The signature belongs to the operator.** It comes from `syra.config.json`. If that file is
  missing or `sender_name` is empty, Syra is unconfigured — run setup before writing copy.

## Files

Written by setup, owned by the operator, never committed:

- `.env` — UniPile DSN and API key, if LinkedIn was connected
- `syra-state.json` — send history and per-lead status
- `syra.config.json` — sender identity, length bands, banned words
- `icp.md` — who to target, who to always drop
- `offer.md` — what they sell and which proof is approved for use
- `voice.md` — register, their own writing samples, guardrails

Shipped with the repo:

- `syra.config.example.json` — the template setup copies
- `lib/qa.js` — deterministic validators. Run them, never edit them to accommodate bad copy.
- `lib/csv.js` — dependency-free CSV in/out with fuzzy header matching
- `lib/send.js` — the executor: plan, connect, check, status
- `lib/limits.js` — fixed caps and the send window
- `test/` — 29 regression tests across the gates and the send logic

## Commands

```bash
node lib/unipile.js test      # verify UniPile credentials, list connected accounts
node lib/unipile.js link      # create a hosted LinkedIn auth link
node lib/send.js plan out.csv # what sending would do; sends nothing
node lib/send.js status       # send history and remaining caps
node test/qa.test.js && node test/send.test.js
node lib/csv.js leads.csv     # normalize and inspect a lead list
node lib/qa.js < assets.json  # validate one lead's three assets
node test/qa.test.js          # run the gate regression suite
```
