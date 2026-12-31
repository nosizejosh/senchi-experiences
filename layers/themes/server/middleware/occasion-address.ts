import { movedOccasion } from '../../shared/utils/occasionAddress'

/** An occasion's old address goes on to its new one for good, with whatever followed it (#880, D356) */
export default defineEventHandler((event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const to = movedOccasion(event.path)
  if (to) return sendRedirect(event, to, 301)
})
