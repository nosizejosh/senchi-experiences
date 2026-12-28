/**
 * Scout mode's page is kept on the phone (#1103, D443), so it is sent with
 * nothing about anyone, whoever is signed in: the session layers/auth read
 * for the page is left out of it. Its data comes from /api/scout, which
 * checks who is asking itself.
 */
export default defineNuxtPlugin(() => {
  if (!useRequestURL().pathname.startsWith('/scout/')) return
  for (const key of ['auth:session', 'auth:user', 'auth:sessionError']) useState(key).value = null
})
