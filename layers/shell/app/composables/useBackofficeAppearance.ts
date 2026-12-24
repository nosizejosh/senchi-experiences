/**
 * Light or dark in the back office (#143, D303). Light until someone chooses
 * dark; kept in a cookie on that browser so the server draws the page in the
 * chosen colours and nothing flashes. Only the admin layout reads it.
 */
export type BackofficeAppearance = 'light' | 'dark'

export const APPEARANCE_COOKIE = 'bo-appearance'

export function useBackofficeAppearance() {
  const cookie = useCookie<BackofficeAppearance>(APPEARANCE_COOKIE, { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', path: '/' })
  // Shared state, so the menu's choice reaches the layout at once
  const appearance = useState<BackofficeAppearance>(APPEARANCE_COOKIE, () => cookie.value === 'dark' ? 'dark' : 'light')
  function setAppearance(next: BackofficeAppearance) {
    appearance.value = next
    cookie.value = next
  }
  return { appearance, setAppearance }
}
