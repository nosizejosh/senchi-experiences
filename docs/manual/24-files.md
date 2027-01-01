---
title: Files
order: 24
audience: [host, partner, applicant]
---

# 23 Files

**Files** in the menu is your organisation's own store for documents and photos: a partner's signed agreement, their tour or boat licence, their insurance certificate, a photo of the life jackets. Only your organisation's owners and admins see it (and 82Brands' sys-admins); members don't, and guests never do. Each organisation has its own store: nobody in another organisation can see or open your files.

## Adding a file

Press **Add a file** and choose one PDF or photo (JPEG, PNG or WebP) of up to 10 MB. A scan or a phone photo of a licence is fine. The app looks at what the file really is, not its name: a file that isn't a PDF or a photo is refused with "Only PDFs and photos can be kept here", even if its name ends in .pdf.

The list shows each file's name, size, when it was added and by whom, newest first.

## Opening a file

Tap the name (or the open button) and it opens in a new tab. Files are never public: there is no link that works for someone who isn't signed in as one of your owners or admins.

## Removing a file

The archive button asks **Remove this file from the list?** and, when you confirm, takes it off the list. It is archived, not destroyed: the copy is kept (82Brands' sys-admins can still open it), so anything that used it as evidence still has it. The copy of a partner's paper agreement can't be archived while it is on the agreement: take it off the partner's page first. Destroying a file for good is not possible from here yet.

## Where files are kept <!-- for: sys-admin -->

In a private Supabase Storage bucket (London), reached by the server through its S3 address with keys only Railway holds (D165). Nothing is served from the bucket directly; every file comes through the app after the access check. On Railway the app refuses to store files on its own disk (a deploy would wipe them): until `NUXT_APP_STORAGE` and the `NUXT_S3_…` variables are set, adding a file says "File storage isn't set up on this server yet". Setting it up: `docs/code/10-file-management.md`.
