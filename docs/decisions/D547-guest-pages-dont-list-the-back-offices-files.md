## 2027-01-02 — D547: Guest pages don't list the back office's files

- **Decision (#1081):** the first script of every page names every page of the app, and beside each the files to fetch with it. For `/admin` pages those lists are left out, so a guest no longer downloads them: about 3 KB, compressed, on every guest page. Stylesheets stay listed.
- **What it costs staff:** moving to a back-office page fetches the page's file, then its pieces, where both used to go together. On a line with 150 ms each way and nothing kept yet, that is 20 to 170 ms more (five pages, median of five: 477 to 636 ms for Bookings, 1,095 to 1,267 for System → Planner). Only the first time after a release, and not for a link the mouse has rested on, which is fetched ahead. Opening a page by its address is as it was.
- **Not touched:** guest pages, the host app and scout mode keep their lists, and so does everything the back office loads from inside its own files.
- **Why:** the limit is a guest's, on a phone (D53). Staff are on laptops, where the files are kept after the first look.
- **Builds on:** D52, D53, D58.
