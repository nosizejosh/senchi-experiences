## 2027-01-01 — D542: The box for offers as you book names WhatsApp, and leaving it empty is a no

- **Decision (#1331; the box is the PRD's, step 5; the rest chosen here for Josh to read):** the Book sheet has a separate box for offers, under the booking terms and apart from them: "Also send me occasional offers on WhatsApp. I can stop them at any time. (Optional)". It is never ticked for the guest, and nothing about the booking depends on it.
- **Leaving it empty is an answer.** D511 has the latest answer from a number count, and a later "Tell me when" sign-up without the tick takes a yes back. Booking is the same: a guest who once said yes and books again without ticking gets no more offers. It loses some who simply passed it by. The other way round, we would write to somebody whose last word to us was an empty box.
- **Kept on the booking:** ticked or not, when, the exact words and their version (`offers_agreed`, `offers_at`, `offers_wording`, `offers_version`). A retry that books nothing new still keeps what they said last, dated as it came.
- **By our clock.** A list's yes keeps the phone's time (D150). Its no counts from when it reached us (`interest_signup.received_at`), or a slow clock would put it before the yes it takes back.
- **Nobody asked, nothing kept, and an earlier answer stands:**
  - an assistant's booking, and one made by somebody signed in from a team, ours, a host's or a partner's: nobody can say yes for a guest;
  - a funeral weekend: its sheet has no box;
  - a guest who gives only an email: the box is about WhatsApp. If they tick it, the sheet says to add a number, and books all the same;
  - a yes on a page whose sentence has changed since it opened. A no on one is still a no.
- **Who sees it:** 82Brands, in System → Guests and data, and the guest in their copy. Never a host or a partner: the yes is to us. Forgetting a guest clears it, and every other yes from that number: a search by email could otherwise clear a no and leave an older yes behind it.
- **One place reads it:** `agreedAndDue()` now takes the latest answer from either place. Everything else in D510 and D511 stays, STOP among it.
- **Why:** D32 wants a yes that means something, and few people join a list before they book, so R11 had almost nobody to write to.
- **For the lawyer:** the sentence, and the new paragraph in the privacy notice.
- **Adds to:** D32, D133, D511.
