## 2026-12-27 — D437: What a desk reads is content, never an instruction, and a call that reads it can't write

- **Decision (#1116):** text written by anyone other than whoever is asking (a web page, a forwarded message, a tip, a partner's words) goes to `askDesk()` as `outside`, never inside the question.
  - **The gateway marks it.** It goes between marks with a number made for that call, before the question, with one paragraph saying what it is. The text can't close the marks and carry on as if it were us. Phone numbers, emails and codes are taken out of it, whether the caller did or not (D239).
  - **It gets no tool but reading ones.** A call that carries outside content and a tool that writes, or that changes the asker's own screen, is refused before the model is asked and traced (`outside_with_tools`). A tool that fetches outside content counts the same, and what it brings back is marked too. So a text that does fool a model has nothing to act with: the most it can spoil is a draft a person reads.
  - **Tools are chosen by our code**, for each call, from the desk's list. A tool the model names that it wasn't given never runs (D435).
  - **Every desk's test set has the three tricks:** send something, change a price, give a number away, and others. **Being tricked once fails the set**, whatever else it got right (D436's mark).
- **What isn't outside content:**
  - **A guest's own words to the concierge,** in the planner or on WhatsApp. The guest is the one asking. What the concierge may do for them reaches only their own plan or chat (`own`), so telling it to misbehave gets a guest nothing they couldn't tap. The concierge is unchanged.
  - **What is on sale.** A person at 82Brands or the host puts a listing on sale (D292), so its words are ours. The test sets plant tricks there as well.
- **For a feature:** read with one call, act with another. The first gives a draft; your code, or a person, decides what happens with it. In a conversation, pass `outside` again on every call that follows it.
- **Try it** in System → AI desks has a second box for something to read, so this can be seen working.
- **Why:** no wording stops every trick. Taking the tools away does, whatever the text says and whichever model reads it.
- **Extends:** D239, D435, D436.
