## 2026-12-24 — D296: A staff profile photo is drawn again by the server, kept in the private store and seen only by the person's teams

- **Decision (#501):** Settings → Profile has **Photo**: add, change or remove your own, saved as soon as it's chosen.
  - **What is taken:** one JPEG, PNG or WebP, told by its first bytes (never its name or the browser's type; SVG isn't taken), up to 10 MB and 50 megapixels, 10 tries a minute. Fixed as technical limits (docs/code/55 section 4), not business rules: the photo is never kept as sent.
  - **What is kept:** the server decodes it, turns it upright, crops it to a 256-pixel square and writes a new WebP. Nothing hidden in the file survives, the place it was taken included, and no byte a person sent is ever served from our address.
  - **Where:** the private store of D165 (`people/<user id>/<photo id>.webp`; Supabase Storage on Railway, refused with 503 where only the local disk is set). No new column: `user.image` holds the photo's address on this site and the key follows from it.
  - **Who sees it:** the person, anyone in an organisation they are in, and sys-admins, through `GET /api/people/:userId/photo/:photoId`. Anyone else, a replaced photo and no such person get the same 404. Guests never see staff photos.
  - **The old one goes:** replacing or removing a photo, and deleting the person in System → Users (D213), delete the stored copy, only ever the person's own, trying three times; one that still fails is logged by its key to clear by hand. Browsers ask again each time, so signing out or removing a photo ends it at once.
  - **`/update-user` still refuses `image`, and sign-up now does too** (D175): an address set there would load anything in teammates' browsers. A photo from a linked Google account stays a link until the person adds their own or removes it.
  - **sharp** (libvips) is a new dependency: the standard image library for Node, with prebuilt binaries for Railway's Linux and Windows. The build carries about 37 MB of it.
- **Not in this:** changing the sign-in email from Settings: #711.
- **Why:** D175 took the photo picker off because it saved an address that worked in one browser tab only.
- **Replaces:** D175's "no photo" and its note that a photo waits for #501.
