import { requireLabAdmin } from '../../../utils/requireLabAdmin'
import { ensureTestPlansLoaded, loadPlanFiles, planChanges } from '../../../utils/testPlanFiles'
import { renderPlanMd } from '../../../utils/planMarkdown'

/**
 * GET /api/admin/lab/plan-files — sys-admins only (#484, D156): the whole
 * master test plan from the deployed files, every area with its sections and
 * tests (steps and expected rendered), and what changed: the sections named
 * under Retest on the test site now and in the latest release (D93).
 */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  const loaded = await ensureTestPlansLoaded()
  const { files, hash } = await loadPlanFiles()
  const changes = await planChanges(files)
  return {
    hash,
    loaded: !!loaded,
    changes,
    areas: files.map(f => ({
      area: f.area,
      file: `docs/test-plans/${f.file}`,
      name: f.plan.name,
      errors: f.errors,
      introHtml: renderPlanMd(f.plan.intro),
      tests: f.plan.tests.filter(t => !t.retired).length,
      minutes: f.plan.tests.reduce((n, t) => n + t.minutes, 0),
      sections: f.plan.sections.map(s => ({
        letter: s.letter,
        name: s.name,
        introHtml: renderPlanMd(s.intro),
        tests: s.tests.map(t => ({
          number: t.number, title: t.title, minutes: t.minutes, access: t.access, retired: t.retired,
          stepsHtml: renderPlanMd(t.steps), expectedHtml: renderPlanMd(t.expected),
          // For search: the words without Markdown
          text: `${t.steps}\n${t.expected}`.replace(/[*_`#>|[\]()]/g, ' ').replace(/\s+/g, ' ').trim()
        }))
      }))
    }))
  }
})
