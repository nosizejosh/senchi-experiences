/**
 * The weekday an occasion's plan starts on when the guest hasn't chosen a day
 * (#167, D187, #679, D296): 0 Sunday to 6 Saturday, the theme's own
 * `start_day`, set in System → Themes. A business trip is "midweek nights"
 * (Tuesday as seeded), the romantic and funeral weekends are two nights
 * (Friday to Sunday); a new occasion starts on a Saturday until someone says
 * otherwise. Always three or more days ahead, so partners have notice.
 */
export const DEFAULT_START_DAY = 6

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** The theme's first day, or Saturday when it says none that is a weekday (a page kept on the phone from before it had one) */
export const startDayOf = (v: unknown): number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6 ? v : DEFAULT_START_DAY
