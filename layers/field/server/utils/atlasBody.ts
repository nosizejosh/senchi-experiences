import { z } from '../../../shared/app/utils/zod'
import { ATLAS_CONSENTS, ATLAS_PAPERS, ATLAS_PHOTO_RIGHTS, ATLAS_TRIED } from '../../shared/utils/atlas'
import { PACK_BASES } from '../../shared/utils/packs'

/** An entry's answers as the routes take them; the rules are checkAtlas(). Lengths here only stop a body no form could send */
const words = z.string().max(5000).nullable()
const number = z.number().nullable()
const day = z.string().max(10).nullable()
const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]]
export const atlasFields = z.object({
  name: words, category: z.string().max(40).nullable(), sourceNote: words, areaId: z.uuid().nullable(), lat: number, lng: number, contactName: words, contactPhone: words, about: words,
  rates: z.array(z.object({ label: z.string().max(400), pesewas: z.number(), basis: z.enum(keys(PACK_BASES)) }).strict()).max(50), rateInWriting: z.boolean(), days: z.array(z.number()).max(7), places: number,
  papers: z.array(z.object({ kind: z.enum(keys(ATLAS_PAPERS)), until: day }).strict()).max(50), meetingLat: number, meetingLng: number, meetingNote: words, months: z.array(z.number()).max(12), seasonNote: words, accessNote: words,
  consentWho: words, consent: z.enum(keys(ATLAS_CONSENTS)), consentOn: day, notForSale: z.boolean(), notSold: words, notPhotographed: words, photoRights: z.enum(keys(ATLAS_PHOTO_RIGHTS)), photoRightsNote: words,
  verifiedOn: day, triedOn: day, triedResult: z.enum(keys(ATLAS_TRIED)).nullable(), triedNote: words, productId: z.uuid().nullable()
}).partial().strict()
