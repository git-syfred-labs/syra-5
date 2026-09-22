# Syra 5

**Everybody talks about Fable 5.1 for sales.**

**Syra 5 runs on a model that costs a fraction of it, and writes better outreach.**

Not because the model is smarter. Because the quality gates are code, not vibes.

---

## What it is

Syra 5 is an outreach engine you install into Claude Code. Give it a CSV of prospects and it:

1. **Qualifies** every lead against your ICP and drops the ones that don't fit
2. **Personalizes** a connection note, a first DM, and a follow-up for each survivor
3. **QA-checks** every asset against deterministic validators and rewrites until it passes
4. **Exports** a send-ready CSV

It does not send. That's deliberate — see [Boundaries](#boundaries).

## Spec

| | |
|---|---|
| **Version** | 5.0.0 |
| **Runtime** | Claude Code |
| **Backend** | Any. Built for `deepseek-v4.1-flash:cloud` via Ollama. Runs on Anthropic models unchanged. |
| **Dependencies** | None. Node's stdlib only. |
| **Quality gates** | 19 deterministic validators, 3 rewrite attempts per lead |
| **Setup** | One conversational interview. Say "Start Syra". |
| **LinkedIn** | Optional UniPile connection. Read-only: connect and check status, never send. |
| **Input** | CSV — name, role, company, LinkedIn URL, website |
| **Output** | `syra-output.csv` |

## Install

```bash
git clone https://github.com/YOURNAME/syra-5 && cd syra-5
```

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
node test/qa.test.js
```

12 regression tests covering signature handling, question counts, greetings, banned
abstractions, and framework leakage.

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

## Boundaries

**Syra 5 never fabricates.** It will not write "congrats on the new role" or "I saw your post"
unless you actually put that in the CSV. It has no access to LinkedIn activity. When it has
nothing specific, it writes from role, company, and website facts, or it drops the lead. Copy
that sounds automated is worse than no copy.

**Syra 5 never sends.** Setup can optionally connect your LinkedIn through UniPile, and Syra will
read connection status from it. But there is no send code path in this repo: the UniPile helper
can test credentials, mint an auth link, and list accounts. That's all it can do.

Automated connection requests carry real account risk, and that decision belongs to whoever owns
the account. Syra hands you a CSV and stops.

If you connect UniPile, your API key lives in `.env`, which is gitignored. Syra never prints it,
never puts it in a URL, and never writes it anywhere else.

## Cost, honestly

Ollama Cloud models are not free — there's a free tier, then a subscription. Pulling weights to
run locally is free but needs the hardware. Either way it's a fraction of frontier per-token
pricing, and Syra works the same on both.

## Licence

MIT. Built by [Syfred](https://syfred.io).
