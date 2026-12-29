/**
 * The models the concierge's blind test may run (D237, D252), each with its
 * rates in US$ a million tokens (D237's table, 19 Dec 2026): input, cached
 * input, output. What is typed into the workflow or --models is only ever
 * looked up here (#1171): a new model is added to this list first.
 */
export const MODEL_RATES = {
  'anthropic:claude-haiku-5-5': [0.10, 0.01, 0.50],
  'anthropic:claude-sonnet-5-5': [2, 0.2, 10],
  'openai:gpt-6-luna': [0.10, 0.01, 0.50],
  'gemini:gemini-3.5-flash-lite': [0.30, 0.30, 2.50]
}

/** What runs when none is named */
export const DEFAULT_MODELS = ['anthropic:claude-haiku-5-5', 'openai:gpt-6-luna', 'gemini:gemini-3.5-flash-lite']

/** "provider:model, …" as typed, as a list of models on the list, each once; anything else is refused */
export function parseModels (typed) {
  const named = [...new Set(String(typed ?? '').split(',').map(m => m.trim()).filter(Boolean))]
  if (!named.length) return DEFAULT_MODELS
  const unknown = named.filter(m => !Object.hasOwn(MODEL_RATES, m))
  if (unknown.length) throw new Error(`Not on the list of models: ${unknown.map(m => JSON.stringify(m)).join(', ')}. Allowed: ${Object.keys(MODEL_RATES).join(', ')} (scripts/lib/concierge-models.mjs)`)
  return named
}

/** Node's arguments for one run of the test: a list for execFile, never a line a shell reads */
export function modelTestArgs (typed, rest = []) {
  // Appended after `rest`, so one there would be overridden without a word
  if (rest.includes('--models')) throw new Error('Name the models in MODELS, not with --models')
  return ['--experimental-strip-types', 'scripts/concierge-model-test.mjs', ...rest, '--models', parseModels(typed).join(',')]
}
