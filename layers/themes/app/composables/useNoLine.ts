/**
 * Leaves out the line beside the name (D420) while a page can't say whose trip it
 * is: a funeral family must never read "Have fun" on a page still loading, or on
 * one that failed. Pages with no trip behind them don't need it.
 */
export const useNoLine = (when: () => boolean = () => true) => useHead(() => ({ htmlAttrs: when() ? { 'data-no-line': '' } : {} }))
