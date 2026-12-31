import { dropEndedGates } from '../utils/gateEnds'

/** A guest's home leaves a driver's phone once the trip is over (#1307, D484), whichever page of ours is opened next. Reads one short note, when the page is idle */
export default defineNuxtPlugin(() => { onNuxtReady(() => { void dropEndedGates() }) })
