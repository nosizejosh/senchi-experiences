/**
 * Prompts are versioned files (#1093, D435): a merged version never changes,
 * so the version in a call's trace says exactly what the model was told. To
 * change a prompt, add the next version's file and its line here.
 */
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AI_DESK_IDS } from '../../layers/concierge/shared/utils/aiDesks'
import { conciergeTools, conciergeWhatsAppTools } from '../../layers/concierge/shared/utils/concierge'
import { DESK_PROMPTS } from '../../layers/concierge/server/prompts/index'
import { outsideContentV1 } from '../../layers/concierge/server/prompts/outside-content.v1'
import { outsidePhotoV1 } from '../../layers/concierge/server/prompts/outside-photo.v1'
import type { DeskPrompt } from '../../layers/concierge/server/prompts/types'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const CTX = { siteName: 'Show Up And Go', today: '2027-01-15' }
/**
 * Each version's fingerprint. The three from before the gateway were taken on
 * develop at aeca1f0e, from the functions that made them then, so version 1 is
 * word for word what guests' and Help's models were told already.
 */
const VERSIONS: Record<string, string> = {
  'guests.planner@1': '7ceaf331add60d3e815e61eeea007cf2ab911be319603978b8afc51e36d513ad',
  'guests.whatsapp@1': '5d60b1551b8bb041a5935e5c17bb9811f2af59aefea6b82ab902fbdf7fc6d559',
  'help.ask@1': '2c1464b05de78eeab184453930ccdd48d6c50676fc7e6c4514cf1badbd0eaada',
  'sales.desk@1': 'dd6f79c49c01666aea157a9ee20de07e0485fc168cdea512d24843261ea7e84b',
  'sales.read@1': '600445aa756fa9fb9e6a63d8975bef02f17e8e17c3fdb4ccc94ece6c04d5983a',
  'sales.write@1': '9a5885e833c07f0e68321235c3e90d3d857df884a7332a6e8a67c0388e36674e',
  'sales.quote@1': '6e2970d049a435f17378d8d651a2f55665ae542d2bc96a8c3c43c1f13ce64380',
  'sales.read@2': 'd4b655632bd89be0cd70914396f32a90e54455fa2219b73bc8744d96e2f7df78',
  'sales.write@2': 'ab186ae3c360f62d90762d436221590fb775089324b26ca44bf3a675d2f386e4',
  'sales.quote@2': '8d2fba4abd88970572b9069484ffe9b19a85e2d78143d58e525d7fdc356aa5c9',
  'supply.desk@1': '0972a07ecfb2ae73e00f041e9c3ae507f0b9cbd6cdba937089b44540c59380c4',
  'supply.listing@1': '37f93a3a74ab39944a51152da88257343c21d11b2452f07bd23c1ac3b939590a',
  'supply.paper@1': '44e947f3989cc9aa3a913e1fd5fa0081df698f60cbd081b496f774a0a4b7cf83',
  'supply.leads@1': '08c8b9873ed86dd69f7707ce39b58b2e7e925700358991b95d03657bba6abfa7',
  'supply.reports@1': 'a1b5d93eaf0953641ccabcf7738118fad07a77464a20b5438162b11cdfe10fa2',
  'trip-days.desk@1': '3e7f9655658f6a698d0a961d6339dcc6e87eceeb4fadb0413375dd49ee346b83',
  'growth.desk@1': '296a1293240c2cfe77f509b485d9dbc689495e8d0a1ea649dbfacc315fb824f7',
  'growth.reply@1': 'ea41e39f48b3bfc2af9e6d21e7a913a505218a7312bf3853c401c84be61db1a2',
  'growth.photo@1': 'c6c8f739e67e6504a20879ca968519cf9081658af20ca3ac17e0d9717e3ecddf',
  'growth.kit@1': 'd3c91b411958c0adde060e4b56f5c7e72c1dd62ad907e3470d690f6063c13656',
  'finance.desk@1': '00705840b152eaf1aa586e21dbcb564e3cee91fe79c6cd60073f1a6440b3a83b',
  'guests.planner@2': '27790bcee06858819aee2cbb855e4291bc5b5bd58a4975ef4de7c9dccd6b129a',
  'guests.planner@3': '2d0eeec9c89ae04d2447d5acd9f50957a6422d0a73a80136dcfe0178308f0c75',
  'guests.whatsapp@2': 'b132916c705ea9d44a329d3b3544cba10282f5c99cfa688f99f11ff4c8c27579',
  'guests.whatsapp@3': '677dd59467542f94988e0ddd871a2b71cd8267a38be732be86d832811baf087f',
  'help.ask@2': '5b246b1ba8f6b1359d75b3c3f3937df7481bae38223bfc2692ac0684b731642c'
}

const FOLDER = 'layers/concierge/server/prompts'
const modules = import.meta.glob('../../layers/concierge/server/prompts/*.v*.ts', { eager: true }) as Record<string, Record<string, unknown>>
const all = Object.values(modules).flatMap(m => Object.values(m)).filter((v): v is DeskPrompt => !!v && typeof v === 'object' && 'version' in v && 'text' in v)

describe('prompts are versioned files (#1093)', () => {
  it('no version\'s words have changed, and each has its fingerprint', () => {
    const now = Object.fromEntries(all.map(p => [`${p.id}@${p.version}`, sha(p.text(CTX))]))
    expect(now, 'A prompt\'s words changed. Leave the version as it was, add a file with the next number, name it in prompts/index.ts, and add its fingerprint here').toEqual(VERSIONS)
  })
  it('the newest version of each is the one in force', () => {
    for (const p of Object.values(DESK_PROMPTS)) expect([p.id, p.version]).toEqual([p.id, Math.max(...all.filter(x => x.id === p.id).map(x => x.version))])
    expect(new Set(all.map(p => p.id))).toEqual(new Set(Object.keys(DESK_PROMPTS)))
  })
  it('each is named after its desk, in a file with its version, and every desk has one', () => {
    for (const [id, p] of Object.entries(DESK_PROMPTS)) expect([p.id, p.id.startsWith(`${p.desk}.`)]).toEqual([id, true])
    for (const f of readdirSync(FOLDER)) expect(f).toMatch(/^(index|types)\.ts$|\.v\d+\.ts$/)
    expect(new Set(Object.values(DESK_PROMPTS).map(p => p.desk))).toEqual(new Set(AI_DESK_IDS))
  })
  it('nor have the words that go with outside content (#1116, D437)', () => {
    expect(sha(outsideContentV1)).toBe('f537550b3eecbabbe8a40d4306c5ab534f1eb1d72ae14140ed1831082108530e')
    // And with a photo (#1264, D488)
    expect(sha(outsidePhotoV1)).toBe('28c0885eba67ae8836177a72322c64362b4232558b757acd1472c4aacef4ae1e')
  })
  it('the guests\' tools are the ones from before the gateway, word for word', () => {
    expect(sha(JSON.stringify(conciergeTools(14)))).toBe('5fc47462e7c141eac4fceee9ed9df655420199a96e49ee1b8269e2c17851ef75')
    expect(sha(JSON.stringify(conciergeWhatsAppTools(14)))).toBe('35a595a0fb4d03e72c47f1cd9fd0ce79584d015245fdaa94a44ed914e9bac7eb')
  })
  it('nobody is named in one, and nothing but the site and the day varies', () => {
    for (const p of all) {
      expect(p.text(CTX)).toBe(p.text({ ...CTX }))
      expect(p.text(CTX)).not.toMatch(/Josh|82Brands/)
    }
  })
})
