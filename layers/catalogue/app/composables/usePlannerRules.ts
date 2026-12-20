import { PLANNER_DEFAULTS, type PlannerRules } from '../../shared/utils/plannerDefaults'

/**
 * System → Planner's rules for a guest page (#661, D275): fetched on the
 * server with the page and sent in its payload, so the first visit asks for
 * nothing more. Offline or on an error, the defaults (how the planner was
 * built). Await it where the page's first render uses a rule (the start date,
 * the day), so the server and the phone draw the same.
 */
export async function usePlannerRules() {
  const { data } = await useFetch<PlannerRules>('/api/planner-rules', { key: 'planner-rules', default: () => PLANNER_DEFAULTS })
  return computed<PlannerRules>(() => data.value ?? PLANNER_DEFAULTS)
}
