## 2026-12-30 — D468: Near me may ask for the real road, and the notice has a version for each map company

- **Decision (#1270; Josh, 30 December: "yes to both"):**
  - **Near me and the map use the real road too,** once a map company is chosen (D467). What goes is the area, to about a kilometre, through our own server; the company hears it from us and never who asked. With our own list nothing is sent, as before; a page opened before a switch back still sends the area to our server until it is loaded again, and no company is asked.
  - **Only once told.** The sheet says who hears the area before the tap, under **Near me** and above **Use this place**. The place is kept with the company it named (`told`), and the road is asked for only while that is the company in use (`roadStart()`). So a place kept from before, or from under another company, stays on the phone and keeps our own estimate until the guest taps again.
  - **Not with the words they type.** A place typed after Near me still goes without where the phone is (`chosenStart()`): Josh was asked about roads.
  - **The privacy notice's version names the map company** (`privacy-…-google`), so a sign-up is kept with the notice its page showed. With our own list the version is the plain one. How long that sign-up is kept is still read from its periods.
  - **With OpenStreetMap the road is kept with the area it starts from,** with no end date and nothing of who asked (D467's cache). The notice says so. Google's and Mapbox's roads are kept nowhere.
- **The AI helper's provider still doesn't change the version** (D239). The question put to Josh named the map company only.
- **Why:** Near me is the first button on the sheet, and it had the worse times.
- **Replaces:** D382's "where a guest is stays on the phone", for the road from Near me and the map while a map company is on, and D467's two lines about them and the notice's version.
