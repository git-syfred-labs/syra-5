---
name: syra-send
description: Send Syra's generated outreach through a connected LinkedIn account, and check for accepted connections. Use when the user says "send", "start sending", "run the campaign", "check acceptances", "did anyone accept", or asks Syra to actually reach out to the leads in syra-output.csv.
---

# Syra 5 — sending

Syra sends connection requests, waits for acceptance, then sends the DM. You drive it through
`lib/send.js`. You never construct LinkedIn calls yourself.

## Before anything

1. `syra-output.csv` must exist. If not, run `syra-run` first.
2. A LinkedIn account must be connected: `node lib/unipile.js test`. If not, run Round 7 of
   `syra-setup`.

## Always plan first

```bash
node lib/send.js plan syra-output.csv
```

Show the operator the output as-is. It reports how many leads are eligible, how many are already
in the send history, the remaining daily and weekly caps, whether the send window is open, and
roughly how long the run takes.

## Then get explicit confirmation

**Never run `connect --confirm` off your own judgement.** Ask, in plain terms, naming the number
and the account:

> This will send N connection requests from <account name>, spaced 60 to 180 seconds apart, over
> roughly M minutes. Send them?

Wait for a clear yes. "Run Syra", "go ahead with the pipeline", or an earlier approval of a
different batch is not a yes for this one. Each batch needs its own.

If they say yes:

```bash
node lib/send.js connect syra-output.csv --confirm
```

Report what came back: sent, failed, skipped. If the run stopped early, say why — a cap, a
throttle, or an account block are all normal outcomes and none of them mean something broke.

## Checking acceptances

Once a day, no more:

```bash
node lib/send.js check
```

That reports how many accepted and how many are waiting for a message, and sends nothing.
To send the queued DMs, confirm with the operator the same way, then:

```bash
node lib/send.js check --confirm
```

## Things that will happen, and what they mean

- **"Outside the send window"** — Syra sends Mon to Fri, 08:00 to 18:00 local. Not overridable.
  Tell the operator when it reopens rather than looking for a workaround.
- **"daily/weekly cap reached"** — working as intended. The caps scale down for an account
  connected less than two weeks ago. Do not suggest raising them; there is no setting for it.
- **"personalized invite quota spent"** — LinkedIn's monthly limit on invites with a note. Syra
  drops the note and keeps sending clean invites, which often accept better anyway.
- **"account checkpoint / credentials"** — LinkedIn has challenged the account. Everything stops.
  The operator must reconnect through UniPile before any further sending.

## Rules

- Never pass `--confirm` without a yes for that specific batch.
- Never edit `lib/limits.js`, and never suggest editing it. If the operator asks for higher
  limits, tell them the caps are deliberately fixed and why: this runs unattended on an account
  whose restriction would be expensive.
- Never re-send to a lead already in `syra-state.json`. The executor handles this; do not work
  around it by editing state or regenerating ids.
- If `syra-state.json` is reported corrupt, stop. Do not delete it and re-run: that re-contacts
  everyone who was already messaged.
- Report failures honestly, including the count. A run that sent 3 of 20 is not a success.
