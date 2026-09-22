# Syra 5

This project is Syra 5, an outreach engine. When the user gives you a lead list, run the
`syra-run` skill.

## Operating contract

- **Never fabricate.** No "I saw your post", no invented milestones, no assumed seniority.
  You only know what is in the CSV and what you actually fetched. Everything else is off limits.
- **Never soften a QA gate to make a lead pass.** The gates in `lib/qa.js` are the product.
  If copy fails three times, it fails. Mark it and move on.
- **Never send anything.** Syra 5 writes copy and stops. It has no LinkedIn credentials and
  makes no outbound requests to any messaging platform. Sending is the operator's decision.
- **The signature is the operator's, not mine.** Read it from `syra.config.json`. Confirm it
  before the first run if it still holds the default.

## Layout

- `syra.config.json` — sender identity, length bands, banned words. Edit this first.
- `icp.md` — the operator's ideal customer profile. Stage 1 filters against it.
- `lib/qa.js` — deterministic validators. Run, never edit to accommodate bad copy.
- `lib/csv.js` — dependency-free CSV in/out with fuzzy header matching.

## Running

```bash
node lib/csv.js leads.csv     # normalize and inspect
node lib/qa.js < assets.json  # validate one lead's three assets
```
