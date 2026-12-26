/**
 * A product name as it reads mid-sentence in the guide's replies:
 * "Island cruise on the Volta" → "island cruise on the Volta". A first word
 * with a digit or more capitals keeps its case, so unit codes such as "F3,
 * a flat for two" stay as they are (#232).
 */
export const midSentence = (s: string): string =>
  /^[A-Z][a-z'’-]*(?=[\s,]|$)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s

/** An occasion's name after "your", "my" or "the": "A stay at Senchi" → "stay at Senchi" (#880) */
export const occasionNoun = (name: string): string => midSentence(name).replace(/^an? /, '')
/** The same with its article: "a stay at Senchi", "an anniversary or birthday" */
export const anOccasion = (name: string): string => `${/^[aeiou]/i.test(occasionNoun(name)) ? 'an' : 'a'} ${occasionNoun(name)}`
