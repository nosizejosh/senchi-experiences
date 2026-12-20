/**
 * An album's limits as settings (#662, D267, D273): the values the code was
 * built with (D209, D258), which are each setting's default. Kept apart from
 * the group's labels and bounds (`memoryRules.ts`, System → Groups and split
 * payment) so the album's page carries only numbers. An album keeps the
 * limits it was made under (`group_plan.memory_rules`): the server sends
 * them with the album.
 */
export interface MemoryRules {
  [k: string]: number | string
  /** Items one person may add, an album may hold, and a photographer's set may hold */
  memberMaxItems: number
  groupMaxItems: number
  partnerMaxItems: number
  /** A clip's length, seconds */
  clipMaxSeconds: number
  /** A photo and a clip as sent, MB */
  photoMaxMb: number
  clipMaxMb: number
  /** Days the guest of honour's invite works, never past the album's last day */
  inviteDays: number
}

export const MEMORY_DEFAULTS: MemoryRules = { memberMaxItems: 60, groupMaxItems: 300, partnerMaxItems: 200, clipMaxSeconds: 30, photoMaxMb: 10, clipMaxMb: 40, inviteDays: 7 }

/** What the phone needs of an album's limits before it sends anything */
export interface AlbumLimits { member: number, group: number, partner: number, clipSeconds: number, photoMb: number, clipMb: number, inviteDays: number }
export const albumLimitsOf = (r: MemoryRules): AlbumLimits => ({ member: r.memberMaxItems, group: r.groupMaxItems, partner: r.partnerMaxItems, clipSeconds: r.clipMaxSeconds, photoMb: r.photoMaxMb, clipMb: r.clipMaxMb, inviteDays: r.inviteDays })

/** Bytes in a megabyte, as the limits are said */
export const MB = 1024 * 1024

/** The words a refused item shows, with the album's own limits (the test plan quotes them at the defaults) */
export const limitWords = (l: AlbumLimits) => ({
  photoSize: `That photo is over ${l.photoMb} MB`,
  clipSize: `That clip is over ${l.clipMb} MB`,
  clipLong: `That clip is over ${l.clipSeconds} seconds`,
  member: `You've added ${l.member}, the most one person can add to an album. Remove one to add another.`,
  group: `The album has ${l.group}, the most it can hold. Someone could remove one to make room.`,
  partner: `Your set has ${l.partner}, the most a photographer's set can hold. Take one back to add another.`
})
