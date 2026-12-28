## 2026-12-28 — D459: a tour organiser is removed when they ask, once paused and with nobody still going on a trip of theirs

- **Decision (#1071, before organisers are switched on):** **Remove their details**, on a paused organiser in System → Organisations, deletes for good what D330 deletes for an applicant: the application, the page, the photo and its stored copy, the line and number, the account and its sign-ins.
- **Their past trips stay,** because they are the travellers' too. Each loses the link to them, and they leave it as anyone who leaves does (D260): their first name, number, key, comments, wishes, hunts and their photos in its album go. A title with their name in it goes too; another stays until the plan is forgotten (60 days after the trip, by default). Nobody's number is shared with anyone on it any more. It has no organiser afterwards: if someone wants a photo taken out of its album, they ask us.
- **Hard blocks (D88), in the server, on top of D330's:**
  - A sys-admin with two-step sign-in, who types their web address.
  - Paused first. A pause closes the page and joining at once, and they are emailed why, so nothing of theirs can change while it runs.
  - Nobody still going on a trip of theirs. A name they wrote down or a booking that stands is somebody. A trip to come that nobody else is on, and that isn't booked, doesn't count: it would hold up a request to be deleted for no traveller's sake. It closes and lets go of them.
  - Every refusal is asked twice: before their photos go, and again, under locks, as the rest does in one transaction.
  - Anything else that points at them stops it, as D330 reads from the database's own foreign keys.
- **What stays:** the event that it was done, by an id, with counts. The words typed beside the events about them (why they were paused, sent back or declined) go with them; for an applicant too, from now on.
- **Not reached:** what they booked or joined as a guest. The screen says to copy their number first and search for it in Guests and data (#348), which refuses while a trip is to come.
- **Why:** the privacy notice says anyone can ask us to delete what we hold, and until now an approved organiser could only be paused.
- **Changes:** D330's "never an approved application", for a tour organiser alone. A host or a partner is still never removed here.
