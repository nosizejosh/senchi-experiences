/**
 * Cars for hire: the limits an owner's list keeps to (#1118, D267, D527):
 * System → Cars for hire. Which papers a car needs is here too: the lawyer
 * may say another, and one that isn't needed stops nobody.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface FleetRules {
  [k: string]: number | string
  /** Cars one owner may keep on its list, those off the road included */
  mostCars: number
  /** Seats for guests in one vehicle */
  mostSeats: number
  /** The oldest a car may be, in years */
  oldestYears: number
  /** Photos of one car */
  mostPhotos: number
  /** Rows of a spreadsheet read at once, and how big its file may be, in MB (D529) */
  sheetRows: number
  sheetMb: number
  /** yes | no: must be on file, checked and in date before a car can go */
  needsInsurance: string
  needsRoadworthy: string
  /** yes | no: people with cars may apply to hire them out. No until the lawyer and the insurer have answered (D530) */
  ownersApply: string
  /** Cars somebody may list before 82Brands has said yes to them */
  applicantCars: number
  /** yes | no: a car whose price says no driver may be hired. No until the insurer says guests may drive (D528) */
  selfDrive: string
  /** guest | owner: who pays for fuel on a day's hire (Josh, 1 Jan 2027: the guest). By distance and on a meter it is in the price */
  dayFuel: string
}

const YES_NO = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]

export const FLEET_RULES: RuleGroup<FleetRules> = {
  key: 'fleet',
  title: 'Cars for hire',
  intro: 'What a car owner\'s list may hold, and the papers a car needs before it can go.',
  applies: 'It applies to cars added or changed from now on. A change to the papers decides at once which cars can go.',
  appliesTo: 'Cars added or changed from now on follow them. Which papers a car needs counts at once, for every car.',
  reviewNote: 'Letting car owners apply needs the lawyer\'s and the insurer\'s word first. Asking for a paper takes every car without one off sale at once. No longer asking puts cars on sale that nobody has seen that paper for.',
  fields: [
    { key: 'ownersApply', kind: 'choice', label: 'People with cars may apply to hire them out', help: 'Keep it at No until the lawyer has said which papers a hired car needs and who is liable, and the insurer has said what it covers.', options: YES_NO },
    { key: 'applicantCars', kind: 'number', label: 'Cars somebody may list before you have said yes to them', unit: 'count', min: 1, max: 200 },
    { key: 'mostCars', kind: 'number', label: 'Cars on one owner\'s list', unit: 'count', min: 1, max: 1000 },
    { key: 'mostSeats', kind: 'number', label: 'Seats for guests in one vehicle', unit: 'count', min: 10, max: 120 },
    { key: 'oldestYears', kind: 'number', label: 'The oldest a car may be, in years', help: 'Counted from the year it was made.', unit: 'count', min: 5, max: 60 },
    { key: 'mostPhotos', kind: 'number', label: 'Photos of one car', unit: 'count', min: 1, max: 12 },
    { key: 'sheetRows', kind: 'number', label: 'Rows read from one spreadsheet', unit: 'count', min: 20, max: 1000 },
    { key: 'sheetMb', kind: 'number', label: 'The biggest spreadsheet, in MB', unit: 'megabytes', min: 1, max: 10 },
    { key: 'needsInsurance', kind: 'choice', label: 'A car needs insurance in date to go', options: YES_NO },
    { key: 'needsRoadworthy', kind: 'choice', label: 'A car needs its DVLA roadworthy certificate in date to go', options: YES_NO },
    { key: 'selfDrive', kind: 'choice', label: 'Guests may hire a car without a driver', help: 'Keep it at No until the insurer has said in writing that guests may drive.', options: YES_NO },
    { key: 'dayFuel', kind: 'choice', label: 'Fuel on a day\'s hire', help: 'Said beside every price by the day, to the owner and the guest. By distance and on a meter, fuel is in the price.', options: [{ value: 'guest', label: 'The guest pays for it' }, { value: 'owner', label: 'It is in the price' }] }
  ],
  defaults: { ownersApply: 'no', applicantCars: 30, mostCars: 200, mostSeats: 80, oldestYears: 30, mostPhotos: 6, sheetRows: 300, sheetMb: 2, needsInsurance: 'yes', needsRoadworthy: 'yes', selfDrive: 'no', dayFuel: 'guest' }
}
