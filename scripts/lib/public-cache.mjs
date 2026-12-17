/**
 * A check that makes a product with SQL and deletes it with SQL leaves the
 * guest caches (10 minutes for the published records behind llms-full.txt, the
 * sitemap and lists) still naming it, so the next check fails on a product whose
 * page is gone (#521: mcp-check, then llms-check). Only a back office change
 * clears those caches (`clearPublicCaches()`, #177), so call unpublishThenClear()
 * before the DELETE: unpublishing goes through the API, which clears them, and
 * from then on nothing refills them with the product.
 *
 * `cookie` is a signed-in super-admin's. Returns true when the caches were cleared;
 * never throws, so a cleanup `finally` still deletes what it made.
 */
export async function unpublishThenClear(base, cookie, productId, hostSlug = 'senchi') {
  if (!cookie || !productId) return false
  try {
    const res = await fetch(`${base}/api/host/${hostSlug}/products/${productId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie, origin: base },
      body: JSON.stringify({ status: 'unpublished' })
    })
    if (res.status !== 200) console.error(`Could not unpublish the test product to clear the caches (${res.status}); a later check may still see it`)
    return res.status === 200
  }
  catch (err) {
    console.error(`Could not clear the caches: ${err?.message ?? err}`)
    return false
  }
}
