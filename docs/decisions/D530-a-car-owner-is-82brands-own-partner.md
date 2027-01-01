## 2027-01-01 — D530: Somebody with cars applies on a phone and becomes 82Brands' own partner

- **Decision (Josh, 1 January 2027; #1120):** a car owner with no host is a partner. What they give is car rental, and their agreement is with 82Brands.
  - On approval they are a partner of the platform's own organisation (partner type `driver`), as a guide is of the host chosen for them (D292). Nobody else stands between, and nothing on their pages says "host" or offers them experiences, trails or **Become a host**.
  - **Cars for hire** is a third answer to "What will you sell?". It has its own form, made for a phone: about you, your cars, what's left. Each answer is saved as it is given, and only what was just typed is sent, so a page left open elsewhere never puts an older answer back. They can finish on another phone by signing in. Choosing it takes nothing away from a host's or guide's answers until it is sent.
  - Their cars are listed while they apply, by hand or from a spreadsheet (D527 to D529), up to a limit (30, `applicantCars`). To send it they need one car, and a price on each. Papers can come after: they can be added while 82Brands reads the rest. Photos wait for the yes, because they are made public copies.
  - **Nothing is sold before the yes (D291).** An applicant's cars are in no count, no product and not in System → Cars for hire.
  - 82Brands reads the person, every car and price, and the papers on one screen. Its yes to them is its yes to those cars, each as it was read: one that changed or came since refuses the whole yes. A car still can't go until its papers are checked (D166).
  - **The switch (`ownersApply`) is off** until the lawyer and the insurer have answered. Off, nobody can choose it, save it, send it or be taken on.
  - When one who wasn't taken on asks us to remove them (D330), their cars and papers go too.
- **Why:** owners have no host and need none. Most will do this on a phone, over more than one sitting.
- **Not here:** an approved owner's cars are in no ride search yet, and guests can't book one by itself. That is #1121, which prices a trip from each car (D528); until then the approval and the manual say so, and the rule on partners without work (R21) doesn't count car owners.
- **Changed from the design board and the issue:** finishing later is by signing in, not by a link, because the page holds papers; where we pay them is added after the yes, in Your money, as every partner does (#67); the agreement is signed after we ring them, with no promise of how; and we don't ask whether they drive themselves, since each car says whether it comes with a driver.
- **Replaces:** nothing; adds to D291 and D292.
- **Migration:** 0180, `org_application.home_area` and `reach`.
