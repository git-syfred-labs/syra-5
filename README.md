# Syra 5

**Outreach that holds up on a cheap model.**

Syra 5 doesn't rely on the model to get things right. Every message passes 19 deterministic validators, and anything that fails is rewritten, so a low-cost model can do work you'd otherwise pay frontier prices for.

---

## What it is

Syra 5 is an outreach engine you install into Claude Code. Give it a CSV of prospects and it:

1. **Qualifies** every lead against your ICP and drops the ones that don't fit
2. **Personalizes** a connection note, a first DM, and a follow-up for each survivor
3. **QA-checks** every asset against deterministic validators and rewrites until it passes
4. **Sends** the connection requests, paced and capped
5. **Checks daily** for acceptances and sends the DM to anyone who accepted

Steps 1 to 3 need nothing but a CSV. Steps 4 and 5 need a UniPile account.

## Spec

| | |
|---|---|
| **Version** | 5.0.0 |
| **Runtime** | Claude Code |
| **Backend** | Any. Built for `deepseek-v4.1-flash:cloud` via Ollama. Runs on Anthropic models unchanged. |
| **Dependencies** | None. Node 18+ stdlib only, no `npm install`. |
| **Quality gates** | 19 deterministic validators, 3 rewrite attempts per lead |
| **Tests** | 29 regression tests |
| **Setup** | One conversational interview. Say "Start Syra". |
| **LinkedIn** | Optional, via UniPile. Fixed caps, working hours only, confirmation per batch. |
| **Input** | CSV — name, role, company, LinkedIn URL, website |
| **Output** | `syra-output.csv` |

## Install

```bash
git clone https://github.com/git-syfred-labs/syra-5 && cd syra-5
```

Needs Node 18 or newer. No `npm install` — Syra has no dependencies.

Point Claude Code at a cheap model:

```bash
ollama launch claude --model deepseek-v4.1-flash:cloud
```

Then say:

> **Start Syra**

Syra runs a ten minute interview — who's sending, what you sell, who you target, who you always
drop, which results you're allowed to claim, and how you actually write. Optionally it connects
your LinkedIn through UniPile and checks the connection works. It writes your config from the
answers and offers a test run on the sample list.

You only do this once. After that, drop a CSV in and say **"run syra on leads.csv"**.

### Verifying the gates

```bash
npm test
```

29 regression tests: signature handling, question counts, greetings, banned abstractions,
framework leakage, cap enforcement, send windows, and error classification.

## Why the cheap model is fine

Most AI outreach tools ask a language model to write copy and then ask a language model whether
the copy is good. That fails the same way twice.

Syra judges copy with code. Character caps, exactly one question per message, no em dashes,
no banned abstractions, an approved greeting, the exact signature, no summarizing the prospect's
business back to them, no "I saw your post" when there is no post. Nineteen gates. A failure
returns a specific rewrite instruction and the model tries again, up to three times.

A cheap model fails these gates more often than an expensive one. It just doesn't ship the
failures. That's the entire trick, and it's why the model choice matters less than everyone
assumes.

Run the gates yourself:

```bash
node lib/qa.js <<'JSON'
{"connection_note":"...","dm":"...","followup":"..."}
JSON
```

## Sending

Syra sends connection requests, checks daily for acceptances, and sends the DM once someone
accepts. Three commands:

```bash
node lib/send.js plan syra-output.csv               # what would happen; sends nothing
node lib/send.js connect syra-output.csv --confirm  # send connection requests
node lib/send.js check --confirm                    # detect acceptances, send queued DMs
```

`check` is a command you run, not a daemon. Syra does not install a background service, and
nothing happens while you are not looking.

### The safety model

Outreach automation gets accounts restricted. These are fixed in code, with no setting to
loosen them:

| | |
|---|---|
| **Send window** | Mon to Fri, 08:00 to 18:00 local |
| **Spacing** | 60 to 180 seconds between any two actions, randomized |
| **Daily** | 15 connects, 25 messages, 35 actions total |
| **Weekly** | 80 connection requests |
| **New accounts** | Scaled to 25% for the first 4 days, 50% to day 8, 75% to day 15 |
| **Confirmation** | Every batch needs an explicit yes. Approval never carries over. |
| **Stops on** | Account checkpoint, credential failure, or an invitation throttle |

Syra keeps a local record of everyone it has contacted in `syra-state.json` and will not
contact them twice.

If you want higher limits, this is the wrong tool. The numbers are set for an account nobody
is watching, because that is what this is.

## Before you use this

**Automated connection requests and messages violate LinkedIn's User Agreement.** LinkedIn
restricts and bans accounts for it. The caps above reduce the risk; they do not remove it.

You are responsible for the account you connect and for what Syra sends from it. If that is
not a risk you want, use Syra for the copy and send it by hand — steps 1 to 3 work perfectly
well on their own and need no LinkedIn connection at all.

**Syra never fabricates.** It will not write "congrats on the new role" or "I saw your post"
unless you put that in the CSV. It has no access to LinkedIn activity. When it has nothing
specific, it writes from role, company, and website facts, or it drops the lead.

Your UniPile API key lives in `.env`, which is gitignored. Syra never prints it, never puts it
in a URL, and never writes it anywhere else.

## Cost, honestly

Ollama Cloud models are not free — there's a free tier, then a subscription. Pulling weights to
run locally is free but needs the hardware. Either way it's a fraction of frontier per-token
pricing, and Syra works the same on both.

## Licence

MIT. Built by [Syfred](https://syfred.io).
