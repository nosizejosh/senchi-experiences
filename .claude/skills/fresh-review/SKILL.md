---
name: fresh-review
description: Have a reviewer that didn't build the change check it before a feature or one-way-door pull request is marked ready (D89). The reviewer gets only the diff, the issue, CLAUDE.md and the decisions it names, never the chat. Skip for chores and docs-only pull requests.
---

# Fresh review before ready (D89)

The agent that built a change grades it generously: it knows what it meant. A reviewer with none of that context reads only what's there. Adapted from Matt Pocock's `code-review` skill (MIT, see `../THIRD_PARTY.md`).

Use Claude Code's `/code-review` if this session has it. Otherwise:

## 1. Package what the reviewer may see

Fetch first: `git fetch origin develop`, and merge it if it moved. Another chat may have merged the same fix while you built yours (#772).

```bash
mkdir -p /tmp/review-<n>
git diff --merge-base origin/develop > /tmp/review-<n>/diff.patch     # stacked branch: diff against the branch below
# in a shallow clone there is no merge base ("fatal: no merge base found"): diff against the commit the branch was cut from, `git diff <that sha> HEAD`
gh api repos/nosizejosh/senchi-experiences/issues/<issue> --jq .body > /tmp/review-<n>/issue.md
cp CLAUDE.md /tmp/review-<n>/
cp docs/decisions/D<n1>-*.md docs/decisions/D<n2>-*.md /tmp/review-<n>/   # D214 onward; older ones: awk '/— D(<n>):/{p=1;print;next} /^## /{p=0} p' docs/decisions.md
```

Add the `docs/code/` pages the change touches. Nothing from the chat: no summary of what you meant, and no list of what you already checked.

## 2. Two axes, two reviewers, in parallel

Start both as subagents, each with a fresh context, each told the repository is checked out read-only (no edits, commits, pushes or servers; never open `.env`).

- **Standards:** does the diff follow CLAUDE.md, the decisions it names and the `docs/code/` pages for the area? Look for the Critical rules first (guest page bars, paid status only from the server, amounts from the server, no guest contact details in logs, security baseline, RLS on tenant tables), then one-way doors (`docs/code/35-one-way-doors.md`). Also: a test that can't fail (it recomputes the expected value the way the code does, or asserts through the code's own internals), and smoke lines that can't fail (`! grep` under `set -e`, #253) or check lines that log "skip" and pass when their fixture is missing (#386). Public words and structured data: nothing a guest page or JSON-LD says that the page's own facts don't (D96), and no placeholder config value (Josh's number, D42) published where search engines keep it (#386). Anything new the site keeps or sends about a visitor (on the phone or to the server) is in the privacy notice, in words that are true (#406, #410). A pull request never loosens a guard, check or approval gate it must itself pass (the migration guard, the docs guard, a one-way-door test): changing one is its own pull request, decided with Josh (#347). New smoke lines were run against the production build before ready, as the user they name (#472: a user in no organisation gets a redirect, not the page). A smoke line added between a `check` and the `grep` or `nogrep` meant for its body changes what that grep reads (#546: the sitemap guard read a 404 page). Words that tell guests what happens (help, FAQs, notices) match the code that does it, not another doc (#546: a declined stop cancels the whole booking). When a number becomes a setting (D267), its old value is gone from words everywhere: manual pages, docs/code, test plans, the privacy notice, product hints, UI copy and code comments say "by default" or read the setting (#660 to #670: every pull request in that batch missed some). When a diff removes a request field, search `.github/workflows/smoke.yml` and `scripts/` for it: a smoke step still sending it fails only in CI (#719, #764). Where a record keeps the rules it was made under, every later reader uses the kept values, including re-checks, a booked group's path, and a value read again under a lock (#660, #661, #662). When a shared function starts to answer something new (a state, a field), every caller that reads it still does what it did: list the callers, and the areas the issue said to leave alone (#734: `full` for departures reached moves, quotes and weather swaps). A test plan's Expected for an input is worked out against the input itself: a number box clamps to its min and max, so "type 6000" saves 5,000 (#670). A message by a new channel, or to a list, goes only to people whose ticked words name it (#715: "on WhatsApp or by email" isn't a yes to texts), and turning things on for launch doesn't set it off by itself. A time worked out in the database and in the app is rounded the same way in both (#715: `::bigint` rounds, `Math.floor` doesn't, and half of partners' answers were refused). A check that uses today's date passes at every hour (#723: one failed after 22:00). A change to how many are held or needed is tried where there is only one to have, with the price kept too (#809: the check had three cars, and a one-room stay couldn't move). A record written after a send says what it was about, so a stop moved meanwhile isn't marked as told; and once a job marks its work done sooner, list what else it did for that row (#817: suppliers would have been missed). A page anyone with a link can read, once it draws from a booking, still hides what only members may see (#753). A change that takes a new row lock inside a transaction: name the order every other path takes those rows in; the other way round deadlocks (#792: a refund by hand took the payment, then the booking). A check that writes rows by hand (a paid order, a refund) writes what the code writes, all of it: a shortcut proves nothing about the real one (#776). A stand-in for another service copies its documented sample, with the link beside it (#777). CI's value for a setting isn't the code's default, or ignoring the setting passes (#870). Where the build departs from what Josh wrote, the decision says so in those words and the pull request asks him (#870: D355 gave him credit for the opposite of his rule). When a change alters what a stored or worked-out value may be, list every place that reads it, with rows stored before the change and mixed cases (#751: old `blob:` logos were still drawn on three screens; #750: a host that is also a partner lost its page). When a change moves who or what a record belongs to, follow everything else that hangs off the record: the payout account, the tax number, drafts and failed attempts (#747: Pay now would still have paid the old payee's account). A change that makes a new state possible (a paid stay with orders that is part paid again): list every place that reads that state (what is left, what the host may tap, what marks it paid), not only those in the diff (#973: three sums and the host app had never seen it). A check that pays "the rest" through the API proves the server, not what the guest is shown: where money is left to pay, it also reads the booking page's own sum, and pays a part of it (#974).
- **Spec:** against the issue: what was asked for and is missing or partial, what was built that wasn't asked for, and what looks done but is wrong. Quote the issue line for each.
- **Spec, for money and deletes (#729 to #731, where every review round found one):**
  - Money switched on by a setting: what was already paid another way before it, during a gap in it, and after it goes off and on again? A stop is paid once across all of those, and an old record changed later (cancelled, refunded) doesn't bring it back.
  - A partial refund, a failed transfer and a payout taken down to nothing each still have a way to finish.
  - A new way for money to be uncertain: read every place that asks "is this paid, refunded or owed?" for a row that stays in the middle for days (#752: a second refund by hand, a sweep and two earnings sums got it wrong).
  - A delete: follow the foreign keys of everything deleted, "set null" ones too, and look for the person in the audit log. Its audit row is written in the same transaction.

Ask each for findings most severe first: file and line, the failure scenario, the smallest fix, under 500 words. Keep the two reports apart; don't merge or rerank them.

## 3. Act on it

Fix each real finding, or answer it in the pull request under **Proof** ("Fresh review: 5 findings, 4 fixed, 1 answered: …"). Re-run the checks the fixes touch. A fix to a check is proved red first again (D86).

Before marking ready, run the docs guard on the description: `node scripts/pr-guard.mjs --body-file body.md --base-sha origin/develop --base develop --head <branch>` (#546: two ready pull requests failed it on the Commands line).
