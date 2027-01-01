/**
 * A place being typed at the end of what a guest is telling me (#1270, D470):
 * after the last "near", "in", "to" or "from", three letters or more. By itself, so
 * every page with a Tell me box has one line of it, and the list of towns
 * loads only once this matches.
 */
export const PLACE_BEING_TYPED = /(?:.*[\s,]|^)(?:near|in|at|around|by|to|from)\s+(?:the\s+)?(\p{L}[\p{L}'’-]{2,}(?:\s[\p{L}'’-]*){0,2})$/iu
