# Senchi test plan: smoke

A short plan for trying the Test Lab itself: the Test Lab plan's sections F to I make a round from it, report on it, review and pay (#484, D156). Its tests repeat tests from the planner plan, so they work on the test site as it is. It replaces the plan that section D of the Test Lab plan had you paste.

## 0. Test data

Nothing to set up: the planner's seeded lake day-out.

## A. Opening the planner

### A1. Open a lake day-out · 5 min · guest
**Steps:** Home → tap the Lake day-out postcard → on its page tap **Plan your day** (the dashed box under the price).

**Expected:** `/plan/lake-day-out` opens in the occasion's colours with "Back to Lake day-out" at the top.

### A2. Back to the occasion · 6 min · guest
**Steps:** Tap **Back to Lake day-out**.

**Expected:** The occasion page again.

## B. Shaping the day

### B1. Shape the day · 8 min · guest
**Steps:** In `/plan/lake-day-out`, tap the **Riverside lunch** card.

**Expected:** A sheet rises: "Food, 15:30", Riverside lunch, "I've put this at 15:30, ending about 16:45.", **Earlier** and **Later**, "Or swap for" listing Celebratory riverside lunch and Riverside dinner, each with its price a person, then **Remove from my day**. **Done** or tapping the dimmed page closes it.
