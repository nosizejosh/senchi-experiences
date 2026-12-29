/** A way of booking that isn't the product's own (an occasion's), with its partner's instant booking paused or not (#1089, D450). A quote stays a quote */
export const modeNow = <T extends string | null | undefined>(mode: T, paused: boolean | null | undefined): T => (paused && mode === 'instant' ? 'on_request' : mode) as T
