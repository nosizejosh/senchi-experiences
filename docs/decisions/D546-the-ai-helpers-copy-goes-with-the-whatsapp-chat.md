## 2027-01-01 — D546: The AI helper's copy of a WhatsApp chat is never kept longer than the chat

- **Decision (#1398), the default offered to Josh in the pull request, built and not yet his answer:** when the AI helper answers on WhatsApp, its own record of the words is deleted with the chat. System → Guests and data still sets how long the helper's conversations are kept (7 to 60 days); for one from WhatsApp the longest is the chat's 30 days.
  - The chats' nightly job does it: the record of each chat it is about to delete, any with no chat left, and any WhatsApp conversation quiet for 30 days while its chat goes on. A shorter setting still ends one sooner. The planner's conversations follow the setting alone.
- **Why:** the WhatsApp part of the privacy notice says 30 days, and a guest sees one chat, not two copies of it. With the setting above 30, the second copy would have outlived that promise. Nothing needs the longer time: a wrong answer can be marked within 30 days.
- **The other choice:** let the copy keep its own period and have the notice say so. That is one sentence in `/privacy` and taking out `deleteOldWhatsAppConversations()`'s call.
- **The 30 days are `CHAT_KEEP_DAYS`, not a rule in the rulebook.** #1398's brief asked for it to be read from the rulebook by its id (D430), but neither period is a numbered rule: the chat's is a fixed promise in code (D302, `docs/code/55-business-rules.md`) and the helper's is a setting in System → Guests and data (D282). D430 leaves a limit that already lives somewhere where it is, so this reads the one constant.
- **The notice** says it in a new sentence, so it is a new version: the record is kept for the setting's days or 30, whichever is fewer, and never longer than the chat.
- **Forward only (D282) isn't broken:** no notice ever promised a WhatsApp chat longer than 30 days.
- **Replaces:** in D282, that the setting alone says how long a WhatsApp conversation with the helper is kept.
- **Migration:** none.
