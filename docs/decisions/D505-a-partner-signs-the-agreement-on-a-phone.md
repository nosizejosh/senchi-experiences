## 2026-12-31 — D505: A partner signs the standard agreement on a phone, with a code sent to its own number

- **Decision (#1105):**
  - **The words are ours, by version.** The standard agreement is text in the code (`agreementText.ts`). A version is never edited once it is there: new words are a new version, and a test holds each one's fingerprint. Version 1 is the [one-page agreement](https://claude.ai/artifact/CGDUncmdyDRuikU9nDT3Zg) (D8), with 82Brands as the party (D24), in plainer words.
  - **The schedule comes from the pack** (D444): what we sell, each price as what we pay, what is included, days and places, notice, where guests meet them, and papers when they are needed. Nobody types any of it for the agreement.
  - **The partner** reads it on its own phone or the scout's, ticks each line, types its name, and confirms with a six-figure code.
  - **The code goes by text to the partner's own number and nowhere else:** the one the scout wrote down, fixed when the link was made. It is refused when it is any scout's, that of anyone on duty, or one of 82Brands' own. So a scout's number must be on file before any partner of theirs can sign. It has to be a Ghana mobile.
  - **What was read is kept whole,** with its version and a SHA-256 fingerprint of the words and the schedule. A trigger in the database refuses any change of them, or of a signature once it is given.
  - **A link** lasts 72 hours and sends at most five codes. A code lasts 10 minutes and five tries. All but the tries are settings. If the name, the number or the pack changes, the link ends and nothing signs.
- **Off by default, and two settings on the live site:** the switch, and "The lawyer has said yes", as for People around (D409). Staging follows the switch alone.
- **What the law says, as far as we looked:** the Electronic Transactions Act, 2008 (Act 772) recognises a signature that is linked to one person, made by something under that person's sole control, and that shows if the document was changed after. The code to their own phone, the ticks and the fingerprint are there for those three. **Whether they are enough is the lawyer's to say.** A 2025 bill would change the Act.
- **For Josh and the lawyer:** the words of version 1; that nothing here proves who holds the phone the code went to; whether a partner who can't read English may sign this way; how long a signed contract is kept.
- **Not covered:** a partner paid by commission (the words say net rate) and a number outside Ghana still sign on paper.
- **Extends:** D8, D24, D444, D456.
