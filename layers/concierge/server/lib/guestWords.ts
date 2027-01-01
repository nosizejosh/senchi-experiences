import { scrubContact, type ScrubResult } from '../../shared/utils/concierge'
import { scrubNames } from './guestNames'

/**
 * What a guest types to the concierge, as its model and the conversation we
 * keep may have it (D239): without contact details and codes, and without the
 * names we can tell (#1201, D523). Only for a guest's own words: a page, a
 * partner's listing or a colleague's note keeps its names, and goes through
 * `scrubContact()`.
 */
export function scrubGuest(input: string): ScrubResult {
  const contact = scrubContact(input)
  const names = scrubNames(contact.text)
  return { text: names.text, removed: names.removed ? [...contact.removed, 'name'] : contact.removed }
}
