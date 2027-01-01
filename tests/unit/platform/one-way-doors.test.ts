/**
 * Hard blocks on one-way doors (D88, docs/code/35-one-way-doors.md, #329):
 * messages to real people go through the outbox unless sending is live or the
 * address is allowed; guest data is never hard-deleted; organisations can't be
 * deleted through Better-Auth.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { heldRecipients, mayDeliver, messagePolicy, normaliseAddress, outboxLine, recipientTag, safeSubject, sendStatus } from '../../../server/utils/outbox'
import { is } from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { DOORS } from '../../../scripts/pr-guard.mjs'
import * as schema from '../../../server/database/schema'
import { mustBeApproved } from '../../../layers/rules/server/playbooks/gate'
import { ACTION_KEYS, DOOR_WORDS, runLevel } from '../../../layers/rules/server/playbooks/registry'
import { AGREEMENT_RULES } from '../../../layers/field/shared/utils/agreementRules'
import { PAPER_COPY_RULES } from '../../../layers/catalogue/shared/utils/paperCopyRules'
import { maskPath } from '../../../server/utils/keyedPaths'
import { SCOUT_PAY_RULES } from '../../../layers/field/shared/utils/scoutPayRules'

const root = join(__dirname, '../../..')

const sent = vi.fn(async () => ({ data: { id: 'resend-1' }, error: null }))
vi.mock('resend', () => ({ Resend: class { emails = { send: sent } } }))
vi.mock('../../../server/utils/runtimeConfig', () => ({
  runtimeConfig: { resendApiKey: 're_test', public: {} },
  isNodeServer: () => true
}))

describe('the outbox: who may get a message (D88)', () => {
  const policy = messagePolicy({ NUXT_MESSAGES_ALLOWLIST: 'josh@example.com, @82brands.test, 024 000 0042', NUXT_SUPER_ADMIN_EMAILS: 'Admin@Example.com' })

  it('allows only listed addresses, domains, phones and super-admins when not live', () => {
    expect(mayDeliver('josh@example.com', policy)).toBe(true)
    expect(mayDeliver('JOSH@example.com', policy)).toBe(true)
    expect(mayDeliver('anyone@82brands.test', policy)).toBe(true)
    expect(mayDeliver('admin@example.com', policy)).toBe(true)
    expect(mayDeliver('+233240000042', { live: false, allow: ['+233240000042'] })).toBe(true)
    expect(mayDeliver('guest@gmail.com', policy)).toBe(false)
    expect(mayDeliver('someone@not82brands.test.evil', policy)).toBe(false)
    expect(mayDeliver('', policy)).toBe(false)
  })

  it('sends to everyone only when NUXT_MESSAGES_LIVE=true', () => {
    const live = messagePolicy({ NUXT_MESSAGES_LIVE: 'true' })
    expect(mayDeliver('guest@gmail.com', live)).toBe(true)
    expect(messagePolicy({ NUXT_MESSAGES_LIVE: '1' }).live).toBe(false)
    expect(messagePolicy({}).live).toBe(false)
  })

  it('holds the whole message if any recipient, cc or bcc is not allowed', () => {
    expect(heldRecipients(policy, 'josh@example.com')).toEqual([])
    expect(heldRecipients(policy, ['josh@example.com'], null, 'guest@gmail.com')).toEqual(['guest@gmail.com'])
  })

  it('reads one address only: "Name <a@b>", Ghana local phones; two in one string are never delivered', () => {
    expect(mayDeliver('Josh Owusu <josh@example.com>', policy)).toBe(true)
    expect(mayDeliver('guest@gmail.com,tester@82brands.test', policy)).toBe(false)
    expect(mayDeliver('guest@gmail.com; josh@example.com', policy)).toBe(false)
    expect(mayDeliver('+233 24 000 0042', policy)).toBe(true)
    expect(normaliseAddress('0240000042')).toBe('+233240000042')
    expect(normaliseAddress('a@b@c.com')).toBe('')
  })

  it('logs a subject without addresses, numbers or line breaks', () => {
    expect(safeSubject('Verify ama@gmail.com\n[outbox] fake, call 024 123 4567')).toBe("Verify [email] [outbox] fake, call [number]")
  })

  it('records a held email as held, not sent, for the audit log', () => {
    expect(sendStatus({ data: { id: 'outbox' }, error: null })).toBe('held')
    expect(sendStatus({ data: { id: 're_1' }, error: null })).toBe('success')
    expect(sendStatus({ data: null, error: { message: 'x' } })).toBe('failure')
  })

  it('logs a keyed tag, never the address', () => {
    const line = outboxLine('email', ['guest@gmail.com'], 'Your booking')
    expect(line).not.toContain('guest@gmail.com')
    expect(line).toContain(recipientTag('guest@gmail.com'))
    expect(recipientTag('Guest@Gmail.com')).toBe(recipientTag('guest@gmail.com'))
  })
})

describe('every email passes the outbox (D88)', () => {
  beforeEach(() => {
    sent.mockClear()
    delete process.env.NUXT_MESSAGES_LIVE
    process.env.NUXT_MESSAGES_ALLOWLIST = 'josh@example.com'
  })

  it('holds an email to a guest: Resend is never called, the caller sees it as sent', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { resendInstance } = await import('../../../server/utils/drivers')
    const r = await resendInstance.emails.send({ from: 'a@b.c', to: 'guest@gmail.com', subject: 'Your gift card for Esi: GH₵300.00', text: 'x' })
    expect(sent).not.toHaveBeenCalled()
    expect(r.error).toBeNull()
    expect(log.mock.calls.flat().join(' ')).toMatch(/\[outbox\] email held/)
    expect(log.mock.calls.flat().join(' ')).not.toContain('guest@gmail.com')
    // A subject can name a guest (a gift card's recipient): never logged (#612)
    expect(log.mock.calls.flat().join(' ')).not.toContain('Esi')
    log.mockClear()
    // A receipt's subject keeps its booking code, so the log says which booking's message was held
    await resendInstance.emails.send({ from: 'a@b.c', to: 'guest@gmail.com', subject: 'Receipt: GH₵300.00 paid for SNCH-7KQ2MD (Kwame Mensah)', text: 'x' })
    expect(log.mock.calls.flat().join(' ')).toMatch(/\[outbox\] email held.* ref=SNCH-7KQ2MD$/)
    expect(log.mock.calls.flat().join(' ')).not.toContain('Kwame')
    log.mockRestore()
  })

  it('sends to an allowed address, and to anyone when live', async () => {
    const { resendInstance } = await import('../../../server/utils/drivers')
    await resendInstance.emails.send({ from: 'a@b.c', to: 'josh@example.com', subject: 'x', text: 'x' })
    expect(sent).toHaveBeenCalledTimes(1)
    process.env.NUXT_MESSAGES_LIVE = 'true'
    await resendInstance.emails.send({ from: 'a@b.c', to: 'guest@gmail.com', subject: 'x', text: 'x' })
    expect(sent).toHaveBeenCalledTimes(2)
  })
})

function serverFiles () {
  const out: string[] = []
  const walk = (dir: string) => {
    let names: string[]
    try { names = readdirSync(dir) } catch { return }
    for (const n of names) {
      const p = join(dir, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(ts|mjs|js)$/.test(n)) out.push(p)
    }
  }
  walk(join(root, 'server'))
  for (const l of readdirSync(join(root, 'layers'))) { walk(join(root, 'layers', l, 'server')); walk(join(root, 'layers', l, 'shared')) }
  return out.map(f => ({ file: relative(root, f).replaceAll('\\', '/'), text: readFileSync(f, 'utf8') }))
}

// Anything that could reach a real person's inbox or phone
const SENDER = /from ['"]resend['"]|new Resend\(|api\.resend\.com|graph\.facebook\.com|api\.twilio\.com|hubtel|mnotify|arkesel|from ['"]web-push['"]/i
// Guest data: bookings, their lines, payers, payments, refunds, interest sign-ups
// theme too: since #347 (D173) the database refuses to delete one that has sign-ups, and nothing deletes themes
const GUEST_TABLES = ['booking', 'bookingLine', 'bookingPayer', 'payment', 'paymentRefund', 'interestSignup', 'theme']
const HARD_DELETE = new RegExp(`\\.delete\\(\\s*(?:${GUEST_TABLES.join('|')})\\s*\\)|delete\\s+from\\s+"?(?:booking|booking_line|booking_payer|payment|payment_refund|interest_signup|theme)"?\\b`, 'i')

export const findSenders = (files: { file: string, text: string }[]) =>
  files.filter(f => !SENDER_FILES.includes(f.file) && SENDER.test(f.text)).map(f => f.file)
/** The only files that talk to a message provider: email (Resend), SMS (D102), web push (D149) and WhatsApp (D299); each goes through the outbox */
export const SENDER_FILES = ['server/utils/drivers.ts', 'server/utils/sms.ts', 'server/utils/push.ts', 'server/utils/whatsapp.ts']
/**
 * The one file that names Meta's address for something else than a message: ads (#1097, D502). It isn't a
 * sender's file, so it is held to more: it has one request, no message in it, and all it can ever post is on or off
 */
const ADS_FILE = 'layers/rules/server/utils/channelCostMeta.ts'
export const adsFileProblems = (text: string) => [
  ...(text.match(/\bfetch\s*\(/g)?.length === 1 ? [] : ['not one request']),
  ...(text.match(/graph\.facebook\.com/g)?.length === 1 ? [] : ['the address, more than once']),
  ...(/messag(?:es|ing)\b|phone|whatsapp|recipient/i.test(text.replace(/\/\*[\s\S]*?\*\//g, '')) ? ['something about a message'] : []),
  ...(thirdArguments(text, 'ask').join() === '{ status: on ? \'ACTIVE\' : \'PAUSED\' }' ? [] : ['something else is posted'])
]
/** What each call of a function is given third, whatever the first two are: what `ask()` posts */
function thirdArguments(text: string, name: string): string[] {
  return [...text.matchAll(new RegExp(`\\b${name}\\(`, 'g'))].flatMap((m) => {
    const args = ['']
    let depth = 0
    for (const c of text.slice(m.index + m[0].length)) {
      if (depth === 0 && c === ')') break
      if ('([{'.includes(c)) depth++
      if (')]}'.includes(c)) depth--
      if (depth === 0 && c === ',') args.push('')
      else args[args.length - 1] += c
    }
    return args[2] ? [args[2].trim()] : []
  })
}
export const findHardDeletes = (files: { file: string, text: string }[]) =>
  files.flatMap(f => f.text.split('\n').map((l, i) => ({ f: f.file, i: i + 1, l })).filter(x => HARD_DELETE.test(x.l)).map(x => `${x.f}:${x.i}  ${x.l.trim()}`))

describe('hard blocks in the code (D88)', () => {
  const files = serverFiles()

  it('finds the server code', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it('only the email driver and server/utils/sms.ts talk to a message provider, and both go through the outbox', () => {
    expect(findSenders(files.filter(f => f.file !== ADS_FILE))).toEqual([])
    const ads = files.find(f => f.file === ADS_FILE)!.text
    expect(findSenders([{ file: ADS_FILE, text: ads.replace('graph.facebook.com', '') }])).toEqual([])
    expect(adsFileProblems(ads)).toEqual([])
    // Each way it could come to send something is seen
    expect(adsFileProblems(`${ads}\nawait fetch('x')`)).toEqual(['not one request'])
    expect(adsFileProblems(`${ads}\nawait ask('123/messages')`)).toEqual(['something about a message'])
    for (const more of ['ask(id, {}, { daily_budget: \'1\' })', 'ask(id, { fields: \'id\' }, { daily_budget: \'1\' })', 'ask(`${id}/copies`, asked(1, 2), body)']) expect(adsFileProblems(`${ads}\nawait ${more}`), more).toEqual(['something else is posted'])
    expect(readFileSync(join(root, 'server/utils/drivers.ts'), 'utf8')).toMatch(/heldRecipients\(messagePolicy\(\)/)
    expect(readFileSync(join(root, 'server/utils/sms.ts'), 'utf8')).toMatch(/heldRecipients\(messagePolicy\(env\), to\)/)
    // Pushes ask the outbox inside the sender, like email and SMS (D149)
    expect(readFileSync(join(root, 'server/utils/push.ts'), 'utf8')).toMatch(/sendPush \([^\n]*\{\n {2}if \(!pushAllowed\(contact, env\)\) return \{ status: 'held'/)
    // WhatsApp: the outbox is asked before the one request that sends, and nothing else in the file posts a message (#43, D299)
    const wa = readFileSync(join(root, 'server/utils/whatsapp.ts'), 'utf8')
    expect(wa.match(/\/messages`/g)).toHaveLength(1)
    const sender = wa.slice(wa.indexOf('export async function sendWhatsApp ('), wa.indexOf('/messages`'))
    expect(sender).toMatch(/if \(!s\.on\) return \{ status: 'not_configured'[\s\S]*if \(heldRecipients\(messagePolicy\(env\), to\)\.length\) \{\n[^\n]*\n {4}return \{ status: 'held'/)
    expect(findSenders([{ file: 'layers/messaging/server/utils/other.ts', text: `await fetch('https://graph.facebook.com/v21.0/123/messages')` }])).toHaveLength(1)
  })

  it('never hard-deletes guest data: bookings, payers, payments, refunds or sign-ups', () => {
    expect(findHardDeletes(files)).toEqual([])
    expect(findHardDeletes([{ file: 'x.ts', text: 'await db.delete(bookingPayer).where(eq(bookingPayer.id, id))' }])).toHaveLength(1)
    expect(findHardDeletes([{ file: 'x.ts', text: 'await db.execute(sql`DELETE FROM interest_signup WHERE id = ${id}`)' }])).toHaveLength(1)
    expect(findHardDeletes([{ file: 'x.ts', text: 'await db.delete(testEvidence).where(x)' }])).toHaveLength(0)
  })

  it('no foreign key deletes guest data along with something else (#347, D173)', () => {
    const guest = new Set(['booking', 'booking_line', 'booking_payer', 'booking_note', 'payment', 'payment_refund', 'receipt', 'push_subscription', 'push_reminder', 'interest_signup'])
    const cascades: string[] = []
    for (const t of Object.values(schema)) {
      if (!is(t, PgTable)) continue
      const c = getTableConfig(t)
      if (!guest.has(c.name)) continue
      for (const fk of c.foreignKeys) {
        const to = getTableConfig(fk.reference().foreignTable).name
        if (fk.onDelete === 'cascade' && !guest.has(to)) cascades.push(`${c.name} -> ${to}`)
      }
    }
    expect(cascades).toEqual([])
    expect(getTableConfig(schema.interestSignup).foreignKeys.map(fk => fk.onDelete)).toEqual(['restrict'])
  })

  it('a link to pin a gate goes to the partner\'s number on file alone, and a guest\'s own gate is deleted only by them, by being forgotten, or after the trip (#1307, D484, D485)', () => {
    const ask = readFileSync(join(root, 'layers/gates/server/api/host/[slug]/products/[id]/gate/ask.post.ts'), 'utf8')
    // The request says whether to send, never to whom or what
    expect(ask).toMatch(/requireHostAccess\(event, \{ write: true \}\)[\s\S]*z\.object\(\{ send: z\.boolean\(\) \}\)\.strict\(\)|z\.object\(\{ send: z\.boolean\(\) \}\)\.strict\(\)[\s\S]*requireHostAccess\(event, \{ write: true \}\)/)
    expect(readFileSync(join(root, 'layers/gates/server/utils/gateAsk.ts'), 'utf8')).toMatch(/phone: partnerProfile\.whatsappContact[\s\S]*sendToPhone\(\{[^}]*kind: 'gate_ask'[^}]*\}, p\.phone,/)
    // One deletes a guest's; the other, a host's own for one product, when it follows its partner's again
    const deletes = files.flatMap(f => (f.text.match(/delete from gate\b[^`]*|\.delete\(gate\)/gi) ?? []).map(d => `${f.file}: ${d}`))
    expect(deletes).toHaveLength(2)
    expect(deletes.find(d => !d.includes('guestGate.ts'))).toBe('layers/gates/server/utils/gates.ts: .delete(gate)')
    expect(readFileSync(join(root, 'layers/gates/server/utils/gates.ts'), 'utf8')).toMatch(/\.delete\(gate\)\.where\(and\(eq\(gate\.id, was\.id\), eq\(gate\.kind, 'product'\)\)\)/)
    expect(deletes.find(d => d.includes('guestGate.ts'))).toMatch(/guestGate\.ts: delete from gate g [\s\S]*g\.kind = 'guest'/)
  })

  it('keeps Better-Auth\'s organisation delete switched off', () => {
    expect(readFileSync(join(root, 'server/utils/auth.ts'), 'utf8')).toMatch(/disableOrganizationDeletion: true/)
  })

  it('has no self-service account delete: Better-Auth\'s deleteUser stays off and Settings has no button (#472, D175)', () => {
    expect(readFileSync(join(root, 'server/utils/auth.ts'), 'utf8')).not.toMatch(/deleteUser/)
    const settings = readFileSync(join(root, 'layers/settings/app/pages/admin/[tenant_slug]/settings/index.vue'), 'utf8')
    expect(settings).not.toMatch(/Delete account|deleteUser|type="file"|createObjectURL/)
  })

  it('deletes a person only through System → Users with two-step sign-in, their typed email and an audit row (#510, D213)', () => {
    // Better-Auth's own remove-user is refused, so its one-click delete can't be reached
    expect(readFileSync(join(root, 'server/utils/auth.ts'), 'utf8')).toMatch(/ctx\.path === '\/admin\/remove-user'[\s\S]{0,120}throw new APIError\('FORBIDDEN'/)
    const route = readFileSync(join(root, 'server/api/admin/users/remove.post.ts'), 'utf8')
    expect(route).toMatch(/requireSysAdmin\(event\)[\s\S]*requireTwoStep\(/)
    const util = readFileSync(join(root, 'server/utils/removeUser.ts'), 'utf8')
    expect(util).toMatch(/confirmEmail/)
    // Its line is in the same transaction as the delete, not only the refusals'
    expect(util).toMatch(/tx\.delete\(userTable\)[\s\S]*trace\(\{ action: 'user\.remove', userId: by,.*\}, tx\)/)
    // The checks and the delete share one locked transaction, and a tester's paid records are never cascaded away
    expect(util).toMatch(/db\.transaction[\s\S]*pg_advisory_xact_lock[\s\S]*is_tester[\s\S]*last_sys_admin[\s\S]*only_owner[\s\S]*tx\.delete\(userTable\)/)
    // The page never calls it directly
    const page = readFileSync(join(root, 'layers/system-maintenance/app/pages/admin/[tenant_slug]/system/users.vue'), 'utf8')
    expect(page).not.toMatch(/removeUser|admin\/remove-user/)
  })

  it('removes an applicant only by a sys-admin with two-step sign-in and the typed address, never one taken on or with records (#729, D330)', () => {
    const route = readFileSync(join(root, 'server/api/admin/organizations/[id]/remove-application.post.ts'), 'utf8')
    expect(route).toMatch(/requireSysAdmin\(event\)[\s\S]*requireTwoStep\([\s\S]*removeApplicant\(/)
    const util = readFileSync(join(root, 'server/utils/removeApplicant.ts'), 'utf8')
    // Every refusal, then the stored copies, then the rows, in one locked transaction
    expect(util).toMatch(/transaction\(look\)[\s\S]*\.transaction\([\s\S]*const now = await look\(tx\)\s+if \('no' in now\) return now/)
    expect(util).toMatch(/const look = async \(tx: Tx\)[\s\S]*\.for\('update'\)[\s\S]*isPlatform \|\| org\.isHost \|\| org\.isPartner[\s\S]*'waiting'[\s\S]*'address_mismatch'[\s\S]*heldBy\(tx, 'organization', orgId, [\s\S]*store\.delete\(f\.path\)[\s\S]*tx\.delete\(organization\)/)
    // Only what an applicant can have goes with it: anything else that points at the business refuses it
    // (a car owner's list, whose cars were never on sale: #1120)
    expect(util).toMatch(/organization: \['file', 'invitation', 'member', 'org_application', 'organiser_profile', 'session', 'vehicle', 'vehicle_paper'\],\s*user: \['account', 'member', 'session', 'two_factor'\]/)
    // A tour organiser taken on (#1071, D459): paused first, with nobody on a trip still to come, and their plans let go of only after every refusal
    expect(util).toMatch(/const organiser = a\?\.kind === 'organiser' && a\.status === 'approved'\s+if \(org\.isPlatform \|\| org\.isHost \|\| org\.isPartner \|\| \(a\?\.status === 'approved' && !organiser\)\) return/)
    expect(util).toMatch(/if \(organiser && !page\?\.pausedAt\) return[\s\S]*if \(trips\.toCome\) return[\s\S]*heldBy\(tx, 'organization', orgId, [\s\S]*forgetAlbumPeople\(first\.trips\.members[\s\S]*const now = await look\(tx\)[\s\S]*await leavePlans\(tx, trips, org\.name\)[\s\S]*store\.delete\(f\.path\)/)
    // The audit row stands or falls with it
    expect(util).toMatch(/trace\(\{ action: 'application\.removed', userId: by,.*\}, tx\)/)
  })
})

describe('the event log is kept as it was written (#1035, D425)', () => {
  const files = serverFiles()
  const sql = (dir => readdirSync(dir).filter(f => f.endsWith('.sql')).map(f => ({ file: f, text: readFileSync(join(dir, f), 'utf8') })))(join(root, 'supabase/migrations'))

  it('the database refuses a change or a delete, and only trims what the law no longer asks for', () => {
    const [made] = sql.filter(f => f.text.includes('TRIGGER "activity_event_kept"'))
    expect(made!.text).toMatch(/BEFORE INSERT OR UPDATE OR DELETE ON "activity_event" FOR EACH ROW/)
    expect(made!.text).toMatch(/TG_OP = 'DELETE' AND current_setting\('activity\.retention', true\) = 'on'\s+AND OLD\.written_at < now\(\) - \(CASE OLD\.kind WHEN 'money' THEN interval '6 years'/)
    expect(made!.text).toMatch(/BEFORE UPDATE OR DELETE ON "activity_digest"/)
    expect(made!.text).toMatch(/GRANT SELECT, INSERT, DELETE ON "activity_event" TO postgres/)
    // No later migration takes the guard away
    const after = sql.slice(sql.indexOf(made!) + 1)
    expect(after.filter(f => /activity_event_kept|activity_digest_kept|(?:GRANT|REVOKE)[^;]*"?activity_(?:event|digest)"?/i.test(f.text)).map(f => f.file)).toEqual([])
    expect(after.filter(f => /session_replication_role|disable\s+trigger/i.test(f.text)).map(f => f.file)).toEqual([])
    // Nor changes what a seal is over: a column may be added empty, never with a value, filled, retyped or dropped
    const touches = after.flatMap(f => f.text.split(';').filter(x => /ALTER TABLE "?activity_event"?|UPDATE "?activity_event"?/i.test(x)).map(x => ({ file: f.file, x })))
    expect(touches.filter(t => !/ADD COLUMN "\w+" \w[\w ]*$/.test(t.x.trim()) || /default|not null/i.test(t.x)).map(t => t.file)).toEqual([])
  })

  it('one place says the word that lets a row go, and nothing switches a trigger off', () => {
    expect(files.filter(f => /activity\.retention/.test(f.text)).map(f => f.file)).toEqual(['layers/activity/server/utils/activityLog.ts'])
    expect(files.filter(f => /session_replication_role|disable\s+trigger/i.test(f.text)).map(f => f.file)).toEqual([])
    const log = files.find(f => f.file === 'layers/activity/server/utils/activityLog.ts')!.text
    // A day goes only when it is what its digest says, in the same transaction
    expect(log).toMatch(/if \(!same\(sealed, t\)\) return t[\s\S]*set_config\('activity\.retention', 'on', true\)[\s\S]*tx\.delete\(activityEvent\)/)
  })
})

describe('gift cards are money (#62, D170)', () => {
  const serverFiles = () => {
    const out: string[] = []
    const walk = (dir: string) => {
      let names: string[]
      try { names = readdirSync(dir) } catch { return }
      for (const n of names) {
        const p = join(dir, n)
        if (statSync(p).isDirectory()) { if (n !== 'node_modules') walk(p) }
        else if (/\.ts$/.test(n)) out.push(p)
      }
    }
    walk(join(root, 'server'))
    for (const l of readdirSync(join(root, 'layers'))) walk(join(root, 'layers', l, 'server'))
    return out
  }
  // The files that may change money held on cards, and how: keep in step with docs/code/45-gift-cards-and-codes.md
  const LEDGER = 'layers/booking/server/utils/giftCardLedger.ts'

  it('only the ledger changes a card\'s balance', () => {
    const writes = /update\(giftCard\)[\s\S]{0,200}?balancePesewas|update gift_card set[^`]*balance_pesewas/
    const offenders = serverFiles().map(f => relative(root, f)).filter(f => f !== LEDGER && writes.test(readFileSync(join(root, f), 'utf8')))
    expect(offenders).toEqual([])
    expect(readFileSync(join(root, LEDGER), 'utf8')).toMatch(/export async function moveBalance/)
  })

  it('a card is issued (made active with a code) only in settleGiftPurchase, which the payments job calls after Paystack verified it', () => {
    const issues = /status: 'active', issuedAt|kind: 'issue'/
    const where = serverFiles().map(f => relative(root, f)).filter(f => f !== LEDGER && issues.test(readFileSync(join(root, f), 'utf8')))
    // giftCards.ts issues bought cards on a verified payment; referrals.ts issues referral rewards, which no one pays for
    expect(where.sort()).toEqual(['layers/booking/server/utils/giftCards.ts', 'layers/booking/server/utils/referrals.ts'])
    const settle = readFileSync(join(root, 'layers/booking/server/utils/settleCharge.ts'), 'utf8')
    expect(settle).toMatch(/startsWith\('GC-'\) \? await settleGiftPurchase\(e\.reference, verified\)/)
  })

  it('every admin gift card, affiliate and settings change needs two-step sign-in', () => {
    const dir = join(root, 'layers/booking/server/api/admin')
    const changes = serverFiles().map(f => relative(root, f)).filter(f => f.startsWith(relative(root, dir)) && /\/(gift-cards|affiliates|codes|offer-codes)\//.test(f) && /\.(post|put|patch|delete)\.ts$/.test(f))
    expect(changes.length).toBeGreaterThanOrEqual(5)
    for (const f of changes) expect(readFileSync(join(root, f), 'utf8'), f).toMatch(/await requireMoneyAdmin\(event\)/)
  })

  it('a change to the taxes needs two-step sign-in, and the tax files are money (#549, D215, D216)', () => {
    const dir = join(root, 'layers/catalogue/server/api/admin/taxes')
    const changes = serverFiles().map(f => relative(root, f)).filter(f => f.startsWith(relative(root, dir)) && /\.(post|put|patch|delete)\.ts$/.test(f))
    expect(changes.length).toBeGreaterThanOrEqual(1)
    for (const f of changes) expect(readFileSync(join(root, f), 'utf8'), f).toMatch(/await requireMoneyAdmin\(event\)/)
    const money = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Money moving')!
    for (const f of ['layers/catalogue/shared/utils/tax.ts', 'layers/catalogue/server/utils/taxSettings.ts', 'layers/catalogue/server/api/admin/taxes/index.put.ts', 'layers/booking/server/utils/bookingTaxes.ts']) {
      expect(money.paths.some(r => r.test(f)), f).toBe(true)
    }
  })
})

describe('guests\' photos (#133, D208, D210, D211)', () => {
  const files = serverFiles()
  const albumRoutes = files.filter(f => f.file.startsWith('layers/memories/server/api/memories/'))

  it('only destroyMemory() deletes an album item, and it deletes both stored copies before the row', () => {
    const deletes = files.filter(f => /\.delete\(\s*memoryItem\s*\)|delete\s+from\s+"?memory_item"?/i.test(f.text)).map(f => f.file)
    expect(deletes).toEqual(['layers/memories/server/utils/destroyMemory.ts'])
    const d = readFileSync(join(root, 'layers/memories/server/utils/destroyMemory.ts'), 'utf8')
    expect(d.indexOf('storage.delete(item.objectKey)')).toBeGreaterThan(0)
    expect(d.indexOf('storage.delete(item.smallKey)')).toBeLessThan(d.indexOf('.delete(memoryItem)'))
    expect(d).toMatch(/if \(!mayDestroy\(item, by\)\) throw/)
    // No foreign key takes an item's row away without its stored copies
    const fks = getTableConfig(schema.memoryItem).foreignKeys.map(fk => fk.onDelete)
    expect(fks.filter(x => x === 'cascade')).toEqual([])
  })

  it('no route reads an album without the album key: every album route but the key\'s own starts with requireAlbum()', () => {
    expect(albumRoutes.length).toBeGreaterThanOrEqual(7)
    for (const f of albumRoutes.filter(r => !r.file.endsWith('/key.post.ts'))) {
      const body = f.text.slice(f.text.indexOf('defineEventHandler'))
      expect(body, f.file).toMatch(/^defineEventHandler\(async \(event\) => \{\n(?: {2}if \(!allowRequest[^\n]*\n[^\n]*\n {2}\}\n)? {2}const a = await requireAlbum\(event(?:, \{ write: true \})?\)/)
      // A change needs the key in the header, never the cookie alone
      if (/\.(post|delete)\.ts$/.test(f.file)) expect(body, f.file).toContain('requireAlbum(event, { write: true })')
    }
    // ...and requireAlbum() itself reads the cookie only when it isn't a change (D241)
    expect(readFileSync(join(root, 'layers/memories/server/utils/memoryData.ts'), 'utf8')).toMatch(/const key = keyOf\(event, \{ cookie: !opts\.write \}\)\n {2}if \(!key\) throw albumNoKey\(\)/)
    // The key's own route needs the group's token (or an album key) before it issues anything
    const key = readFileSync(join(root, 'layers/memories/server/api/memories/[code]/key.post.ts'), 'utf8')
    expect(key).toMatch(/const gm = await memberOf\(event, g\.id\)\n {2}if \(!gm\) throw albumNoKey\(\)/)
  })

  const LOOKS_FILE = 'layers/activity/server/utils/looks.ts'
  it('no route outside the album and the sys-admin\'s abuse and job routes touches album items; nothing reads them for marketing', () => {
    const readers = files.filter(f => /\bmemoryItem\b|memory_item/.test(f.text)).map(f => f.file).filter(f => !f.startsWith('layers/memories/') && f !== 'server/database/schema/memories.ts' && f !== LOOKS_FILE)
    // Who opened an allowed photo (#1101): named by its id for the event, never read
    expect(files.find(f => f.file === LOOKS_FILE)!.text.match(/[^\n]*(?:memoryItem|memory_item)[^\n]*/g)).toEqual([expect.stringContaining("content-queue\\/photos\\/([^/]+)$/, again: true, event: m => ({ action: 'memory.photo_opened', subject: { type: 'memory_item', id: m[1]! } })")])
    // A guest's copy counts what they added and names the trip (B6), never an item's content
    expect(readers).toEqual(['layers/booking/server/utils/guestData.ts'])
    expect(readFileSync(join(root, readers[0]!), 'utf8').match(/memory_item[^\n]*/g)).toEqual(['memory_item i where i.member_id = ${memoryMember.id})`,'])
    const admin = files.filter(f => f.file.startsWith('layers/memories/server/api/admin/memories/'))
    expect(admin.length).toBe(2)
    for (const f of admin) expect(f.text, f.file).toMatch(/await requireFileAdmin\(event, \{ twoStep: true \}\)/)
  })

  it('the content queue (#1101, D512) reads an album photo in one file, only one whose adder allowed it, and asks again on every read', () => {
    const queue = files.filter(f => /^layers\/memories\/server\/.*content-?queue/i.test(f.file))
    // Nothing else in the admin routes of this layer: a new way in is a line here, read by Josh
    expect(files.filter(f => f.file.startsWith('layers/memories/server/api/admin/')).map(f => f.file.split('/')[5])).toEqual(expect.arrayContaining(['memories', 'content-queue']))
    expect(new Set(files.filter(f => f.file.startsWith('layers/memories/server/api/admin/')).map(f => f.file.split('/')[5]))).toEqual(new Set(['memories', 'content-queue']))
    // The bytes: only the photos' own file reaches the album's store or an item's keys
    expect(queue.filter(f => /objectKey|smallKey|memoryStorage/.test(f.text)).map(f => f.file)).toEqual(expect.arrayContaining(['layers/memories/server/utils/contentQueuePhotos.ts']))
    expect(queue.filter(f => /memoryStorage|\bobjectKey\b/.test(f.text)).map(f => f.file)).toEqual(['layers/memories/server/utils/contentQueuePhotos.ts'])
    const p = queue.find(f => f.file.endsWith('/contentQueuePhotos.ts'))!.text
    // Both ways of reading ask for the permission in the query, then for every other reason
    expect(p.match(/isNotNull\(memoryItem\.publicOkAt\)/g)).toHaveLength(2)
    expect(p.match(/allowed\(\)\./g)).toHaveLength(2)
    expect(p).toMatch(/const why = await whyNot\(photo, afterDays\)\n {2}return why \? \{ why \} : \{ photo \}/)
    // It gives bytes to nobody but through photoNow(), and copies none
    const q = queue.find(f => f.file.endsWith('/contentQueue.ts'))!.text
    const bytes = q.slice(q.indexOf('export async function photoToSee'), q.indexOf('/* ---------- The page'))
    expect(bytes.indexOf('await photoNow(id)')).toBeGreaterThan(0)
    expect(bytes.indexOf('await photoNow(id)')).toBeLessThan(bytes.indexOf('await photoBytes('))
    const down = q.slice(q.indexOf('export async function pictureToDownload'), q.indexOf('/** An allowed photo, for the person'))
    for (const [first, then] of [['await rulesOn()', "d.status !== 'ready'"], ["d.status !== 'ready'", 'await sourceOf('], ['await sourceOf(', 'await photoBytes(']] as const) expect([first, down.indexOf(first) >= 0 && down.indexOf(first) < down.indexOf(then)]).toEqual([first, true])
    for (const f of queue) expect(f.text, f.file).not.toMatch(/\.upload\(|destroyMemory|sendSms|sendWhatsApp|sendPush|notifyGuest|emails\.send|\bfetch\(|\$fetch/)
    // Every route but the list needs two-step sign-in
    const routes = queue.filter(f => f.file.includes('/api/admin/content-queue/'))
    expect(routes.length).toBe(10)
    for (const f of routes) expect(f.text, f.file).toMatch(f.file.endsWith('content-queue/index.get.ts') ? /const me = await requireSysAdmin\(event\)/ : /await requireFileAdmin\(event, \{ twoStep: true \}\)/)
  })

  it('a partner takes its own approved launch kit and nobody else\'s, and never a guest\'s photo (#1364)', () => {
    const routes = files.filter(f => f.file.startsWith('layers/memories/server/api/partner/') && !f.file.includes('/photo-sets'))
    expect(routes.map(f => f.file).sort()).toEqual(['layers/memories/server/api/partner/[slug]/launch-kit/index.get.ts', 'layers/memories/server/api/partner/[slug]/launch-kit/picture.get.ts'])
    // The organisation is the one in the address, held to its own owners and admins, and nothing else a request says is read
    for (const f of routes) {
      expect(f.text, f.file).toMatch(/const \{ org(?:, user)? \} = await requirePartnerAccess\(event, \{ answer: true \}\)/)
      expect(f.text, f.file).toMatch(/partnerKit(?:Picture)?\(org\.id/)
      expect(f.text, f.file).not.toMatch(/getQuery|readBody|getRouterParam/)
    }
    const kit = files.find(f => f.file === 'layers/memories/server/utils/contentQueuePartner.ts')!.text
    expect(kit.match(/\.from\(contentItem\)/g)).toHaveLength(1)
    expect(kit).toContain("eq(contentItem.kind, 'kit'), eq(contentItem.partnerOrganizationId, partnerId), eq(contentItem.status, 'ready')")
    for (const [first, then] of [["rules.switch !== 'on'", '.from(contentItem)'], ['.from(contentItem)', 'await sourceOf(d, rules)'], ['await kitOf(partnerId)', 'kitBytes(']] as const) expect([first, kit.indexOf(first) >= 0 && kit.indexOf(first) < kit.lastIndexOf(then)]).toEqual([first, true])
    expect(kit).not.toMatch(/contentQueuePhotos|photoBytes|\.(?:update|insert|delete)\(/)
  })

  it('only whoever added a photo allows it, to the words they read; a take-back and anyone\'s Not in our story stop it (#1101, D512)', () => {
    const act = readFileSync(join(root, 'layers/memories/server/api/memories/[code]/act.post.ts'), 'utf8')
    // The permission is set in one place in the whole server
    expect(files.filter(f => /publicOkAt: new Date\(\)|public_ok_at\s*=/.test(f.text)).map(f => f.file)).toEqual(['layers/memories/server/api/memories/[code]/act.post.ts'])
    const allow = act.slice(act.indexOf("what === 'allow'"), act.indexOf("what === 'take_back'"))
    expect(allow).toMatch(/if \(item\.memberId !== a\.me\.id\) throw createError\(\{ statusCode: 403/)
    expect(allow.indexOf('item.memberId !== a.me.id')).toBeLessThan(allow.indexOf('publicOkAt: new Date()'))
    expect(allow).toMatch(/body\?\.words !== PHOTO_USE_VERSION \|\| typeof body\.ai !== 'boolean'/)
    for (const part of [act.slice(act.indexOf("what === 'hide'"), act.indexOf("what === 'unhide'")), act.slice(act.indexOf("what === 'take_back'"))]) {
      expect(part).toMatch(/publicOkAt: null/)
      expect(part).toMatch(/await stopContentFor\(item\.id\)/)
    }
  })

  it('the content queue is ready only through an approval, and what it writes is never published by the app (#1101, D513)', () => {
    const ready = files.filter(f => /update\(contentItem\)\.set\(\{[^}]*status: 'ready'/.test(f.text)).map(f => f.file)
    expect(ready).toEqual(['layers/memories/server/utils/contentQueueApproval.ts'])
    // An approval is kept, shown and emailed: it holds the words' fingerprint, never the words nor what is in the picture
    expect(readFileSync(join(root, 'layers/memories/server/utils/contentQueue.ts'), 'utf8')).toMatch(/input: \{ item: d\.id, version: d\.version, words: wordsPrint\(d, d\.words\) \}/)
    const a = readFileSync(join(root, ready[0]!), 'utf8')
    expect(a).toMatch(/door: 'publish'/)
    expect(a).toMatch(/eq\(contentItem\.status, 'written'\), eq\(contentItem\.version, version\), eq\(contentItem\.approvalId, a\.id\)/)
    // No public page, API or feed reads the queue
    expect(files.filter(f => /\bcontentItem\b|content_item/.test(f.text)).map(f => f.file).filter(f => !f.startsWith('layers/memories/server/utils/contentQueue') && f !== 'server/database/schema/memories.ts')).toEqual([])
  })

  it('the guest of honour\'s invite (D258): only an organiser makes one; only a tap spends it, once, with the key in the same transaction', () => {
    const make = readFileSync(join(root, 'layers/memories/server/api/memories/[code]/invite.post.ts'), 'utf8')
    expect(make).toMatch(/if \(a\.me\.role !== 'organiser'\) throw createError\(\{ statusCode: 403/)
    expect(make).toMatch(/tokenHash: hashInviteToken\(token\)/)
    const inv = readFileSync(join(root, 'layers/memories/server/utils/memoryInvite.ts'), 'utf8')
    const peek = inv.slice(inv.indexOf('export async function peekInvite'), inv.indexOf('export async function redeemInvite'))
    const redeem = inv.slice(inv.indexOf('export async function redeemInvite'))
    // Reading the invite (its page, a chat app's preview) changes nothing
    expect(peek).not.toMatch(/\.(update|insert|delete)\(/)
    // Spent only if unused and in date, and the key is issued in that same transaction, after the claim
    expect(redeem).toMatch(/await db\.transaction\(async \(tx\) => \{\n {4}const \[inv\] = await tx\.update\(memoryInvite\)\.set\(\{ usedAt: new Date\(\) \}\)\n\s+\.where\(and\(eq\(memoryInvite\.tokenHash, hashInviteToken\(token\)\), isNull\(memoryInvite\.usedAt\), gt\(memoryInvite\.expiresAt, new Date\(\)\)\)\)/)
    expect(redeem.indexOf('tx.update(memoryInvite)')).toBeLessThan(redeem.indexOf('addPhoneKey('))
    const routes = files.filter(f => f.file.startsWith('layers/memories/server/api/album-invites/'))
    expect(routes.map(f => f.file).sort()).toEqual(['layers/memories/server/api/album-invites/[token].get.ts', 'layers/memories/server/api/album-invites/[token].post.ts'])
    for (const f of routes) expect(f.text, f.file).toMatch(f.file.endsWith('.get.ts') ? /defineEventHandler\(event => peekInvite\(event\)\)/ : /defineEventHandler\(event => redeemInvite\(event\)\)/)
  })

  it('forgetting a guest destroys their album items only through destroyMemory(), before anything else is forgotten (D259)', () => {
    const f = readFileSync(join(root, 'layers/memories/server/utils/memoryForget.ts'), 'utf8')
    expect(f).toMatch(/for \(const it of items\) await destroyMemory\(it, \{ forgotten: by\.userId \}, storage!\)/)
    expect(f.indexOf('destroyMemory(it')).toBeLessThan(f.indexOf('.delete(memoryMember)'))
    const g = readFileSync(join(root, 'layers/booking/server/utils/guestData.ts'), 'utf8')
    expect(g.indexOf('await forgetAlbumPeople(')).toBeGreaterThan(g.indexOf('What matches changed since you looked'))
    expect(g.indexOf('await forgetAlbumPeople(')).toBeLessThan(g.indexOf('await anonymise(m,'))
  })

  it('the photographer\'s routes (#587): the partner\'s own people first, only its own items, taken back only through destroyMemory()', () => {
    const routes = files.filter(f => f.file.startsWith('layers/memories/server/api/partner/[slug]/photo-sets'))
    expect(routes.length).toBe(5)
    for (const f of routes) {
      const body = f.text.slice(f.text.indexOf('defineEventHandler'))
      expect(body, f.file).toMatch(/^defineEventHandler\(async \(event\) => \{\n {2}const (access|\{ access(, set)?, groupId \}) = await require(Photographer|PhotoSet)\(event(, \{ write: true \})?\)/)
      if (/\.(post|delete)\.ts$/.test(f.file)) expect(body, f.file).toContain('{ write: true }')
    }
    const p = readFileSync(join(root, 'layers/memories/server/utils/memoryPartner.ts'), 'utf8')
    expect(p).toMatch(/if \(!access\.role\) throw createError\(\{ statusCode: 403/)
    expect(p).toMatch(/eq\(memoryItem\.supplierOrganizationId, partnerId\)\)\)\.limit\(1\)/)
    const del = routes.find(f => f.file.endsWith('[id].delete.ts'))!
    expect(del.text).toMatch(/await destroyMemory\(item, \{ partner: access\.org\.id, user: access\.user\.id \}/)
  })

  it('the anniversary note goes through sendPush, which asks the outbox', () => {
    const r = readFileSync(join(root, 'layers/memories/server/utils/memoryRetention.ts'), 'utf8')
    expect(r).toMatch(/await sendPush\(\{ endpoint: r\.endpoint, p256dh: r\.p256dh, auth: r\.auth \}, msg, \{ email: null, phone: null, allowlisted: r\.allowlisted \}\)/)
    expect(r.indexOf('set({ sentAt: now })')).toBeLessThan(r.indexOf('await sendPush('))
  })

  it('the album\'s files are a door', () => {
    const photos = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Sharing guests\' photos publicly')!
    for (const f of ['layers/memories/server/utils/destroyMemory.ts', 'layers/memories/server/utils/memoryRetention.ts', 'layers/memories/server/api/admin/memories/remove.post.ts', 'layers/memories/server/api/admin/memories/run.post.ts', 'layers/memories/server/api/memories/[code]/act.post.ts', 'layers/memories/server/utils/contentQueuePhotos.ts', 'layers/memories/server/utils/contentQueueApproval.ts', 'layers/memories/shared/utils/contentQueue.ts', 'layers/memories/server/api/admin/content-queue/items/[id]/picture.get.ts']) expect(photos.paths.some(r => r.test(f)), f).toBe(true)
  })
})

describe('the guard knows what sends and what moves money (#715, #723)', () => {
  it('every function in server/utils that sends a message is one the docs guard labels', () => {
    const { lines } = (DOORS as Array<{ door: string, lines: RegExp }>).find(d => d.door === 'Messages to real people')!
    const senders = readdirSync(join(root, 'server/utils')).filter(f => f.endsWith('.ts')).flatMap(f =>
      readFileSync(join(root, 'server/utils', f), 'utf8').split(/^export async function /m).slice(1)
        .filter(fn => /\b(sendSms|sendWhatsApp|sendPush|sendTemplate|sendToPhone|coverBySms|sendEmail)\s?\(|emails\.send\(/.test(fn.split(/^\}/m)[0]!))
        .map(fn => /^\w+/.exec(fn)![0]))
    // If the scan finds none, it is broken, not the code
    expect(senders).toEqual(expect.arrayContaining(['sendTemplate', 'notifyGuest', 'coverBySms']))
    expect(senders.filter(n => !lines.test(`await ${n}(x)`)), 'add these to the messages door in scripts/pr-guard.mjs').toEqual([])
  })
  it('a tour organiser\'s share is money, and is earned only while their page is open (#992, D429)', () => {
    const { paths } = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Money moving')!
    expect(paths.some(r => r.test('layers/organisers/server/utils/organiserShare.ts'))).toBe(true)
    const share = readFileSync(join(root, 'layers/organisers/server/utils/organiserShare.ts'), 'utf8')
    expect(share).toMatch(/if \(!o \|\| !isLive\(o, on\)\) return null/)
    expect(share).toMatch(/return row && \(row\.shareValue \?\? rules\.shareBp\) > 0 \? row\.id : null/)
    // Their own only: who it is comes from the session, never the request
    for (const f of ['earnings', 'statement']) expect(readFileSync(join(root, `layers/organisers/server/api/organiser/${f}.get.ts`), 'utf8'), f).toMatch(/organiserOf\(/)
  })
  it('in-stay orders, their refunds and cancelling a booking are money', () => {
    const { paths } = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Money moving')!
    for (const f of ['inStayOrders', 'inStayHost', 'cancelBooking']) expect(paths.some(r => r.test(`layers/booking/server/utils/${f}.ts`)), f).toBe(true)
  })
})

describe('what the app may do by itself (#1089, D449)', () => {
  const dir = join(root, 'layers/rules/server/playbooks')
  const actions = readFileSync(join(dir, 'actions.ts'), 'utf8')
  /**
   * All that actions.ts may use from other files, each read and found to open
   * no door: nothing here moves money, deletes, publishes, or writes to anybody new.
   * The trip days' chasers (#1112) do write: to who is on the stop already and
   * to 82Brands' own people on duty, which "trip days write only to…" below proves.
   * Come-back messages (#1099) go to guests who agreed to offers, once a year a rule, the first of each rule only
   * under a yes: "come-back messages…" below proves it.
   * `setCreditTerms` changes what may be owed next, never what is; giving it
   * back is an undo, by a sys-admin with two-step sign-in. One more function is
   * a line here, read by Josh; one behind a door goes with `door` set, and its
   * action is then only ever level 3
   */
  const MAY_USE: Record<string, string[]> = {
    'drizzle-orm': ['and', 'desc', 'eq', 'ne'],
    '~~/server/database/schema': ['approval', 'corporateAccount', 'organization', 'ruleRun'],
    '~~/server/utils/db-admin': ['getAdminDB'],
    '../../../catalogue/server/utils/instantPause': ['instantIsPaused', 'instantProducts', 'pauseInstant', 'resumeInstant'],
    '../../../booking/server/utils/credit': ['creditOf', 'setCreditTerms'],
    '../../../tripdays/server/utils/chasers': ['callAbout', 'callReady', 'chaseNow', 'chaseReady', 'stopCalling', 'stopName', 'tellHost', 'tellHostReady'],
    // A call goes to 82Brands' own people on the roster, about an incident by its booking's code (#1113)
    '../../../tripdays/server/utils/incidentCalls': ['callAboutIncident', 'incidentCallReady', 'incidentName', 'stopCallingAboutIncident'],
    // At Meta, only the ad set named for that campaign in our own ad account, and only on or off (#1097, D502). Its undo
    // spends again: a sys-admin's, with two-step sign-in. "only the email driver…" above holds the adapter to that
    '../utils/channelCost': ['adsName', 'pauseAds', 'pauseAdsReady', 'resumeAds'],
    // Guests with a dated yes to offers, picked by the messaging layer; `comeBackFirstWaits` is what keeps each rule's first behind the door (#1099, D510)
    '../../../messaging/server/utils/comeBackSend': ['comeBackFirstWaits', 'comeBackReady', 'queueComeBacks', 'stopComeBacks'],
    './gate': ['mustBeApproved'],
    './registry': ['ActionKey', 'Door', 'Playbook']
  }
  const OWN = ['idIn', 'nameOf', 'alsoHeldBy', 'blockedByATask', 'dayOf', 'list', 'companyHost', 'cedis', 'claimedFor', 'perform', 'putBack']
  const WORDS = ['if', 'for', 'return', 'catch', 'async', 'await', 'function', 'switch', 'while', 'ready', 'act', 'undo', 'createError']
  /** What it uses that isn't listed: an import, one made as it runs, a request, SQL of its own, a function Nuxt would bring in by itself, a delete, or a write to a table that isn't the runs' */
  const notListed = (text: string) => [
    ...[...text.matchAll(/^import (?:type )?\{([^}]*)\} from '([^']+)'/gm)].flatMap(m => m[1]!.split(',').map(n => n.trim()).filter(n => !MAY_USE[m[2]!]?.includes(n)).map(n => `${n} from ${m[2]}`)),
    ...(text.match(/^import (?!(?:type )?\{)[^\n]*|\bimport\s*\(|\brequire\s*\(|\$?\bfetch\s*\(|\bsql\b|\.execute\s*\(|\.delete\s*\(|\.insert\s*\(|\.update\s*\((?!ruleRun\))/gm) ?? []),
    ...[...text.replace(/'[^'\n]*'/g, '\'\'').matchAll(/(?<![.\w$])([a-z]\w*)\s*\(/g)].map(m => m[1]!).filter(n => !WORDS.includes(n) && !OWN.includes(n) && !['import', 'require', 'fetch'].includes(n) && !Object.values(MAY_USE).flat().includes(n)).map(n => `${n}()`)
  ]

  it('an action uses only what is listed here, so none can open a door unnoticed', () => {
    const code = actions.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\\'/g, '')
      // A sentence in backticks keeps only what it works out
      .replace(/`[^`]*`/g, m => [...m.matchAll(/\$\{([^}]*)\}/g)].map(x => x[1]).join(';'))
    expect(notListed(code)).toEqual([])
    // Each way round it is seen
    const seen = (more: string) => notListed(`${code}\n${more}`)
    expect(seen(`import { refundIfOwed } from '../../../booking/server/utils/refundPayment'`)).toEqual(['refundIfOwed from ../../../booking/server/utils/refundPayment'])
    expect(seen(`import { confirmOnCredit } from '../../../booking/server/utils/credit'`)).toEqual(['confirmOnCredit from ../../../booking/server/utils/credit'])
    expect(seen('const x = await import(\'../../../booking/server/utils/refundPayment\')')).toEqual(['import('])
    expect(seen('await approvePayout(id)')).toEqual(['approvePayout()'])
    expect(seen('await getAdminDB().delete(ruleRun)')).toEqual(['.delete('])
    expect(seen('await getAdminDB().update(corporateAccount).set({})')).toEqual(['.update('])
    expect(seen('await $fetch(\'/api/payments/refunds\')')).toHaveLength(1)
  })

  it('money, a message to someone new, a delete and publishing are level 3, whatever the rule is set to', () => {
    expect(Object.keys(DOOR_WORDS).sort()).toEqual(['delete', 'money', 'new_contact', 'publish'])
    // What each action says it is behind today: none, since none uses anything that opens one
    expect([...actions.matchAll(/^ {4}door: (.+),$/gm)].map(m => m[1])).toEqual(ACTION_KEYS.map(() => 'null'))
    for (const door of Object.keys(DOOR_WORDS) as Array<keyof typeof DOOR_WORDS>) for (const level of [1, 2, 3] as const) expect(runLevel(level, door), `${door} at ${level}`).toBe(3)
    // The one place a run gets its level, from the action's own door
    const run = readFileSync(join(dir, 'run.ts'), 'utf8')
    expect(run).toMatch(/const level = on\[p\.id\] === 'on' \? runLevel\(Number\(limits\[p\.breach\] \?\? 0\) as RuleLevel, ACTIONS\[p\.action\]\.door\) : 0/)
  })

  it('perform() is the only way an action is done, and it refuses one behind a door without its approval', () => {
    for (const door of Object.keys(DOOR_WORDS) as Array<keyof typeof DOOR_WORDS>) {
      expect(() => mustBeApproved(door, null), door).toThrow()
      expect(() => mustBeApproved(door, 'an approval'), door).not.toThrow()
    }
    expect(() => mustBeApproved(null, null)).not.toThrow()
    const calls = serverFiles().filter(f => f.file.startsWith('layers/rules/')).flatMap(f => [...f.text.matchAll(/\.act\(/g)].map(() => f.file))
    // …and the inbox's own `kind.act()`, which reaches a playbook's action through perform()
    expect(calls.sort()).toEqual(['layers/rules/server/approvals/approvals.ts', 'layers/rules/server/playbooks/actions.ts'])
    expect(actions).toMatch(/export async function perform\([\s\S]*?\n {2}mustBeApproved\(a\.door, a\.door \? await claimedFor\(run\.id, approvalId\) : null\)\n {2}return a\.act\(run, by\)\n\}/)
    // And what is behind a door has no undo to be reached by
    expect(serverFiles().filter(f => f.file.startsWith('layers/rules/')).flatMap(f => [...f.text.matchAll(/\.undo\(/g)].map(() => f.file))).toEqual(['layers/rules/server/playbooks/actions.ts'])
    expect(actions).toMatch(/export async function putBack\([\s\S]*?if \(!a \|\| a\.door\) throw [^\n]*\n {2}return a\.undo\(run, by\)\n\}/)
  })

  it('a yes does what was shown, once, and money needs two people (#1090, D451)', () => {
    const at = (f: string) => readFileSync(join(root, 'layers/rules/server', f), 'utf8')
    // Two-step sign-in for a yes and a change, read from the database
    for (const f of ['approve', 'edit']) expect(at(`api/admin/approvals/[id]/${f}.post.ts`), f).toMatch(/const me = await requireMoneyAdmin\(event\)/)
    const inbox = at('approvals/approvals.ts')
    // In this order: still open, not their own money, still what it was; then, in one transaction, what it stands on held under its lock and one claim that asks for all of it again; and only then the act
    expect(inbox).toMatch(/export async function approve\([\s\S]*?await open\(id\)[\s\S]*?cannotApprove\([\s\S]*?if \(refused\) throw[\s\S]*?await unchanged\(a, seal\)[\s\S]*?if \(cant\) throw[\s\S]*?db\.transaction\(async \(tx\) => \{\n[^\n]*await kind\.hold\?\.\(tx, a, userId\)[^\n]*\n[^\n]*tx\.update\(approval\)\.set\(\{ status: 'doing'[^\n]*eq\(approval\.status, 'waiting'\), eq\(approval\.seal, seal\), gt\(approval\.expiresAt, sql`now\(\)`\)[^\n]*\n {4}if \(!mine\) throw[\s\S]*?kind\.act\(mine, userId, held\)/)
    expect(inbox.match(/\.act\(/g)).toHaveLength(1)
    // The kinds: everything they reach is on this list, whatever layer it is from. Money moves in one, which says it is money
    const kinds = at('approvals/kinds.ts').replace(/\/\*[\s\S]*?\*\//g, '')
    const reach = [...kinds.matchAll(/^import (?:type )?\{([^}]*)\} from '([^']*)'/gm)].filter(m => !/^(drizzle-orm|\.\/seal|~~\/server\/database\/schema)$|shared\//.test(m[2]!)).flatMap(m => m[1]!.split(',').map(n => n.trim()))
    expect(kinds.match(/^import /gm)!.length).toBe([...kinds.matchAll(/^import (?:type )?\{[^}]*\} from '[^']*'/gm)].length)
    expect(reach.sort()).toEqual(['ACTIONS', 'ACTION_KEYS', 'BookingError', 'carMoneyRefused', 'contentKind', 'getAdminDB', 'nameOf', 'playbook', 'prepareRefund', 'RefundUnclear', 'reviewReplyKind', 'rulesNow', 'salesDraftKind', 'sendRefund', 'approveRunFor', 'type ActionKey', 'type Door', 'type PreparedRefund'].sort())
    expect(kinds.match(/sendRefund\(/g)).toHaveLength(1)
    expect(kinds).toMatch(/const refund: Kind = \{\n {2}label: '[^']*',\n {2}door: 'money',[\s\S]*sendRefund\(held!\.prepared/)
    expect(kinds).toMatch(/door: ACTIONS\[key\]\.door,/)
    // A no to a smaller car's refund only tells the team (#1123)
    expect(readFileSync(join(root, 'layers/tripdays/server/utils/rideCarRead.ts'), 'utf8')).toMatch(/export async function carMoneyRefused\([^\n]*\n[^\n]*\.select\([^\n]*\n {2}if \(r\) await raiseAttention\([^\n]*\n\}/)
    // What was reserved is what was sealed, or the yes is given back
    expect(kinds).toMatch(/async hold\(tx, a, by\) \{\n[^\n]*reserve\(tx, a\.input,[^\n]*\n[^\n]*inOrder\(r\.now\) !== inOrder\(a\.now\)\) throw new ChangedSince\(\)/)
    // A sales draft (#1096, D472) is a message to someone, so only ever level 3; a yes marks it ready, and everything it reaches is on this list
    const sales = readFileSync(join(root, 'layers/pipeline/server/utils/salesDeskApproval.ts'), 'utf8')
    expect([...sales.matchAll(/^import \{([^}]*)\} from '([^']*)'/gm)].filter(m => !/^(drizzle-orm|~~\/server\/database\/schema)$|shared\//.test(m[2]!)).flatMap(m => m[1]!.split(',').map(n => n.trim())).sort()).toEqual(['getAdminDB', 'priceRequest', 'rulesNow', 'trace'])
    expect(sales).toMatch(/door: 'new_contact',/)
    // The content queue's (#1101, D513) is publishing, so only ever level 3 too; it marks words ready for a person to publish
    const content = readFileSync(join(root, 'layers/memories/server/utils/contentQueueApproval.ts'), 'utf8')
    expect([...content.matchAll(/^import \{([^}]*)\} from '([^']*)'/gm)].filter(m => !/^(drizzle-orm|node:crypto|~~\/server\/database\/schema)$|shared\//.test(m[2]!)).flatMap(m => m[1]!.split(',').map(n => n.trim()).filter(n => !n.startsWith('type '))).sort()).toEqual(['getAdminDB', 'kitAsk', 'kitNow', 'namesOnTrip', 'photoAsk', 'photoNow', 'placeOfPhoto', 'rulesNow', 'trace'])
    expect(content).toMatch(/door: 'publish',/)
    // So is a reply to a guest (#1098, D492)
    const reply = readFileSync(join(root, 'layers/booking/server/utils/reviewReplyApproval.ts'), 'utf8')
    expect([...reply.matchAll(/^import \{([^}]*)\} from '([^']*)'/gm)].filter(m => !/^(drizzle-orm|~~\/server\/database\/schema)$|shared\//.test(m[2]!)).flatMap(m => m[1]!.split(',').map(n => n.trim())).sort()).toEqual(['afterRating', 'getAdminDB', 'repliesOn', 'ruleLimits', 'trace', 'unanswered'])
    expect(reply).toMatch(/door: 'new_contact',/)
    // Failed only when the refund's own row says so
    expect(kinds).toMatch(/out\?\.status === 'failed' \? [^\n]* : \{ status: 'unsure'/)
  })

  it('doing a task and undoing one need two-step sign-in: an undo can give a company its credit back (D254)', () => {
    for (const f of ['accept', 'undo']) expect(readFileSync(join(root, `layers/rules/server/api/admin/playbooks/runs/[id]/${f}.post.ts`), 'utf8'), f).toMatch(/const me = await requireMoneyAdmin\(event\)/)
  })

  it('the docs guard labels it', () => {
    const { paths } = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'The app acting by itself')!
    for (const f of ['layers/rules/server/playbooks/actions.ts', 'layers/rules/server/playbooks/registry.ts', 'layers/rules/server/api/admin/playbooks/runs/[id]/undo.post.ts', 'layers/rules/server/approvals/approvals.ts', 'layers/rules/server/api/admin/approvals/[id]/approve.post.ts', 'layers/catalogue/server/utils/instantPause.ts', 'layers/rules/server/utils/channelCost.ts', 'layers/rules/server/utils/channelCostMeta.ts']) expect(paths.some(r => r.test(f)), f).toBe(true)
  })
})

/**
 * Trip days (#1112, D474, D475). A chaser goes out by itself, so who may get
 * one is fixed in code: whoever runs that stop, that booking's own guest, and
 * 82Brands' own people on duty. Nothing a request, a partner or a playbook
 * says can name anybody else, or any words
 */
describe('a scout\'s report is told to our own people alone (#1108, D495, D496)', () => {
  const files = serverFiles().filter(f => /^layers\/field\/.*(?:fieldReport|checkIn|\/trip-days\/field\/|\/reports\/|\/check-ins\/)/.test(f.file))
  const text = (name: string) => files.find(f => f.file.endsWith(name))!.text

  it('one place writes, by email, to whoever has the kind and the attention addresses; a call is trip days\' own', () => {
    expect(files.length).toBeGreaterThan(12)
    const sends = files.flatMap(f => f.text.split('\n').filter(l => /\b(sendToPhone|sendTemplate|sendSms|sendWhatsApp|notifyGuest|oneEmail|alertTeam|tellTeam|emails\.send|emailAboutOrg|startCall)\(/.test(l) && !/^\s*(\*|\/\/|import )/.test(l)).map(l => `${f.file.split('/').pop()}: ${/\b(\w+)\((?=\{|s, to)/.exec(l)?.[1]}`))
    expect(sends.sort()).toEqual(['fieldReportCalls.ts: startCall', 'fieldReportCalls.ts: startCall', 'fieldReports.ts: oneEmail'])
    const code = text('utils/fieldReports.ts')
    // To an address of ours, each time: the kind's owner, by the server's own record
    expect([...code.matchAll(/await emailAbout\(r, ([^\n]+), (?:true|false)\)/g)].map(m => m[1])).toEqual(['to ? [to] : []', '[...new Set([...(owner ? [owner] : []), ...attentionRecipients()].map(e => e.toLowerCase()))]'])
    expect(code).toMatch(/const to = await ownerEmail\(kind\)/)
    expect(code).toMatch(/const owner = await ownerEmail\(r\.kind as ReportKind\)/)
  })

  it('no request says who hears of it', () => {
    for (const f of files.filter(f => f.file.includes('/server/api/'))) expect(f.text, f.file).not.toMatch(/\b(to|email|recipient|recipients)\s*:\s*z\./)
  })

  it('safety is duty\'s whatever is set, and closes only with what was done', () => {
    expect(text('utils/fieldReports.ts')).toMatch(/if \(kind === 'safety' \|\| \(r\.urgency === 'now' && await ownerOfKind\(kind\) === REPORT_DUTY\)\) return callAboutReport\(id\)/)
    expect(text('utils/fieldReports.ts')).toMatch(/const problem = closeProblem\(r\.kind as ReportKind, note\)\n {2}if \(problem\) throw refuse\(422, problem\)\n {2}await answerReport/)
  })

  it('what is deleted each night is places and words, never of somebody still out', () => {
    const tidy = text('utils/fieldReportPhotos.ts').split('export async function tidyFieldReports')[1]!
    expect(tidy).toContain('isNotNull(fieldCheckIn.outAt)')
    expect(tidy).not.toContain('.delete(')
  })
})

describe('trip days write only to who is already on the trip (#1112)', () => {
  const dir = join(root, 'layers/tripdays/server')
  const files = serverFiles().filter(f => f.file.startsWith('layers/tripdays/'))
  const read = (f: string) => readFileSync(join(dir, f), 'utf8')
  /** Every line that sends, in the layer's own code */
  const SENDS = /\b(sendToPhone|sendTemplate|sendSms|sendWhatsApp|notifyGuest|oneEmail|alertTeam|tellTeam|emails\.send|emailAboutOrg)\(/

  it('every send is one of these, and each says who by the server\'s own record', () => {
    const lines = files.flatMap(f => f.text.split('\n').filter(l => SENDS.test(l) && !/^\s*(\*|\/\/|import )/.test(l)).map(l => `${f.file.split('/').pop()}: ${SENDS.exec(l)![1]}`))
    expect(lines.sort()).toEqual(['chasers.ts: oneEmail', 'chasers.ts: oneEmail', 'chasers.ts: oneEmail', 'chasers.ts: sendToPhone', 'dutyCalls.ts: oneEmail', 'dutyCalls.ts: sendToPhone', 'dutyCalls.ts: tellTeam', 'incidents.ts: notifyGuest', 'rideCars.ts: emailAboutOrg', 'rideCars.ts: notifyGuest', 'tripDrivers.ts: emailAboutOrg', 'tripDrivers.ts: notifyGuest'])
    // Which car is coming (#1123): the booking's own guest is asked, and the owners of whoever sends the car hear the answer
    expect(read('utils/rideCars.ts')).toMatch(/contactEmail: b\.contactEmail, contactPhone: b\.contactPhone \}, payer: \{ isOrganiser: true, email: null, phone: null \}/)
    for (const f of ['utils/rideCars.ts', 'utils/tripDrivers.ts']) expect(read(f), f).toMatch(/emailAboutOrg\(await ownersAndAdmins\(s\.hasLogin \|\| s\.own \? s\.runById : s\.hostId\)/)
    // A partner: the number on its own page, its own owners, or the host's people who ring it
    const chasers = read('utils/chasers.ts')
    expect(chasers).toMatch(/sendToPhone\(target, s\.phone, /)
    expect([...chasers.matchAll(/oneEmail\(r, await ownerEmails\((s\.\w+)\)/g)].map(m => m[1]).sort()).toEqual(['s.hostId', 's.hostId', 's.runById'])
    expect(read('utils/dayStops.ts')).toMatch(/pp\.whatsapp_contact as phone/)
    // Whoever is on duty: the roster's row
    expect(read('utils/dutyCalls.ts')).toMatch(/const phone = await sendToPhone\(target, p\.phone, /)
    expect(read('utils/dutyCalls.ts')).toMatch(/oneEmail\(s, \[p\.email\], /)
    // A guest: the booking's own contact
    expect(read('utils/incidents.ts')).toMatch(/contactEmail: b\.contactEmail, contactPhone: b\.contactPhone \}, payer: \{ isOrganiser: true, email: null, phone: null \}/)
    expect(read('utils/incidents.ts')).toMatch(/from\(booking\)\.where\(eq\(booking\.id, i\.bookingId\)\)/)
    expect(read('utils/tripDrivers.ts')).toMatch(/contactEmail: b\.contactEmail, contactPhone: b\.contactPhone \}, payer: \{ isOrganiser: true, email: null, phone: null \}/)
  })

  it('no route takes a number, an address or words for a message, but a driver\'s own details, the roster\'s, and what whoever is on duty writes about an incident', () => {
    const takes = files.filter(f => f.file.includes('/server/api/')).filter(f => /\b(phone|email|to|text|message|words)\s*:\s*z\./.test(f.text)).map(f => f.file.replace('layers/tripdays/server/api/', ''))
    // A message takes words and never who they go to; a runbook's numbers are shown, and nothing is sent to them
    expect(takes.sort()).toEqual(['partner/[slug]/drivers/[id]/cars/index.put.ts', 'trip-days/incidents/[id]/message.post.ts', 'trip-days/roster/index.put.ts', 'trip-days/runbooks/[kind].put.ts'])
    expect(read('api/trip-days/incidents/[id]/message.post.ts')).toMatch(/z\.object\(\{ words: z\.string\(\)\.max\(1000\), key: z\.uuid\(\) \}\)/)
    expect(read('api/trip-days/runbooks/[kind].put.ts')).toMatch(/const me = await requireMoneyAdmin\(event\)/)
    expect(read('api/trip-days/roster/index.put.ts')).toMatch(/const me = await requireMoneyAdmin\(event\)/)
    expect(read('api/trip-days/roster/days/[date].put.ts')).toMatch(/const me = await requireMoneyAdmin\(event\)/)
    // Only 82Brands' own team can be put on it
    expect(read('utils/dutyRoster.ts')).toMatch(/if \(!who\) throw problem\(422, 'Only 82Brands\\' own team can be on duty/)
  })

  it('every route asks who it is first: duty\'s own, a partner\'s own stop, or a sys-admin', () => {
    const routes = files.filter(f => f.file.includes('/server/api/'))
    expect(routes.length).toBeGreaterThan(10)
    // A guest's one answer (#1123) comes with their own booking's signed link, and nothing else of it is read first
    const guests = routes.filter(f => f.file.includes('/api/bookings/'))
    expect(guests.map(f => f.file.split('/').pop())).toEqual(['ride-car.post.ts'])
    expect(guests[0]!.text).toMatch(/return answerCar\(await bookingByLink\(event, b\.data\.token\), b\.data\.id, b\.data\.yes\)/)
    for (const f of routes.filter(f => !guests.includes(f))) expect(f.text.split('defineEventHandler(async (event) => {\n')[1]?.split('\n')[0], f.file).toMatch(/await (requireDuty|requireMoneyAdmin|requirePickupAccess)\(event/)
  })

  it('a chaser stops when the answer is there, when its run is undone, and after as many as the settings say', () => {
    const c = read('utils/chasers.ts')
    // The next one asks whether its run still stands before anything else: undone, over, or its playbook off
    expect(c).toMatch(/return r && await runStands\(runId\) \? chaseNow\(/)
    expect(c).toMatch(/!r\.endedAt && \['acting', 'done'\]\.includes\(r\.status\) && \(!!r\.decidedBy \|\| \(await getRules\(PLAYBOOK_RULES, \{ fresh: true \}\)\)\.settings\[r\.playbook\] === 'on'\)/)
    const now = c.slice(c.indexOf('export async function chaseNow('), c.indexOf('/** The same job, when its time comes'))
    expect(now.indexOf('if (ready.nothing) return')).toBeGreaterThan(0)
    expect(now.indexOf('await ask(')).toBeGreaterThan(now.indexOf('if (ready.nothing) return'))
    expect(now.indexOf('await ask(')).toBeGreaterThan(now.indexOf('await nightLeft()'))
    expect(now).toMatch(/if \(n < chaseTimes\) await next\(/)
  })

  it('a business says the driver of its own pick-ups alone, or as the host of one whose partner has nobody here to', () => {
    const d = read('utils/tripDrivers.ts')
    expect(d).toContain('s.runById === orgId || (s.hostId === orgId && !s.hasLogin)')
    expect(d).toContain('(by.orgId && !entersDriver(s, by.orgId))')
    expect(read('api/partner/[slug]/drivers/[id].put.ts')).toMatch(/requirePickupAccess\(event, \{ write: true \}\)[\s\S]*orgId: access\.org\.id/)
  })

  it('a smaller car moves no money: its guest says yes, and the difference waits in the approvals inbox (#1123, D534)', () => {
    const code = read('utils/rideCars.ts')
    expect(code).not.toMatch(/\b(cancelBooking|moveBooking|prepareRefund|sendRefund|createRefund|paymentRefund|refundIfOwed)\b|(insert|update|delete)\((payment|booking)\)/)
    expect(code.match(/askAsPerson\(/g)).toHaveLength(1)
    // Asked for with what was worked out as the car was chosen, and only after the yes
    expect(code).toMatch(/if \(!found \|\| found\.r\.status !== 'chosen' \|\| !found\.r\.backPesewas \|\| !found\.r\.approvals\) return/)
    expect(code).toMatch(/if \(yes && r!\.backPesewas\) \{[\s\S]{0,200}await refundParts\(tx, b!, r!\.backPesewas, now\)/)
    // What the page says goes back is compared and never written
    expect(code.match(/input\.back/g)).toHaveLength(1)
    expect(code).toMatch(/if \(ask && input\.back !== c\.back\) throw/)
  })

  it('a number goes when somebody leaves the roster', () => {
    expect(read('utils/dutyRoster.ts').match(/endedAt: (at|new Date\(\)), phone: null/g)).toHaveLength(2)
  })

  it('an incident moves no money: what the terms give is done on the booking, and more is asked for in the approvals inbox (#1113, D477)', () => {
    const code = ['incidents', 'remedies', 'incidentCalls', 'runbookStore'].map(f => read(`utils/${f}.ts`)).join('\n')
    // The booking layer's own functions that only look, and the inbox's that only asks
    const used = [...code.matchAll(/^import \{([^}]*)\} from '\.\.\/\.\.\/\.\.\/(booking\/server|payments|rules\/server\/approvals)[^']*'/gm)].flatMap(m => m[1]!.split(',').map(x => x.trim()))
    expect(used.sort()).toEqual(['BookingError', 'askAsPerson', 'bookingToken', 'changeOffers', 'departuresWithRoom', 'leftForMany', 'linkKeep', 'moveRefusal', 'owedBackAlready', 'previewCancel'])
    expect(code).not.toMatch(/\b(cancelBooking|moveBooking|askChange|prepareRefund|sendRefund|createRefund|paymentRefund)\(|(insert|update|delete)\(payment|update\(booking\)/)
    // Asked for with an amount the booking still has, worked out here, whatever the request says
    expect(read('utils/incidents.ts')).toMatch(/select id from booking where id = [^\n]*for update[\s\S]{0,1600}const parts = await refundParts\(tx, b!, amountPesewas[\s\S]{0,1300}askAsPerson\('refund', p, /)
    expect(read('utils/remedies.ts')).toContain('if (amountPesewas > total) throw')
  })

  it('the docs guard labels the layer', () => {
    const { paths } = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Messages to real people')!
    for (const f of ['chasers', 'dutyCalls', 'dutyRoster', 'tripDrivers', 'followUps', 'incidents', 'incidentCalls', 'runbookStore']) expect(paths.some(r => r.test(`layers/tripdays/server/utils/${f}.ts`)), f).toBe(true)
  })
})

describe('the guide (#1128, D514, D516)', () => {
  const read = (f: string) => readFileSync(join(root, 'layers/field', f), 'utf8')
  it('ships off, and each public door asks before it opens', () => {
    expect(read('shared/utils/guideRules.ts')).toMatch(/defaults: \{ guide: 'off'/)
    const t = read('server/utils/guide.ts')
    for (const fn of ['guideArea', 'guideStory', 'guidePhoto']) expect(t.split(`export async function ${fn}(`)[1]!.split('\n')[1], fn).toBe('  if (!await guideOn()) return null')
    expect(t.split('export async function guideLinks(')[1]!.split('\n')[1]).toMatch(/^ {2}if \(!await guideOn\(\)\) return \{ areas: \[\], places: \[\] \}$/)
    const waits = read('server/utils/guideWaits.ts')
    expect(waits.split('export async function askToBeTold(')[1]!.split('\n')[1]).toContain('await guideOn()')
    expect(waits.split('export async function tellGuideOpenings(')[1]!.split('\n').slice(0, 4).join()).toContain('await guideOn() && !!useRuntimeConfig().public.bookingOpen')
  })
  it('publishing, and changing words guests can read, take two-step sign-in and a confirm; taking off takes neither', () => {
    expect(read('server/api/admin/guide/[id]/publish.post.ts')).toMatch(/confirm: z\.literal\(true\)[\s\S]*await requireMoneyAdmin\(event\)/)
    expect(read('server/api/admin/guide/[id]/words.put.ts')).toMatch(/if \(live\) \{\n {4}await requireMoneyAdmin\(event\)\n {4}if \(!input\.data\.confirm\) throw/)
    expect(read('server/api/admin/guide/[id]/off.post.ts')).toContain('await requireSysAdmin(event)')
  })
  it('only a person\'s own route puts a place up, and one file writes to people who wait, once each through the ledger', () => {
    const files = serverFiles()
    expect(files.filter(f => /\bpublishGuide\(/.test(f.text)).map(f => f.file).sort()).toEqual(['layers/field/server/api/admin/guide/[id]/publish.post.ts', 'layers/field/server/utils/guide.ts'])
    expect(files.filter(f => /\bguideWait\b/.test(f.text) && /notifyGuest|sendWhatsApp|sendToPhone|sendEmail/.test(f.text)).map(f => f.file)).toEqual(['layers/field/server/utils/guideWaits.ts'])
    const t = read('server/utils/guideWaits.ts')
    expect(t).toContain('ledger: logLedger(target)')
    expect(t).toContain("await toTell('guide_open', due, now)")
  })
})

describe('spotters\' tips (#1110, D507, D508)', () => {
  const read = (f: string) => readFileSync(join(root, 'layers/field', f), 'utf8')
  const files = serverFiles().filter(f => /^layers\/field\/.*(\/tip[^/]*\.ts|\/tips\/)/.test(f.file))
  const code = (f: { text: string }) => f.text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')

  it('ship off, and cash off besides; each door asks before it opens', () => {
    expect(read('shared/utils/tipRules.ts')).toMatch(/defaults: \{ tips: 'off',[^}]*cash: 'off'/)
    const off = /if \((?:\(await rulesNow\(TIP_RULES\)\)|rules)\.tips !== 'on'\) return/
    for (const [f, fn] of [['tipInbound', 'takeTip'], ['tipRewards', 'runTips'], ['tips', 'tellSpotter']]) {
      const body = read(`server/utils/${f}.ts`).split(`export async function ${fn}(`)[1]!.split('\n}\n')[0]!
      expect(body, fn).toMatch(off)
      // Before it writes, gives or sends anything
      const does = body.search(/\.(insert|update|transaction)\(|await (earn|give|tellNews|sendToPhone)\(/)
      expect(does, fn).toBeGreaterThan(body.search(off))
    }
    expect(read('server/utils/tipPayouts.ts').match(/\(await rulesNow\(TIP_RULES\)\)\.cash !== 'on'/g)).toHaveLength(2)
  })

  it('every send is one of these, to the number the tip came from', () => {
    const SENDS = /\b(sendToPhone|sendTemplate|sendSms|sendWhatsApp|notifyGuest|oneEmail|alertTeam|tellTeam|emails\.send|emailAboutOrg|sendCard)\(/
    const lines = files.flatMap(f => code(f).split('\n').filter(l => SENDS.test(l) && !/^import /.test(l)).map(l => `${f.file.split('/').pop()}: ${SENDS.exec(l)![1]}`))
    expect(lines.sort()).toEqual(['tipInbound.ts: sendWhatsApp', 'tipLate.ts: sendToPhone', 'tipRewards.ts: sendCard', 'tips.ts: sendToPhone'])
    expect(read('server/utils/tipInbound.ts')).toContain('sendWhatsApp(chat.contact, r, ')
    expect(read('server/utils/tipRewards.ts')).toMatch(/const sendTo = w\.contact\?\.startsWith\('\+'\) \? w\.contact : null/)
    const tell = read('server/utils/tips.ts').split('export async function tellSpotter(')[1]!.split('\n}\n')[0]!
    expect(tell).toMatch(/sendToPhone\(\{ [^\n]*kind: 'tip_news', [^\n]*? \}, t\.contact, /)
    expect(tell.indexOf('if (await hasStopped(t.contact)) return')).toBeGreaterThan(0)
    expect(tell.indexOf('sendToPhone(')).toBeGreaterThan(tell.indexOf('hasStopped('))
  })

  it('a late answer is said only once it is switched on, to the number the tips came from, never after a STOP, and once (#1375, D539)', () => {
    expect(read('shared/utils/tipRules.ts')).toMatch(/defaults: \{[^}]*late: 'off'/)
    const late = read('server/utils/tipLate.ts').split('export async function tellLate(')[1]!
    expect(late).toMatch(/^[^\n]*\n {2}const rules = await rulesNow\(TIP_RULES\)\n {2}if \(rules\.tips !== 'on' \|\| rules\.late !== 'on'\) return 0/)
    expect(late).toMatch(/if \(!contact \|\| !late\.length \|\| await hasStopped\(contact\)\) continue[\s\S]*sendToPhone\(\{ [^\n]*kind: 'tip_late', subject: `\$\{all\[0\]!\.id\}:late` \}, contact, /)
    expect(late).toContain('const contact = all[0]?.contact')
    // The text that covers one Meta couldn't deliver asks again: still waiting, and no STOP since
    const ledger = readFileSync(join(root, 'server/utils/messageLog.ts'), 'utf8')
    expect(ledger).toMatch(/row\.kind === 'tip_late'[\s\S]{0,400}t\.verdict is null/)
    // Nothing at all while Meta hasn't said yes to its words, and the days are the ones they were told
    expect(late.indexOf('sendToPhone(')).toBeGreaterThan(late.indexOf('(await templateStatuses())?.tip_late !== \'APPROVED\') return 0'))
    expect(late).toContain('(await templateStatuses())?.tip_late !== \'APPROVED\') return 0')
    expect(late).toContain('ruleLimitsOn(\'R24\', day)')
    expect(ledger).toMatch(/\[\.\.\.OPENING_KINDS, 'tip_news', 'tip_late'\]\.includes\(row\.kind\) && await hasStopped\(phone\)/)  // the guide's opening joined the list (#1128)
  })

  it('no route takes an amount but what a payout showed, nor a number or words to send', () => {
    const routes = files.filter(f => f.file.includes('/server/api/'))
    expect(routes.length).toBe(8)
    const bodies = routes.filter(f => /z\.object\(/.test(f.text)).map(f => [f.file.split('/admin/tips/')[1], [...f.text.split('const body = ')[1]!.split('.strict()')[0]!.matchAll(/(\w+): z\./g)].map(m => m[1])])
    expect(Object.fromEntries(bodies)).toEqual({ '[id]/answer.post.ts': ['verdict', 'category', 'into', 'spoke', 'name'], 'spotters/[id].put.ts': ['payeeId'], 'payouts/[id]/paid.post.ts': ['reference', 'expectPesewas'] })
    // Whatever can earn or pay asks for a sys-admin with two-step sign-in, and the rest for a sys-admin
    for (const f of routes) expect(f.text.split('defineEventHandler(async (event) => {\n')[1]!.split('\n')[0], f.file).toContain(f.text.includes('z.object(') ? 'await requireMoneyAdmin(event)' : 'await requireSysAdmin(event)')
  })

  it('a reward is the setting\'s amount, for a tip answered new, once for each thing, and is given under one lock', () => {
    const r = read('server/utils/tipRewards.ts')
    // Either of the table's two rules stops a second one: once for the tip, once for what it is about
    expect(r).toMatch(/insert\(tipReward\)\.values\(\{[^}]*about, amountPesewas \}\)\.onConflictDoNothing\(\)/)
    expect(r).toMatch(/const amountPesewas = amounts\[w\]/)
    expect(r).toMatch(/const \{ partnerPesewas \} = await rulesNow\(SCOUT_PAY_RULES\)\n {2}return \{ new: Number\(rules\.newPesewas\), live: Number\(rules\.livePesewas\), booked: Number\(rules\.bookedPesewas\), partner: Number\(partnerPesewas\) \}/)
    expect(r).toContain('await earn(org.id, await amountsNow(rules))')
    // Nobody forgotten is given anything, and nothing is sent after a STOP
    expect(r).toMatch(/eq\(tip\.verdict, 'new'\), isNull\(tipSpotter\.forgottenAt\)\)\)\.orderBy/)
    expect(r).toMatch(/!await hasStopped\(contact\)\) await sendCard\(id\)/)
    const give = r.split('async function give(')[1]!.split('\n}\n')[0]!
    expect(give).toMatch(/eq\(tipReward\.state, 'waiting'\), eq\(tip\.verdict, 'new'\)/)
    expect(give.indexOf('lockRewards(')).toBeGreaterThan(0)
    expect(give.indexOf('issueRewardCard(')).toBeGreaterThan(give.indexOf('shareTips('))
    const unique = getTableConfig(schema.tipReward).uniqueConstraints.map(u => u.columns.map(c => c.name).join())
    const indexes = getTableConfig(schema.tipReward).indexes.filter(i => i.config.unique).map(i => i.config.columns.map(c => (c as { name: string }).name).join())
    expect([...unique, ...indexes]).toEqual(expect.arrayContaining(['tip_id,what', 'about,what']))
    // A transfer is never made here: cash is paid by hand, and marked
    expect(files.map(code).join('\n')).not.toMatch(/usePayoutService|initiateTransfer|createRefund|payWithPaystack/)
  })

  it('the docs guard labels them', () => {
    const paths = (door: string) => (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === door)!.paths
    const labelled = (door: string, f: string) => paths(door).some(r => r.test(`layers/field/${f}`))
    for (const f of ['server/utils/tipRewards.ts', 'server/utils/tipPayouts.ts', 'server/utils/tips.ts', 'shared/utils/tipRules.ts', 'server/api/admin/tips/[id]/answer.post.ts', 'server/api/admin/tips/payouts/[id]/paid.post.ts', 'server/api/admin/tips/spotters/[id].put.ts']) expect(labelled('Money moving', f), f).toBe(true)
    for (const f of ['tips', 'tipInbound', 'tipLate']) expect(labelled('Messages to real people', `server/utils/${f}.ts`), f).toBe(true)
  })
})

describe('scouts\' pay (#1107, D503): money only a sys-admin moves', () => {
  const at = (f: string) => readFileSync(join(root, f), 'utf8')
  const pay = at('layers/field/server/utils/scoutPay.ts')
  const list = at('layers/booking/server/utils/payoutList.ts')
  const lines = list.slice(list.indexOf('async function addScoutPay('), list.indexOf('* An affiliate payout\'s earnings follow it'))

  it('is off until somebody switches it on, and then neither works anything out nor lists it', () => {
    expect(SCOUT_PAY_RULES.defaults.pay).toBe('off')
    expect(pay).toMatch(/export async function workOutScoutPay\([^\n]*\{\n[^\n]*seeOnSale[^\n]*\n {2}if \(!scoutPayEver\(eras\)\) return 0/)
    expect(lines).toMatch(/if \(!scoutPayEver\(o\.eras\)\) return none/)
  })

  it('works out every amount from the settings: no route takes one but to compare it, and nothing here pays', () => {
    const files = serverFiles().filter(f => /layers\/field\/server\/(utils\/scoutPay|api\/admin\/scout-pay)/.test(f.file))
    expect(files.length).toBeGreaterThan(5)
    expect(files.flatMap(f => [...f.text.matchAll(/(\w*[pP]esewas\w*)\s*:\s*z\./g)].map(m => m[1]))).toEqual(['expectPesewas'])
    expect(at('layers/field/server/utils/scoutPayChange.ts')).toMatch(/if \(fee\.amountPesewas !== given\.expectPesewas\) throw[\s\S]*amountPesewas: -fee\.amountPesewas/)
    for (const f of files) expect(f.text, f.file).not.toMatch(/disburse\(|sendPayout\(|markPaid\(|status: 'paid'|createRefund\(/)
  })

  it('is changed only by a sys-admin with two-step sign-in, asked first', () => {
    for (const f of ['lines/[id]/take-back.post.ts', 'lines/[id]/undo.post.ts', 'people/[id].put.ts']) expect(at(`layers/field/server/api/admin/scout-pay/${f}`).split('defineEventHandler(async (event) => {\n')[1]!.split('\n')[0], f).toBe('  const me = await requireMoneyAdmin(event)')
    expect(at('layers/field/server/api/admin/scout-pay/index.get.ts').split('defineEventHandler(async (event) => {\n')[1]!.split('\n')[0]).toBe('  await requireSysAdmin(event)')
  })

  it('is on the platform\'s own list, which opens to a sys-admin alone, and every payout route asks there', () => {
    expect(at('layers/booking/server/utils/payoutAccess.ts')).toMatch(/if \(access\.org\.isPlatform && !access\.org\.isHost && scouts\) return[^\n]*\n {2}return \{ \.\.\.await requireHostAccess\(event, opts\), scouts \}/)
    const routes = serverFiles().filter(f => /api\/host\/\[slug\]\/payouts\//.test(f.file) && !/recipients|account|shares/.test(f.file))
    expect(routes).toHaveLength(8)
    for (const f of routes) expect(f.text, f.file).toMatch(/requirePayoutAccess\(event/)
    // An affiliate's payout, and so a scout's, is marked paid by a sys-admin; Pay now and its code by one with two-step sign-in
    expect(at('layers/booking/server/api/host/[slug]/payouts/[id]/paid.post.ts')).toMatch(/if \(p\.affiliateId && !isSystemAdmin\(access\.user\.role\)\) throw/)
    for (const f of ['send', 'otp']) expect(at(`layers/booking/server/api/host/[slug]/payouts/[id]/${f}.post.ts`)).toMatch(/await requireMoneyAdmin\(event\)/)
    expect(list).toMatch(/export async function sendPayout\([^\n]*\n {2}const service = usePayoutService\(\)\n {2}if \(!service\.enabled\) throw/)
  })

  it('never changes a payout that was sent or paid: lines join one still to pay, under the list\'s lock', () => {
    expect(pay).toMatch(/update payout set withheld_pesewas = 0, amount_pesewas = [\s\S]{0,160}and status in \('owed', 'failed'\)/)
    expect(at('layers/field/server/utils/scoutPayChange.ts')).toMatch(/transaction\(async \(tx\) => \{[\s\S]{0,160}await lockPayoutList\(tx\)[\s\S]*inArray\(payout\.status, \['owed', 'failed'\]\), gte\(payout\.amountPesewas, fee\.amountPesewas\)\)\)[\s\S]{0,120}\.for\('update'\)/)
    expect(pay).toContain('hashtext(\'payouts.build\')')
    expect(list).toContain('hashtext(\'payouts.build\')')
  })

  it('undoes a fee taken back only before its payout is sent or paid, and never beside another for the same business (#1332, D537)', () => {
    const undo = at('layers/field/server/utils/scoutPayChange.ts').split('export async function undoTakeBack(')[1]!.split('\n}\n')[0]!
    // The list's lock, the line, then its payout's row as it is now: refused, or the line goes and the payout is worked out again
    expect(undo).toMatch(/await lockPayoutList\(tx\)[\s\S]*back\.kind !== 'claw_back'\) throw[\s\S]*from\(payout\)[^\n]*\.for\('update'\)[^\n]*\n {4}if \(on && !\['owed', 'failed'\]\.includes\(on\.status\)\) throw[\s\S]*await lockFees\(tx, [^\n]*\n {4}const no = await whyNotStand\([^\n]*\n {4}if \(no\) throw[^\n]*\n {4}await tx\.delete\(scoutPayLine\)\.where\(eq\(scoutPayLine\.id, back\.id\)\)[\s\S]*putScoutPayOn\(tx, on\.id, \[\]\)\n {6}await rewithholdAffiliate\(/)
    // Earning one takes the same lock, so neither sees the other half done
    expect(at('layers/field/server/utils/verify.ts')).toMatch(/async function earnFee\([^\n]*\n[^\n]*\n {2}await lockFees\(tx, orgId\)/)
    // Nothing else takes a line away
    expect(serverFiles().filter(f => /delete\(scoutPayLine\)|delete from scout_pay_line/i.test(f.text)).map(f => f.file)).toEqual([expect.stringContaining('utils/scoutPayChange.ts')])
  })

  it('the docs guard labels it', () => {
    const { paths } = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Money moving')!
    for (const f of ['layers/field/server/utils/scoutPay.ts', 'layers/field/server/utils/scoutPayChange.ts', 'layers/field/shared/utils/scoutPayRules.ts', 'layers/field/server/api/admin/scout-pay/people/[id].put.ts', 'layers/booking/server/utils/payoutAccess.ts']) expect(paths.some(r => r.test(f)), f).toBe(true)
  })
})


describe('the partner agreement signed on a phone (#1105, D505, D506): a contract, texts to partners, and what may go on sale', () => {
  const at = (f: string) => readFileSync(join(root, f), 'utf8')
  const U = 'layers/field/server/utils/'
  const sign = at(`${U}agreementSign.ts`), make = at(`${U}agreementMake.ts`), office = at(`${U}agreementOffice.ts`), shared = at(`${U}agreement.ts`)
  const first = (f: string) => at(f).split('defineEventHandler(async (event) => {\n')[1]!.split('\n').slice(0, 2)
  const fn = (text: string, name: string) => { const from = text.slice(text.indexOf(`export async function ${name}(`)); return from.slice(0, from.indexOf('\n}\n')) }

  it('is off, and the live site needs the lawyer\'s yes beside the switch; off, no link, code, signature or countersignature', () => {
    expect(AGREEMENT_RULES.defaults).toMatchObject({ signing: 'off', lawyer: 'waiting' })
    expect(shared).toMatch(/open: signingOpen\(rules, isLive\(\), AGREEMENT_TEXTS\[AGREEMENT_NOW\]!\.draft\)/)
    expect(fn(make, 'makeAgreement')).toMatch(/\{\n {2}const \{ open, rules: sign \} = await signingNow\(\)\n {2}if \(!open\) throw signingOff\(\)/)
    for (const f of ['sendSignCode', 'signAgreement']) expect(fn(sign, f), f).toMatch(/\{\n {2}const a = await openRow\(token\)/)
    expect(sign).toMatch(/async function openRow\([^\n]*\n {2}const a = await rowOf\(token\)\n {2}if \(!\(await signingNow\(\)\)\.open \|\| !versionOpen\(a\.version\)\) throw signingOff\(\)/)
    expect(fn(office, 'countersign')).toMatch(/\{\n {2}if \(!\(await signingNow\(\)\)\.open\) throw/)
  })

  it('texts a code only to the number the agreement was made with, never one a request names or one of ours', () => {
    const route = at('layers/field/server/api/agreement/[token]/code.post.ts')
    expect(route).not.toMatch(/readBody|getQuery/)
    expect(sign.match(/sendSms\(/g)).toHaveLength(1)
    expect(sign).toMatch(/sendSms\(a\.phone, /)
    expect(office.match(/sendSms\(/g)).toHaveLength(1)
    expect(office).toMatch(/sendSms\(a\.phone, /)
    expect(sign).toMatch(/if \(await isOurNumber\(a\.phone\)\) \{[\s\S]{0,260}throw signRefusal/)
    expect(fn(office, 'countersign')).toMatch(/if \(await isOurNumber\(a\.phone, tx\)\) throw/)
    // The scout's own number has to be known before a link is made
    expect(make).toMatch(/: !await hasNumber\(me\.userId, db\) \? /)
    expect(sign).toMatch(/if \(!await hasNumber\(a\.scoutId\)\) throw/)
    // One they had before is refused too: every row is asked, not the one they have now
    expect(fn(shared, 'isOurNumber')).toMatch(/from\(scoutPhone\)\.where\(eq\(scoutPhone\.phone, phone\)\)\.limit\(1\)\n {2}if \(scout\) return true/)
    const files = serverFiles().filter(f => /layers\/field\/server\/(utils\/agreement|api\/(admin\/)?agreements?\/|api\/scout\/.*agreement)/.test(f.file))
    expect(files.length).toBeGreaterThan(10)
    // The one phone a request carries is a scout's own, from a sys-admin
    expect(files.filter(f => /phone: z\./.test(f.text)).map(f => f.file)).toEqual([expect.stringContaining('api/admin/agreements/scouts/[id].put.ts')])
  })

  it('counts a code before it goes and a try before it is looked at, and keeps the code nowhere', () => {
    expect(sign).toMatch(/codesSent: sql`\$\{partnerAgreement\.codesSent\} \+ 1`[\s\S]*lt\(partnerAgreement\.codesSent, rules\.codes\)[\s\S]*await sendSms\(/)
    expect(fn(sign, 'signAgreement')).toMatch(/codeTries: sql`\$\{partnerAgreement\.codeTries\} \+ 1`[\s\S]*lt\(partnerAgreement\.codeTries, TRIES\)[\s\S]*timingSafeEqual\(/)
    for (const t of [...sign.matchAll(/trace\(\{[^\n]*/g)].map(m => m[0])) expect(t).not.toMatch(/\bcode\b[^_]*:|phone|name:/)
  })

  it('is countersigned by a sys-admin with two-step sign-in who didn\'t bring them, on the words they were shown', () => {
    for (const [f, what] of [['[id]/countersign.post.ts', 'sign an agreement'], ['[id]/end.post.ts', 'end an agreement'], ['[id]/copy.post.ts', 'message a partner'], ['scouts/[id].put.ts', 'change a scout\\\'s number']]) expect(first(`layers/field/server/api/admin/agreements/${f}`), f).toEqual(['  const me = await requireSysAdmin(event)', `  await requireTwoStep(me.id, '${what}')`])
    for (const f of ['index.get.ts', '[id]/index.get.ts', '[id]/pdf.get.ts']) expect(first(`layers/field/server/api/admin/agreements/${f}`)[0], f).toMatch(/await requireSysAdmin\(event\)$/)
    const c = fn(office, 'countersign')
    expect(c).toMatch(/from\(fieldProspect\)[^\n]*for\('update'\)[\s\S]*from\(partnerAgreement\)[^\n]*for\('update'\)[\s\S]*a\.status !== 'signed'[\s\S]*!isIntact\(a\) \|\| a\.textHash !== given\.expectHash[\s\S]*broughtBy\(tx, [^\n]*\.has\(by\.id\)[\s\S]*changedSince\(a, rules, tx\)[\s\S]*if \(!await rang\(tx, a\)\) throw[\s\S]*status: 'countersigned'/)
    expect(serverFiles().filter(f => /status: 'countersigned'/.test(f.text)).map(f => f.file)).toEqual([expect.stringContaining(`${U}agreementOffice.ts`)])
  })

  it('never changes what was signed: the database refuses it, whoever asks', () => {
    const dir = join(root, 'supabase/migrations')
    const sql = readdirSync(dir).filter(f => f.endsWith('.sql')).map(f => readFileSync(join(dir, f), 'utf8')).find(t => t.includes('partner_agreement_fixed'))!
    expect(sql).toMatch(/BEFORE UPDATE OR DELETE ON "partner_agreement" FOR EACH ROW/)
    for (const c of ['version', 'body', 'schedule', 'party', 'phone', 'text_hash']) expect(sql).toMatch(new RegExp(`\\(NEW\\.id,[^)]*NEW\\.${c}[,)]`))
    expect(sql).toMatch(/OLD\.countersigned_at IS NOT NULL THEN RAISE EXCEPTION 'an agreement both signed is kept'/)
    // Nor is one a partner just signed cleared for being quiet
    expect(at(`${U}prospectClear.ts`)).toMatch(/a\.signed_at[^`]*from partner_agreement a where a\.prospect_id = field_prospect\.id/)
  })

  it('a paper agreement\'s copy is asked for where 82Brands says so, and only a sys-admin says so (#1436, D538)', () => {
    expect(Object.values(PAPER_COPY_RULES.defaults).every(v => v === 'no')).toBe(true)
    const put = at('layers/catalogue/server/api/host/[slug]/partners/[id]/paper-copy.put.ts')
    expect(put).toMatch(/requireHostAccess\(event\)\n {2}if \(!isSystemAdmin\(\(user as \{ role\?: string \| null \}\)\.role\)\) throw[^\n]*\n {2}await requireTwoStep\(/)
    const patch = at('layers/catalogue/server/api/host/[slug]/partners/[id].patch.ts')
    // The exception is no field of the page's own save, and a copy is the host's own file
    expect(patch.split('export default')[0]).not.toContain('paperCopy:')
    expect(patch).toMatch(/if \(newFile\) \{\n {4}await requireTwoStep\(/)
    expect(patch).toMatch(/if \(newFile && fileId && [^\n]*eq\(file\.organizationId, org\.id\), eq\(file\.isActive, true\)[^\n]*for\('update'\)[^\n]*throw/)
    // Nor does a host step out of it by changing what kind of partner it is
    expect(patch).toMatch(/if \(!isSystemAdmin\(\(user as \{ role\?: string \| null \}\)\.role\) && copyNeeded\(null, was, copyRules\) && !copyNeeded\(null, kind, copyRules\)\) throw/)
    expect(serverFiles().filter(f => /set\(\{ paperCopy/.test(f.text)).map(f => f.file)).toEqual([expect.stringContaining('utils/paperCopy.ts')])
    expect(at(`${U}agreementGate.ts`)).toMatch(/else if \(noCopy\.has\(p\.partnershipId!\)\) out\.set\(p\.id, AGREEMENT_WAITS\.copy\)/)
  })

  it('keeps a product off sale before the countersignature, at the one place that puts one on', () => {
    const patch = at('layers/catalogue/server/api/host/[slug]/products/[id].patch.ts')
    expect(patch).toMatch(/const blockers = \[[^\n]*\.\.\.\(goingOnSale \? \(await agreementBlocks\(\[next\]\)\)\.values\(\) : await newRateBlocks\(p, next\)\)\]\n {4}if \(blockers\.length\) throw/)
    const puts = serverFiles().filter(f => f.text.includes('update(product)') && /\bstatus: (?:next\.status|'published')/.test(f.text)).map(f => f.file)
    expect(puts).toEqual([expect.stringContaining('products/[id].patch.ts')])
    const gate = at(`${U}agreementGate.ts`)
    // Its own unsigned agreement is asked first, and whatever the switch says
    expect(gate).toMatch(/const at = newest\.get\(p\.id\)\n {4}if \(at\?\.status === 'open' \|\| at\?\.status === 'signed'\) out\.set[^\n]*\n {4}else if \(at\) \{\n[^\n]*\n[^\n]*packMoved\(at, packRules\)[^\n]*\n {6}else if \(signed\) out\.set\(p\.id, rateWaits\(signed\)\)\n {4}\}\n {4}else if \(open && !paper\.has/)
    // A rate that isn't the signed one keeps it off, and so does one given to it on sale, by what both signed (#1381)
    expect(gate).toMatch(/const signed = rateNotSigned\(at\.schedule, p, commission\.has\(p\.partnershipId!\)\)/)
    expect(gate).toMatch(/find\(a => a\.status === 'countersigned'\)\n[\s\S]{0,300}const is = rateNotSigned\(signed\.schedule, after, deal\?\.basis === 'commission'\)/)
    // Nor does how we pay them change under what is on sale at a signed price
    expect(at('layers/catalogue/server/api/host/[slug]/partners/[id].patch.ts')).toMatch(/if \(next\.basis !== deal\.rateBasis\) \{\n {4}const held = await signedOnSale\(deal\.id\)\n {4}if \(held\.length\) throw/)
  })

  it('takes the day of a paper one only with two-step sign-in, and never one still to come (#1381, D538)', () => {
    const f = at('layers/catalogue/server/api/host/[slug]/partners/[id].patch.ts')
    expect(f).toMatch(/const newDay = signedOn !== undefined && signedOn !== deal\.signedOn\n {2}if \(newDay\) \{[\s\S]{0,200}signedOn > ghanaToday\(\)\) throw[^\n]*\n {4}await requireTwoStep\(user\.id, [^\n]*\n {2}\}/)
    expect(f.indexOf('if (newDay) {')).toBeLessThan(f.indexOf('db.transaction('))
    // The one place that writes it, and one written down before this that is still to come lets nothing on
    expect(serverFiles().filter(x => /update\(partnership\)/.test(x.text) && /signedOn|input\.agreement/.test(x.text)).map(x => x.file)).toEqual([expect.stringContaining('partners/[id].patch.ts')])
    expect(at(`${U}agreementGate.ts`)).toContain('lte(partnership.signedOn, new Date().toISOString().slice(0, 10))')
  })

  it('its links are keys: never in the access log, nor kept by a phone', () => {
    const key = `${'a'.repeat(22)}.${'B-_9'.repeat(10)}xyz`
    for (const p of ['/sign/', '/sign/copy/', '/api/agreement/']) expect(maskPath(`${p}${key}`), p).toBe(`${p}…`)
    expect(maskPath(`/api/agreement/${key}/code`)).toBe('/api/agreement/…/code')
    expect(maskPath('/c/tok_en-1')).toBe('/c/…')
    expect(at('server/middleware/0.common.ts')).toContain('maskPath(String(url))')
    expect(at('pwa-options.ts')).toMatch(/\|sign\|signin\|/)
    expect(at('nuxt.config.ts')).toMatch(/'\/sign\/\*\*': \{ headers: \{ 'cache-control': 'private, no-store'/)
  })

  it('the docs guard labels it', () => {
    const labelled = (door: string, f: string) => (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === door)!.paths.some(r => r.test(f))
    for (const f of ['agreementSign', 'agreementOffice']) expect(labelled('Messages to real people', `${U}${f}.ts`), f).toBe(true)
    for (const f of [`${U}agreementGate.ts`, `${U}agreement.ts`, 'layers/field/shared/utils/agreementText.ts', 'layers/field/server/api/admin/agreements/[id]/countersign.post.ts', 'layers/field/server/api/agreement/[token]/sign.post.ts']) expect(labelled('Publishing', f), f).toBe(true)
  })
})

describe('a public hunt moves and refunds as it was sold (#1114, D517)', () => {
  const read = (f: string) => readFileSync(join(root, 'layers/trails/server', f), 'utf8')
  const settle = read('utils/huntTicketSettle.ts')
  const data = read('utils/huntTicketData.ts')

  it('selling one, calling it off, switching a sponsor on and writing down its money need two-step sign-in', () => {
    for (const f of ['tickets/index.post.ts', 'tickets/[id]/off.post.ts', 'sponsors/[id]/switch.post.ts', 'sponsored/[id]/paid.post.ts', 'tickets/[id]/keep.post.ts', 'sponsors/[id]/billing.put.ts', 'sponsored/[id]/invoices/index.post.ts', 'sponsored/[id]/invoices/void.post.ts']) {
      const code = read(`api/admin/hunts/${f}`)
      expect(code, f).toMatch(/await requireMoneyAdmin\(event\)/)
      expect(code.indexOf('await requireMoneyAdmin(event)'), f).toBeLessThan(code.indexOf('readBody('))
    }
  })
  it('every other route is a sys-admin\'s', () => {
    const dir = join(root, 'layers/trails/server/api/admin/hunts')
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter(f => f.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(12)
    for (const f of files) expect(readFileSync(join(dir, f), 'utf8'), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(const user = )?await require(SysAdmin|MoneyAdmin)\(event\)/)
  })
  it('the count is made under the hunt\'s row and its day\'s places, and too few is what closes it', () => {
    const decide = settle.slice(settle.indexOf('async function decide('), settle.indexOf('/** Hands one booking'))
    expect(decide.indexOf('.for(\'update\')')).toBeGreaterThan(0)
    expect(decide.indexOf('.for(\'update\')')).toBeLessThan(decide.indexOf('lockDay('))
    expect(decide.indexOf('lockDay(')).toBeLessThan(decide.indexOf('ticketCounts('))
    expect(decide).toMatch(/if \(v === 'short'\) await closeDay\(tx, t, t\.ifShort, sold, null\)/)
  })
  it('called off only for the number of players somebody read', () => {
    const off = data.slice(data.indexOf('export async function callOffTicket'))
    expect(off.indexOf('if (sold !== o.players) throw')).toBeGreaterThan(0)
    expect(off.indexOf('if (sold !== o.players) throw')).toBeLessThan(off.indexOf('closeDay('))
  })
  it('a ticket holder is written to once, on their own booking\'s contact, and never about a sponsor', () => {
    expect(settle.match(/notifyGuest\(/g)).toHaveLength(1)
    expect(settle).toContain('contactEmail: b.contactEmail, contactPhone: b.contactPhone }, payer: { isOrganiser: true')
    const tell = settle.slice(settle.indexOf('async function tellOne('), settle.indexOf('/** Every booking dealt with'))
    expect(tell).not.toMatch(/sponsor/i)
  })
  it('a guest who asks for their money back after a move asks a person: nothing is refunded or cancelled by it (#1336)', () => {
    const card = read('utils/huntCard.ts')
    expect(card).not.toMatch(/cancelBooking|createRefund|prepareRefund|refundPayment|insert\(paymentRefund/)
    const ask = card.slice(card.indexOf('export async function askMoneyBack'))
    expect(ask.indexOf('.set({ askedBackAt:')).toBeGreaterThan(ask.indexOf('db.transaction('))
    expect(ask.indexOf('tx.insert(moneyAttention)')).toBeGreaterThan(ask.indexOf('.set({ askedBackAt:'))
  })
  it('the docs guard labels it', () => {
    const { paths } = (DOORS as Array<{ door: string, paths: RegExp[] }>).find(d => d.door === 'Money moving')!
    for (const f of ['huntTicketSettle', 'huntTicketData']) expect(paths.some(r => r.test(`layers/trails/server/utils/${f}.ts`)), f).toBe(true)
  })
})

/**
 * Come-back messages (#1099, D510, D511): marketing to many people, so who may
 * get one is decided in one place, from a dated yes to offers, and looked at
 * again as each goes. Whom each skips is scripts/come-back-check.mjs's, on the
 * running server
 */
describe('come-back messages go only to guests who agreed to offers (#1099)', () => {
  const dir = join(root, 'layers/messaging/server/utils')
  const due = readFileSync(join(dir, 'comeBackDue.ts'), 'utf8')
  const send = readFileSync(join(dir, 'comeBackSend.ts'), 'utf8')
  const all = serverFiles()
  const fn = (text: string, name: string) => { const i = text.indexOf(`function ${name}(`); return text.slice(i, text.indexOf('\n}\n', i)) }

  it('one query picks them, and it always asks for the last yes: offers ticked, dated, from that number, not forgotten', () => {
    const picks = fn(due, 'agreedAndDue')
    // Two places they say it, a list and the Book sheet (#1331, D542), each by this very number and not forgotten; the latest of both, and a no wins a tie
    expect(picks).toMatch(/from interest_signup s\n\s+where s\.phone = b\.contact_phone and s\.forgotten_at is null and s\.consent_at is not null\n\s+union all\n/)
    expect(picks).toMatch(/from booking o\n\s+where o\.contact_phone = b\.contact_phone and o\.forgotten_at is null and o\.offers_agreed is not null\) a\n\s+where a\.at <= [^\n]* order by a\.at desc, a\.agreed, a\.id desc limit 1\) yes on yes\.agreed\n/)
    expect(picks.match(/union all/g)).toHaveLength(1)
    expect(picks).toMatch(/b\.forgotten_at is null/)
    expect(picks).toMatch(/b\.theme_slug not in \(\$\{listOf\(QUIET_OCCASIONS\)\}\)/)
    expect(picks).toMatch(/return rows\.filter\(x => agreedToWhatsApp\(x\.agreed\)\)/)
    // Nothing else reads trips to write about
    expect(due.match(/from booking b\b/g)).toHaveLength(1)
    expect(send).not.toMatch(/from booking\b|interest_signup|contact_phone/)
    expect(fn(due, 'comeBacksDue')).toMatch(/await agreedAndDue\(key, now\)[\s\S]*saidNoToUs\(\[\.\.\.people\.keys\(\)\]\)[\s\S]*!no\.has\(d\.personHash\) && !told\.has\(d\.personHash\)/)
  })

  it('the Book sheet\'s box is the guest\'s own, starts empty and is never needed to book (#1331, D542)', () => {
    const sheet = readFileSync(join(root, 'layers/booking/app/components/BookSheet.vue'), 'utf8')
    expect(sheet).toMatch(/const offers = ref\(false\)/)
    expect(sheet.match(/offers\.value/g)).toHaveLength(1)
    expect(sheet.slice(sheet.indexOf('async function submit()'), sheet.indexOf('const trip = {'))).not.toMatch(/offers/)
    const submit = readFileSync(join(root, 'layers/booking/server/utils/submitBooking.ts'), 'utf8')
    expect(submit).toMatch(/offers: z\.object\([^\n]*\)\.optional\(\)/)
    expect(submit).toMatch(/if \(!offers \|\| via !== 'guest' \|\| !phone \|\| isQuiet\(theme\)\) return null/)
    expect(readFileSync(join(root, 'layers/booking/server/api/bookings/index.post.ts'), 'utf8')).toMatch(/if \(team\) parsed\.data\.offers = undefined/)
    // Nothing else on the server writes an answer or reads one: not a host's or a partner's route
    const named = all.filter(f => /offersAgreed|offers_agreed/.test(f.text)).map(f => f.file.replaceAll('\\', '/').replace(/^.*?(?=layers\/|server\/|app\/)/, '')).sort()
    expect(named).toEqual(['layers/booking/server/utils/guestData.ts', 'layers/booking/server/utils/submitBooking.ts', 'layers/messaging/server/utils/comeBackDue.ts', 'server/database/schema/booking.ts'])
  })

  it('one line sends, to the number that query gave, looked at again just before', () => {
    const SENDS = /\b(sendToPhone|sendTemplate|sendSms|sendWhatsApp|notifyGuest|coverBySms|emails\.send)\(/
    const files = all.filter(f => /comeBack/i.test(f.file))
    expect(files.length).toBeGreaterThan(2)
    expect(files.flatMap(f => f.text.split('\n').filter(l => SENDS.test(l) && !/^\s*(\*|\/\/|import )/.test(l)).map(l => `${f.file.split('/').pop()}: ${l.trim()}`))).toEqual(['comeBackSend.ts: const { outcome, retry } = await sendTemplate(target, d.phone, comeBackMessage(key, d), null)'])
    const job = fn(send, 'sendComeBacks')
    const at = (words: string) => { const i = job.indexOf(words); expect(i, words).toBeGreaterThan(0); return i }
    // In this order: WhatsApp on, the day's hours, its switch, the yes and the rest again, still waiting and unanswered as it is taken, and only then the send
    const order = ['if (!whatsappOn()) return []', 'if (!inDaylight(', 'await mayHaveGone(', '!== \'on\') {', 'await agreedAndDue(key, now, r.bookingId)', 'await saidNoToUs([d.personHash])', 'if (!mine) continue', 'await sendTemplate('].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(job).toMatch(/if \(!d \|\| d\.personHash !== r\.personHash \|\| r\.stoppedAt \|\| [^\n]*\) \{\n[^\n]*drop\(r, 'none'\)[^\n]*\n\s+continue/)
    expect(job).toMatch(/eq\(comeBack\.state, 'waiting'\), isNull\(comeBack\.stoppedAt\)/)
  })

  it('once a year for a person and a rule, and never after a reply, is one statement on a unique row', () => {
    const claims = all.filter(f => /insert into come_back|insert\(comeBack\)/i.test(f.text)).map(f => f.file)
    expect(claims).toEqual(['layers/messaging/server/utils/comeBackSend.ts'])
    expect(fn(send, 'claimComeBack')).toMatch(/on conflict \(rule, person_hash\) do update set [^\n]*\n\s+where c\.stopped_at is null and c\.state <> 'waiting' and greatest\(c\.claimed_at, c\.sent_at\) <= now\(\) - interval '1 year'/)
    expect(getTableConfig(schema.comeBack).uniqueConstraints.map(u => u.columns.map(c => c.name))).toEqual([['rule', 'person_hash']])
    // A message from them is noted as it is stored, before any job reads it
    const events = readFileSync(join(dir, 'whatsappEvents.ts'), 'utf8')
    expect(events).toMatch(/if \(stop !== 'start' && !n\.payload\) await noteComeBackReply\(await sameContact\(them\), n\.contextId, stop === 'stop'\)[\s\S]*insert\(whatsappEvent\)/)
  })

  it('each rule\'s first waits for a yes, whatever the level: perform() asks before it acts, and the runner starts it at 3', () => {
    const rules = (f: string) => readFileSync(join(root, 'layers/rules/server/playbooks', f), 'utf8')
    expect(rules('actions.ts')).toMatch(/if \(await a\.firstWaits\?\.\(run\.playbook, run\.id\)\) mustBeApproved\('new_contact', null\)\n {2}mustBeApproved\(a\.door,[^\n]*\n {2}return a\.act\(run, by\)/)
    expect(rules('actions.ts')).toMatch(/send_come_back: \{\n[^\n]*\n {4}door: null,\n {4}firstWaits: comeBackFirstWaits,/)
    expect(rules('run.ts')).toMatch(/level > 0 && await ACTIONS\[p\.action\]\.firstWaits\?\.\(p\.id\) \? 3 : level/)
    // Opened only by one that has really gone, or by the yes this very run is done under
    const waits = fn(send, 'comeBackFirstWaits')
    expect(waits).toMatch(/isNotNull\(comeBack\.sentAt\)\)\)\) return false\n {2}return !runId \|\| !\([^\n]*eq\(approval\.runId, runId\), eq\(approval\.status, 'doing'\)/)
    expect(send.match(/sentAt: /g)).toHaveLength(1)
    expect(send).toMatch(/const went = \(r: Row, at: Date\) => db\(\)\.update\(comeBack\)\.set\(\{ state: 'sent', sentAt: at \}\)/)
    expect([...send.matchAll(/^(.*)await went\(/gm)].map(m => m[1]!.trim())).toEqual(['', "if (outcome === 'sent' || outcome === 'unclear')"])
    // And only for those it was given for
    expect(fn(send, 'queueComeBacks')).toMatch(/if \(!await isOn\(key\)\) throw[\s\S]*if \(!yes && run\?\.level !== 1 && run\?\.level !== 2\) throw/)
    expect(fn(send, 'queueComeBacks')).toMatch(/filter\(d => !shown \|\| shown\.has\(d\.bookingId\)\)/)
  })
})

describe('the organiser\'s reward (#1100, D493)', () => {
  const code = (dir: string): string[] => readdirSync(dir).flatMap(n => statSync(join(dir, n)).isDirectory() ? code(join(dir, n)) : /\.(?:ts|vue)$/.test(n) ? [join(dir, n)] : [])
  const files = ['app', 'layers', 'server'].flatMap(d => code(join(root, d)))
  const naming = (word: RegExp) => files.filter(f => word.test(readFileSync(f, 'utf8'))).map(f => relative(root, f).replaceAll('\\', '/')).sort()

  it('is given in one place, as a confirmed payment moves a booking on: no route or page gives one', () => {
    expect(naming(/applyOrganiserReward\(/)).toEqual(['layers/booking/server/utils/settleCharge.ts', 'layers/organisers/server/utils/organiserReward.ts'])
    expect(naming(/organiserRewardPesewas:\s*after\./)).toEqual(['layers/organisers/server/utils/organiserReward.ts'])
    // The one other way to write it would be SQL
    expect(naming(/set[^`;]*organiser_reward_pesewas\s*=/i)).toEqual([])
  })
  it('a new day that leaves it no room is saved only on the word of whoever moves it, and a choice for the weather isn\'t offered (#1334)', () => {
    const move = readFileSync(join(root, 'layers/booking/server/utils/moveBooking.ts'), 'utf8')
    const saves = move.slice(move.indexOf('export async function moveBooking('))
    expect(saves.indexOf('(preview.reward?.key ?? \'\') !== (input.reward ?? \'\')')).toBeGreaterThan(0)
    expect(saves.indexOf('(preview.reward?.key ?? \'\') !== (input.reward ?? \'\')')).toBeLessThan(saves.indexOf('db.transaction('))
    const weather = readFileSync(join(root, 'layers/booking/server/utils/weatherChanges.ts'), 'utf8')
    for (const offer of ['nextDay = {', 'swaps.push(', 'priced.set(\'together\'']) {
      const at = weather.indexOf(offer)
      expect(at, offer).toBeGreaterThan(0)
      expect(weather.slice(at - 900, at), offer).toMatch(/await (?:fits|leavesRoom)\(/)
    }
  })
  it('its files open the money door', () => {
    const money = DOORS.find((d: { door: string }) => d.door === 'Money moving')!
    for (const f of ['layers/organisers/server/utils/organiserReward.ts', 'layers/organisers/shared/utils/organiserReward.ts']) expect(money.paths.some((p: RegExp) => p.test(f)), f).toBe(true)
  })
})
