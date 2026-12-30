import type { Ref } from 'vue'

/** What the pack's page gives its three cards (#1106): sends one thing, says what came of it, and shows where the pack is now */
export type VerifySend = (key: string, path: string, options: { method: 'POST' | 'PUT', body: Record<string, unknown> }, done: string | ((answer: Record<string, unknown>) => string)) => Promise<boolean>
export const useVerifySend = () => ({ send: inject<VerifySend>('verify-send')!, busy: inject<Ref<string>>('verify-busy')! })
