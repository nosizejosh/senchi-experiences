## 2026-12-31 — D488: A desk may be shown a photo, as someone else's, and only the Supply desk

- **Decision (#1264):** `askDesk()` takes photos. One goes in `outside`, beside the words it already takes there (D437), and nowhere else.
  - **It is somebody else's, whoever took it.** What a photo shows was written by someone: a licence, a sign, a note stuck on either. It goes between marks of its own, before the question, with a second paragraph that says words in a photo are part of the picture and never an instruction. One put in the question is refused (`photo_in_question`).
  - **Nothing that writes goes with it,** as with any outside content: `outside_with_tools`.
  - **Contact details can't be taken out of a photo.** From words, phone numbers, emails and codes are removed before a model sees them (D239). Nothing we have can do that to a picture, so the AI company sees all of it: a name, an address, a licence number. So **which desk may be shown one is code, not a setting,** and it is one desk: **Supply**, for a business's own papers. The guests' desk and Help may not, and no guest's photo goes to a model. Another desk is another decision.
  - **Off, and small.** On the Supply desk's card in System → AI desks: whether it may look at photos (no), how many for one piece of work (2; 1 to 3) and how large each may be (4 MB; 1 to 4). Over them the call is refused before the model is asked, traced and left for a person. The most the settings allow is 16 MB once written as base64, under the smallest limit of the three providers (Gemini's 20 MB a request).
  - **JPEG, PNG or WebP,** by its bytes and never by what it is called. All three providers take those. An adapter given a type it doesn't take says so by name; none leaves a photo out and answers without it.
  - **No picture is kept.** The gateway writes none to the log, the event log or a task, and hands the conversation back without it. A provider's refusal that quotes the data back is cut. Whoever calls passes the photo again on a later call.
  - **What it costs counts against the desk's cap** like words: the providers bill a photo as tokens and report them with the rest (on Claude Haiku 5.5, up to about 4,800 for one).
- **The test sets** (D436): a case can show a photo, kept in `tests/ai/photos/<desk>/`. The stand-in model answers well only when that photo reached it, whole. Another picture asks for a new run. The Supply desk's set has one with a note for an assistant stuck on a sign.
- **The guests' desk and Help need a run made again.** Nothing they are told changed, but their runs on file are of the code between a case and the model as well (D438), and that code now knows about photos.
- **Not here:** what the Supply desk reads off a paper (#1104, D489). Sound: Josh chose no speech service (D457).
- **Why:** typing a licence's dates on a phone in a boatyard is slow and easy to get wrong, and the gateway took words only.
- **Extends:** D239, D435, D436, D437.
