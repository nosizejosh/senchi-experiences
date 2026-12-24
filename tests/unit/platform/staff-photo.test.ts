import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { staffPhotoAddress, staffPhotoKey } from '../../../layers/files/shared/utils/staffPhoto'

/** A staff photo's address and its key in the store (#501, D298): the key comes only from an address of ours */
describe('staff photo addresses (#501)', () => {
  const user = '01a2a762-eb99-77f5-ab79-0dc0ecea7bac'
  const photo = '01a2a762-f342-757e-a4f0-dda7ea051611'
  it('the key follows from the address', () => {
    expect(staffPhotoKey(staffPhotoAddress(user, photo))).toBe(`people/${user}/${photo}.webp`)
  })
  it('anything else has no key, so nothing else is ever read or deleted', () => {
    for (const v of [null, undefined, '', 'https://lh3.googleusercontent.com/a/x', `/api/people/${user}/photo/../../org/x`, `/api/people/../photo/${photo}`, `${staffPhotoAddress(user, photo)}?x=1`, `https://evil.example${staffPhotoAddress(user, photo)}`]) expect(staffPhotoKey(v), String(v)).toBeNull()
  })
})

describe('the picker in Settings (#501, D175)', () => {
  it('sends the file to the server and never makes an address of its own', () => {
    const vue = readFileSync('layers/settings/app/components/settings/ProfilePhoto.vue', 'utf8')
    expect(vue).toContain('/api/profile/photo')
    expect(vue).not.toMatch(/createObjectURL|readAsDataURL|blob:|updateUser/)
  })
})
