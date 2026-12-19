## 2026-12-19 — D236: Voice in Twi, Fante, Ga and Ewe goes through Khaya AI; English stays on the phone's own speech
- **Status: proposed (#130).** Josh chooses an option on the pull request; the file is rewritten to the chosen one before it merges. Not merged means not decided.
- **Decision (proposed, option A):**
  - **Provider.** Khaya AI (from the GhanaNLP research team) for speech to text, translation and text to speech in Asante Twi, Akuapem Twi, Fante, Ga and Ewe. It is the only provider found that sells all four languages for speech to businesses.
  - **English and French stay as today.** The talk bar keeps the browser's own speech (`useSpeech`, free). Khaya is called only after a guest picks a Ghanaian language under the mic, so English guests cost nothing.
  - **The flow.** Mic is tapped (D37) → the clip goes to our server → Khaya transcribes it in the chosen language and translates it to English → the guest sees what was heard as chips in their language with the English under them, and corrects them (HeardChips) → only then does the planner or the concierge (D237) act. Nothing is booked from words the guest hasn't seen.
  - **Replies.** Shown in English and in the guest's language. Spoken aloud only when the guest taps **Hear it**, so a voice conversation uses about 20 Khaya calls, not 24.
  - **Audio is never kept.** The clip is held in memory for the one call and never written to the database, Files or logs; the transcript is treated like typed words.
  - **Plan.** A test month on Basic (US$14.95, about GH₵191) before Phase 1; Standard (US$89.95, about GH₵1,151) once voice conversations pass about 100 a month. Paid by card from 82Brands profit (D239).
  - **Two gates before any build:**
    1. Khaya confirms in writing: use inside a paid service is allowed; whether audio or text is kept, for how long, or used to train; where it is processed; and how many credits each kind of call uses (the pricing page now sells credits, not calls).
    2. An accuracy test in the Test Lab: one paid tester per language says 25 planner phrases (dates, group sizes, "move lunch to 3pm", Twi–English mixed). A language goes live only if the meaning survives in at least 20 of 25 after the chips (proposed bar). A language that fails stays text-only, with translation.
- **Options (checked 19 Dec 2026):**

  | | Covers | Price | Data | Fit |
  |---|---|---|---|---|
  | **A. Khaya AI** (hosted) | Speech to text, translation and speech: Twi, Fante, Ga, Ewe (and Dagbani, Dangme, Nzema) | Free 50,000 credits; Basic US$14.95; Standard US$89.95; Enterprise from US$749 a month | Terms on audio use not published: gate 1 | All four languages, one supplier, Ghanaian |
  | B. Abena AI (Mobobi) | Speech to text: Twi, Twi–English mixed, Ghanaian Pidgin, English. Voices: Twi, Fante, Ewe, Pidgin. No Ga at all; no Fante or Ewe speech to text | Prepaid credits; prices not on its API page | Not stated | Best for mixed Twi–English and Pidgin. A second source for Twi if Khaya fails gate 2 |
  | C. Run an open model ourselves: Khaya's DONDO (Apache-2.0, includes Twi, Fante, Ga, Ewe) or Meta's Omnilingual ASR (Apache-2.0) | Speech to text only; no translation or voices | No per-call fee; a CPU service on Railway at about US$20 a vCPU and US$10 a GB a month, so roughly US$80 (GH₵1,024) for 2 vCPU and 4 GB | Audio never leaves our servers | Trained mostly on read religious text, so needs our own test. Revisit above about 500 voice conversations a month, or if Khaya's terms fail gate 1 |
  | Not available | Google Cloud, Microsoft Azure, Amazon and OpenAI list none of the four languages for speech | | | |

- **Why:** #130 asks for the talk orb in Twi, Ga, Ewe and Fante. One supplier for all four keeps one integration, one bill and one set of terms. Keeping English on the phone's free speech means only the guests who choose a Ghanaian language cost anything. The written terms and the accuracy test come first because voice is personal data (D239) and accuracy on mixed Twi–English was already known to be rough (D37).
- **Replaces:** #130's "check Khaya's pricing and terms first" note. CLAUDE.md's "English only until #130" stands until this is built.
