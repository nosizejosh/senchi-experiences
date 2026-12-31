/**
 * A guest's yes to a photo of theirs being used publicly (#1101, D512): when
 * they are asked, and which words they said yes to. Kept apart from
 * contentQueue.ts so the album's page carries none of the queue's rules.
 */
import { isQuiet } from '../../../themes/shared/utils/occasions'

/** Whether a guest is asked about a photo at all: their own, in the group's album, not marked Not in our story, nor stopped by someone else, never from a quiet occasion, and only while the queue is on */
export const mayAskPhotoUse = (p: { kind: string, shelf: string, hidden: boolean, stopped: boolean, mine: boolean, themeSlug: string, on: boolean }) => p.on && p.mine && p.kind === 'photo' && p.shelf === 'group' && !p.hidden && !p.stopped && !isQuiet(p.themeSlug)

/**
 * The version of MemoriesAllow.vue's words, kept with each yes, as the
 * notices' are (D133): tests/unit/memories/content-queue.test.ts fails when
 * the words change under it, and prints the new one.
 */
export const PHOTO_USE_VERSION = 'photo-use-2026-12-31-8d50632e'
