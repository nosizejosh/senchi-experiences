## 2026-12-19 — D236: Voice and chat in Ghanaian languages are shelved; the site stays in English, and the research is kept for when it returns
- **Decision (Josh, 19 Dec 2026: "shelve local language for now"):** #130 is not built in Phase 1. The talk bar keeps the browser's own speech in English (`useSpeech`), and the concierge (D237) works in English. Nothing is sent to a speech or translation provider. #130 stays open, labelled `later`.
- **What was found, so the next look starts here (checked 19 Dec 2026):**

  | | Covers | Price | Note |
  |---|---|---|---|
  | Khaya AI (GhanaNLP team), hosted | Speech to text, translation and voices for Twi, Fante, Ga, Ewe (and Dagbani, Dangme, Nzema) | Free 50,000 credits; Basic US$14.95; Standard US$89.95; Enterprise from US$749 a month | The only provider found selling all four. Its page gives quotas in credits, not calls, and doesn't say what a call uses or what happens to audio: ask in writing first |
  | Abena AI (Mobobi) | Speech to text: Twi, Twi–English mixed, Ghanaian Pidgin, English. Voices: Twi, Fante, Ewe, Pidgin. No Ga | Prepaid credits; prices not on its API page | Best for mixed Twi–English and Pidgin |
  | Khaya's DONDO or Meta's Omnilingual ASR, run by us | Speech to text only | No per-call fee; a CPU service on Railway, roughly US$80 a month for 2 vCPU and 4 GB | Open (Apache-2.0) and audio stays with us; trained mostly on read religious text, so needs our own test |
  | Google, Microsoft, Amazon, OpenAI | None of the four languages for speech | | |

  The approach proposed then: Khaya for the four languages and the phone's free speech for English; replies spoken only on tap; no audio kept; Khaya's written terms and a 25-phrase test per language with paid testers before any build. At about 20 Khaya calls a voice conversation it was estimated at GH₵191 a month on Basic up to about 50 voice conversations, and GH₵1,151 on Standard up to about 1,000.
- **Why:** Josh chose to keep Phase 1 to the English concierge (D237, D238) first. Shelving it also keeps guests' voice clips from leaving our servers and removes the largest monthly cost from D239.
- **Replaces:** #130's Phase 1 place in D37 and the PRD's Differentiators table: it moves to later. CLAUDE.md's "English only until #130" stands.
