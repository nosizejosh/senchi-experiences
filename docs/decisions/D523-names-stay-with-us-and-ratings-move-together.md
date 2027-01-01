## 2027-01-01 — D523: The AI helper isn't given the names a guest types; a product's rating moves only after several guests; a paused partner's things come off the flats' menu

- **Decision (Josh, 1 January 2027, the batch's prompt for #1201, #1202 and #1232; the details are this pull request's, for him to check):**
  - **Names (#1201, amends D239).** D239 lists names among what the chat model never gets, and its filter left them in: "I'm Ama Mensah" went. Now a guest's words to the concierge, in the planner and on WhatsApp, lose the names we can tell are names, as they lose phone numbers, emails and codes, before the model or the conversation we keep has them.
    - **How:** a list of names (Ghanaian first, then others), and the places in a sentence where a name stands ("my name is …", "my wife …", "Mr …"). Places, days, food and what we sell are kept, or the answer would be to another question.
    - **It can miss one,** and no filter in code won't: an uncommon name with nothing around it that says it is one. So the privacy notice says "the names we can tell are names", and still asks guests not to type any. Asking a model to find names would send them to a model.
    - **The model is told what "[name removed]" stands for:** to go on without it, and never to write it or ask for the name. A new version of both of the guests' prompts.
    - **Only a guest's own words.** A partner's page, a listing and a colleague's note to a staff desk go through the filter they had.
    - **The host's Inbox keeps the name,** for the person who answers.
