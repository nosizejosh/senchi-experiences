/**
 * Field tools (#1085): scouts find businesses that could sell with us, area
 * by area, and see nothing but their own work (#1102, D441, D442).
 * docs/code/74-scouts.md
 */
export default defineNuxtConfig({
  hooks: {
    // A scout who signs in goes to their own screens (app/middleware/scout.ts): on the back office's own pages, so no guest page carries it
    'pages:extend'(pages) {
      const tops = pages.filter(p => p.path === '/admin' || /^\/admin\/:tenant_slug(\(\))?$/.test(p.path))
      if (tops.length !== 2) throw new Error(`layers/field: the back office's two top pages weren't found (${tops.map(p => p.path)})`)
      for (const p of tops) p.meta = { ...p.meta, middleware: ['scout'] }
    }
  }
})
