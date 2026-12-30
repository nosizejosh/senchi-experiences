/**
 * What to do when a trip goes wrong (#1113, D476): a runbook for each kind of
 * trouble, and the numbers to ring in an emergency. **These are only the first
 * versions.** A sys-admin edits them in Trip days → Runbooks; every version is
 * kept, and the newest is what whoever is on duty sees. Pure, unit-tested.
 */
export const INCIDENT_KINDS = ['medical', 'partner_no_show', 'vehicle_breakdown', 'weather', 'late_guest', 'complaint'] as const
export type IncidentKind = typeof INCIDENT_KINDS[number]
/** A step opens one of these beside it, or nothing: who to ring, who could stand in, what the terms allow, the words to send */
export const STEP_OPENS = ['guest', 'partner', 'stand_ins', 'remedy', 'message'] as const
export type StepOpens = typeof STEP_OPENS[number]
export const STEP_OPENS_WORDS: Record<StepOpens, string> = { guest: 'Ring the guest', partner: 'Ring the partner', stand_ins: 'Who could stand in', remedy: 'What the guest can have', message: 'The message' }
export interface RunbookStep { id: string, text: string, opens: StepOpens | null }
export interface Runbook { steps: RunbookStep[], /** What to send the guest, with {name}, {stop} and {time}; empty: ring, don't write */ message: string }
export const TROUBLE_WORDS: Record<IncidentKind, { label: string, says: string, icon: string }> = {
  medical: { label: 'Medical or safety', says: 'Somebody is hurt, ill or in danger', icon: 'i-lucide-siren' },
  partner_no_show: { label: 'Partner didn\'t come', says: 'The boat, cook or guide isn\'t there', icon: 'i-lucide-user-x' },
  vehicle_breakdown: { label: 'Vehicle broke down', says: 'The car can\'t go on, or never came', icon: 'i-lucide-car' },
  weather: { label: 'Weather', says: 'It can\'t go ahead safely', icon: 'i-lucide-cloud-lightning' },
  late_guest: { label: 'Guest is late', says: 'They will miss the start', icon: 'i-lucide-clock-alert' },
  complaint: { label: 'Complaint', says: 'The guest isn\'t happy', icon: 'i-lucide-message-circle-warning' }
}

const step = (id: string, text: string, opens: StepOpens | null = null): RunbookStep => ({ id, text, opens })
export const FIRST_RUNBOOKS: Record<IncidentKind, Runbook> = {
  medical: {
    steps: [
      step('safe', 'Ring for help first: the numbers are above. Say where they are, how many people, and what happened.'),
      step('call', 'Ring the guest and stay on the line until somebody is with them. Ask if everyone else is safe.', 'guest'),
      step('partner', 'Ring whoever runs the stop. Ask them to stay with the guests, stop the activity and keep the way clear.', 'partner'),
      step('one', 'Agree one person who speaks to the family. Say only what you know.'),
      step('after', 'When everyone is safe, ring the guest again and ask what they need today.', 'guest'),
      step('money', 'Only then look at the rest of the day and the money.', 'remedy')
    ],
    message: ''
  },
  partner_no_show: {
    steps: [
      step('partner', 'Ring the partner. Ask when they will be there, and believe a time, not "soon".', 'partner'),
      step('guest', 'Ring the guest. Say what happened and that you are on it.', 'guest'),
      step('others', 'More than 20 minutes away, or no answer: ring somebody who could stand in.', 'stand_ins'),
      step('choose', 'Nobody can: tell the guest what they can have, and let them choose.', 'remedy'),
      step('write', 'Send what you agreed, so they have it in writing.', 'message')
    ],
    message: '{stop} at {time} isn\'t there yet, and I\'m sorry. I\'m on the phone to them now and will ring you with what happens next.'
  },
  vehicle_breakdown: {
    steps: [
      step('safe', 'Ring the driver. Is everyone out of the road and safe? If not, treat it as Medical or safety.', 'partner'),
      step('guest', 'Ring the guest. Say another car is being found, and when you will ring again.', 'guest'),
      step('others', 'Ask the partner for another car. If they have none, ring somebody who could stand in.', 'stand_ins'),
      step('next', 'Ring the next stop and say how late they will be.'),
      step('choose', 'The day can\'t be saved: tell the guest what they can have.', 'remedy'),
      step('write', 'Send the new car, driver and time.', 'message')
    ],
    message: 'your car has broken down, and I\'m sorry. Please wait somewhere safe. I\'m finding another one and will ring you with the driver and the time.'
  },
  weather: {
    steps: [
      step('partner', 'Ring the partner. Is it off, or later? It is always theirs to say it isn\'t safe.', 'partner'),
      step('guest', 'Ring the guest before they set off.', 'guest'),
      step('choose', 'Tell them what they can have: another day at no extra cost, or their money back.', 'remedy'),
      step('others', 'They want to keep today: find something under a roof.', 'stand_ins'),
      step('write', 'Send what you agreed.', 'message')
    ],
    message: 'the weather means {stop} can\'t go ahead safely at {time}. I\'ll ring you now with what we can do instead.'
  },
  late_guest: {
    steps: [
      step('guest', 'Ring the guest. Where are they, and when will they be there?', 'guest'),
      step('partner', 'Ring the partner with that time. Will they wait, or is there a later start?', 'partner'),
      step('choose', 'They will miss it: read them what their own terms give back.', 'remedy'),
      step('next', 'Ring the stops after it.'),
      step('write', 'Send the new time, or what you agreed.', 'message')
    ],
    message: 'I\'ve spoken to {stop} about your {time} start. I\'ll ring you with what they can do.'
  },
  complaint: {
    steps: [
      step('guest', 'Ring the guest. Listen to all of it before you answer.', 'guest'),
      step('partner', 'Ring the partner and hear their side.', 'partner'),
      step('fix', 'Can it be put right today? Do that first.'),
      step('choose', 'Something to make up for it: ask for it here, and somebody else says yes.', 'remedy'),
      step('write', 'Send what you agreed, and by when.', 'message')
    ],
    message: 'thank you for telling me about {stop}. I\'m sorry it wasn\'t right. I\'m looking into it now and will ring you today.'
  }
}

/** A number and the day somebody last rang it. Nobody has: null, and the page says so */
export interface EmergencyNumber { name: string, number: string, rungOn: string | null }
export interface Hospital { name: string, address: string, /** Where it is, to find the nearest; null when nobody has pinned it */ lat: number | null, lng: number | null, number: string | null, rungOn: string | null }
export interface Emergency { numbers: EmergencyNumber[], hospitals: Hospital[] }
/**
 * Josh named the hospital (30 Dec 2026); the numbers are public listings nobody
 * has rung. The first is the one that answers from any phone. The hospital's
 * listings disagree, so its number says it hasn't been rung until somebody does.
 */
export const FIRST_EMERGENCY: Emergency = {
  numbers: [
    { name: 'Any emergency', number: '112', rungOn: null },
    { name: 'Ambulance', number: '193', rungOn: null },
    { name: 'Police', number: '191', rungOn: null },
    { name: 'Fire', number: '192', rungOn: null }
  ],
  hospitals: [{ name: 'VRA Hospital, Akosombo', address: 'Akosombo, Eastern Region (AK-889-23)', lat: 6.2636, lng: 0.0585, number: '+233553578855', rungOn: null }]
}

/** What an edit may be: nothing half filled in reaches whoever is on duty */
export function runbookProblem(b: Runbook): string | null {
  if (b.steps.length < 1 || b.steps.length > 15) return 'Give it 1 to 15 steps.'
  if (b.steps.some(s => s.text.trim().length < 3 || s.text.length > 300)) return 'Each step needs its words, up to 300 characters.'
  if (new Set(b.steps.map(s => s.id)).size !== b.steps.length || b.steps.some(s => !/^[a-z0-9-]{1,40}$/.test(s.id))) return 'Two steps have the same id.'
  if (b.message.length > MESSAGE_MAX) return `The message can have ${MESSAGE_MAX} characters.`
  const odd = [...b.message.matchAll(/\{([^}]*)\}/g)].map(m => m[1]!).find(w => !['name', 'stop', 'time'].includes(w))
  return odd != null ? `{${odd}} isn't something it can fill in: use {name}, {stop} or {time}.` : null
}
export function emergencyProblem(e: Emergency): string | null {
  const dials = (n: string) => /^\+?[0-9]{3,15}$/.test(n)
  if (!e.numbers.length || e.numbers.length > 10) return 'Keep at least one emergency number, and ten at most.'
  if (e.numbers.some(n => n.name.trim().length < 2 || n.name.length > 60 || !dials(n.number))) return 'Each number needs a name and a number to dial, digits alone.'
  if (e.hospitals.length > 20) return 'Twenty hospitals at most.'
  if (e.hospitals.some(h => h.name.trim().length < 3 || h.name.length > 100 || h.address.length > 160)) return 'Each hospital needs its name.'
  if (e.hospitals.some(h => h.number != null && !dials(h.number))) return 'A hospital\'s number is digits alone, or left empty.'
  if (e.hospitals.some(h => (h.lat == null) !== (h.lng == null) || (h.lat != null && (Math.abs(h.lat) > 90 || Math.abs(h.lng!) > 180)))) return 'Give both parts of a hospital\'s place, or neither.'
  return null
}

/** The most a message to a guest may have: it goes inside a sentence of WhatsApp's template, and as a text */
export const MESSAGE_MAX = 400
/** One line, as WhatsApp takes it */
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
/** The words to start from, for this trip. The person sending reads and changes them */
export const fillMessage = (words: string, x: { name: string, stop: string, time: string }) =>
  oneLine(words.replaceAll('{name}', x.name).replaceAll(' at {time}', x.time ? ` at ${x.time}` : '').replaceAll('{time}', x.time || 'the').replaceAll('{stop}', x.stop)).replace(/^./, c => c.toUpperCase())

export interface Near { hospital: Hospital, metres: number | null }
/** Hospitals for a stop, the nearest first; one nobody has pinned is last. `metres` is null when either place isn't known */
export function hospitalsNear(at: { lat: number, lng: number } | null, hospitals: Hospital[], metres: (a: { lat: number, lng: number }, b: { lat: number, lng: number }) => number): Near[] {
  return hospitals.map(h => ({ hospital: h, metres: at && h.lat != null ? metres(at, { lat: h.lat, lng: h.lng! }) : null })).sort((a, b) => (a.metres ?? Infinity) - (b.metres ?? Infinity))
}
/** "Not rung yet", or when it was; one rung long ago says to ring it again */
export function rungWords(rungOn: string | null, today: string, days: number): { words: string, old: boolean } {
  if (!rungOn) return { words: 'Not rung yet', old: true }
  const ago = Math.round((Date.parse(today) - Date.parse(rungOn)) / 86_400_000)
  return { words: ago <= 0 ? 'Rung today' : ago === 1 ? 'Rung yesterday' : `Rung ${ago} days ago`, old: ago > days }
}

/** Whose doing it was, chosen as it is closed. The corrective-actions work (#1126) and a partner's record read it */
export const INCIDENT_FAULTS = ['partner', 'us', 'guest', 'weather', 'nobody'] as const
export type IncidentFault = typeof INCIDENT_FAULTS[number]
export const FAULT_WORDS: Record<IncidentFault, string> = { partner: 'The partner', us: 'Us', guest: 'The guest', weather: 'The weather', nobody: 'Nobody' }
