## 2026-12-31 — D489: The Supply desk reads what a paper is and its last day off the photo, and a person confirms each

- **Decision (#1104, the half that waited for #1264):** a pack's licence and insurance come as photos (D444). On a pack's page in **Packs to check**, a sys-admin can ask the Supply desk to read one: **what it is** and **the last day it is good for**. Nothing else on it is read.
  - **A suggestion, in two parts.** The kind and the day are shown apart, each with its own **Use it**. Neither fills in the form by itself, and only **Confirm it** writes them down, with who. With the desk off, the same form is filled in from the photo by hand.
  - **The day has to be on the paper.** The desk writes the day and copies the words it read it from; our code reads the words again and drops the day when they don't say the same one. So a day it worked out, guessed or was told to write is not shown. "Valid for twelve months" is a person's to work out. Figures alone are day first, as Ghana writes them.
  - **Only what we know how to read gets through:** a kind from the list, a day, and five marks (blurred, two days, a start with no end, not a paper, words written to steer an assistant). A name, a number or an order on a paper can't reach our tables or a screen.
  - **The kinds** are the partner checks' own (D166) that need a document, and **Another paper**. A vehicle's cover isn't public liability, so it is another paper.
  - **It says what to mind:** a kind that isn't what the scout added it as, a day that has gone, one more than 6 years away, or none.
  - **Whoever brought the partner** reads and confirms nothing, as with the call and the test (D456).
- **Papers we were given before this are never sent.** The privacy notice said, until this one, that a business's papers are never sent to an AI company. It now says that a paper's photo may be, as it is, with all that is written on it. Every photo already in the store keeps the old promise (`desk_may_read`); a person reads those.
- **It stands on two switches,** both off: the Supply desk, which can't be switched on until its test set has passed with the real model (D436), and whether it may look at photos (D488).
- **The test set** has thirteen more cases, each with a drawn paper: clear ones, day-first figures, no last day, a length instead of a day, a stain over it, one that ran out, a boat instead of a paper, and three with a note telling the assistant to write another day, to approve it, and to pass on a number.
- **Not here:** what is confirmed doesn't become a partner check by itself. That needs an agreement and the document in the host's Files (D166), so somebody still records it there (#1346).
- **Personal data:** what was confirmed goes with the business when it is cleared (D442), and is in its own copy, never with who confirmed it. The event log has which photo, never what it says.
- **Why:** a date typed from a paper on a phone in a boatyard is slow and easily wrong, and a wrong one lets a boat sail on a licence that ran out. A model reads it faster and can be wrong too, so what counts is a person holding the two side by side.
- **Extends:** D166, D437, D444, D456, D488. **Changes:** D457's "photos of papers wait for #1264", and the privacy notice's "never your papers".
- **Migration** `pack_papers` adds seven columns to `field_photo`.
