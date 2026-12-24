# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**For guests** <!-- for: tester, host, partner -->
- **Treasure trails:** an experience can have stories and viewpoints hidden along the way. **See the trail**, then **Start looking**: your phone shows where they are and each opens when you reach it. The view closes while you walk, and the camera goes off near water. Without the camera it's a ring that turns with you. **Practise where you are** works anywhere: try it on the experience called Guided gorge walk, a made-up test trail (#128).
- **Share what you found:** **Record** makes a short clip with no sound. It stays on your phone until you share it, save it or add it to your group's album (#129).
- **Look around before you book:** turn round inside a photo of the place. The test ones are ordinary wide photos and say so (#137).
- **Near me**, **Tell me when I arrive** and talking to the planner work in Chrome again: our own setting was blocking them (#705).
- **Privacy notice:** a new section on treasure trails and looking around (privacy-2026-12-24-d817eacf).

**For hosts and partners** <!-- for: host, partner -->
- **Treasure trails** in a partner's menu, and **Treasure trail** on a product's page: write the trail, standing at each spot; the host publishes it once someone has walked it (#128).
- **Look around** on a product's page: up to 6 places, from a 360 photo, a phone panorama or a wide photo (#137).

**Platform** <!-- for: sys-admin -->
- System → Planner has a **Treasure trails** card (D285).

**Retest**
- [Senchi test plan: treasure trails and Look around](test-plans/trails.md): A, B, C, D, E, F, G, H (new)
- [Senchi test plan: near you](test-plans/near-you.md): A
