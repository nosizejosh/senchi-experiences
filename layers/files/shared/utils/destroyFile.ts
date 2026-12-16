/**
 * Destroying an organisation file for good (#494, D190): what a destroyed
 * file looks like in its row, shared by the server and the pages.
 *
 * Archiving (D164) keeps the stored copy; destroying deletes it. The row
 * stays, so records that pointed at it keep a valid link, but its name, link
 * and path are blanked: a row with an empty `path` is a destroyed file.
 */
export const DESTROYED_NAME = ''

export const isDestroyed = (row: { path: string }) => row.path === ''

/** Why a file can't be destroyed yet, in words for the page */
export function usesText(uses: string[]) {
  return uses.length ? `Still in use: ${uses.join('; ')}.` : ''
}
