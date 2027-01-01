## 2027-01-01 — D523: The AI helper isn't given the names a guest types; a product's rating moves only after several guests; a paused partner's things come off the flats' menu

- **Decision (Josh, 1 January 2027, the batch's prompt for #1201, #1202 and #1232; the details are this pull request's, for him to check):**
  - **Names (#1201, amends D239).** D239 lists names among what the chat model never gets, and its filter left them in: "I'm Ama Mensah" went. Now a guest's words to the concierge, in the planner and on WhatsApp, lose the names we can tell are names, as they lose phone numbers, emails and codes, before the model or the conversation we keep has them.
    - **How:** a list of names (Ghanaian first, then others), and the places in a sentence where a name stands ("my name is …", "my wife …", "Mr …"). Places, days, food and what we sell are kept, or the answer would be to another question.
    - **It can miss one,** and no filter in code won't: an uncommon name with nothing around it that says it is one. So the privacy notice says "the names we can tell are names", and still asks guests not to type any. Asking a model to find names would send them to a model.
    - **The model is told what "[name removed]" stands for:** to go on without it, and never to write it or ask for the name. A new version of both of the guests' prompts.
    - **Only a guest's own words.** A partner's page, a listing and a colleague's note to a staff desk go through the filter they had.
    - **The host's Inbox keeps the name,** for the person who answers.
  - **Ratings (#1202, amends D334 and D464).** With a handful of ratings, the average and the number give the exact stars, so a look before a trip and one after gave away its guest to a partner who knows who came. Now the figures guests see move only once **3** more bookings have rated it since they last moved, all together, and everywhere at once: the page, its structured data, the lists, the partner's page and the public API.
    - **A setting** (System → Bookings → Ratings from guests), 3 to 10. Three is the floor for the reason it is in D334: fewer could point to one guest.
    - **Stars changed since move with the new ones, and don't count towards the 3.** Counted, one guest could change theirs back and forth until only the next guest's was missing, and read it off.
    - **The first time** they show is when enough have rated it (5 by default), all of them together.
    - **Each rating keeps the stars it counts for there** (`trip_rating.shown_stars`), because a changed rating would otherwise be missed: taking it out, or in, at once says what it was. So this needed a column.
    - **The cost, as #1202 says:** a rating takes longer to show, and a guest who rates won't see it move. The booking page tells them so.
    - **The host still sees every rating at once,** beside the booking, as since D334. It is the partner and everyone else this is for.
    - **82Brands leaving one out** still takes effect at once: that is for a rating that isn't a real guest's.
    - **Not solved:** someone who knows what two of the three gave can work out the third, as they could with any number, and three who all gave the same are plain to see. So the page says one guest's is hard to pick out, never that it can't be.
