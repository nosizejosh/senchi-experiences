/** When a review or a paper is due (#1125, D448): the page, the tasks and R38's colour all ask here, so they turn on the same day */
/** Reviewed this many days ago, against R38's limit: on the last day it is still in time */
export const reviewDue = (daysSince: number, reviewDays: number) => daysSince > reviewDays
/**
 * How long before its day a paper is due: R38's days, and never more than
 * about a third of the time between two of them. A monthly filing flagged 30
 * days before would be due again the day it was filed.
 */
export const paperNotice = (lapseDays: number, everyMonths: number | null) => everyMonths ? Math.min(lapseDays, everyMonths * 10) : lapseDays
/** This many days left, against its notice: on the first of them it is due */
export const paperDue = (daysLeft: number, notice: number) => daysLeft <= notice
