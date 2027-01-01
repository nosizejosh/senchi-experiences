/**
 * D24 guard: every table that carries organization_id has row-level
 * security switched on in a migration, and every catalogue table (#22) has
 * at least the policy it needs. Adding a tenant table without RLS fails here.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import { is } from 'drizzle-orm'
import { PgTable as PgTableClass } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import * as schema from '../../../server/database/schema'

const migrationsDir = join(__dirname, '../../../supabase/migrations')
const sqlText = readdirSync(migrationsDir)
  .filter(f => f.endsWith('.sql'))
  .map(f => readFileSync(join(migrationsDir, f), 'utf8'))
  .join('\n')

const tables = Object.values(schema)
  .filter((v): v is PgTable => is(v, PgTableClass))
  .map(t => getTableConfig(t))

const rlsOn = (name: string) =>
  new RegExp(`ALTER TABLE "?${name}"? ENABLE ROW LEVEL SECURITY`, 'i').test(sqlText)
const hasPolicy = (name: string) =>
  new RegExp(`CREATE POLICY "[^"]+" ON "?${name}"?`, 'i').test(sqlText)

describe('row-level security coverage (D24)', () => {
  it('finds the schema tables', () => {
    expect(tables.length).toBeGreaterThan(10)
  })

  const tenantTables = tables.filter(t => t.columns.some(c => c.name === 'organization_id'))

  it.each(tenantTables.map(t => t.name))('%s (has organization_id) has RLS on', (name) => {
    expect(rlsOn(name)).toBe(true)
  })

  const catalogue = {
    // table: needs a read policy (false = locked to the server)
    theme: true,
    policy_preset: true,
    interest_signup: false,
    partner_profile: true,
    product: true,
    schedule_rule: true,
    schedule_exception: true,
    slot: true,
    product_save_day: true,
    trail: true,
    platform_setting: false,
    theme_bundle_alert: false
  }

  it.each(Object.entries(catalogue))('catalogue table %s has RLS and the right policies', (name, readable) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(readable)
  })

  it('no catalogue policy lets a tenant write (the server writes after its own checks)', () => {
    const policies = sqlText.match(/CREATE POLICY "[^"]+" ON "(theme|policy_preset|interest_signup|partner_profile|product|schedule_rule|schedule_exception|slot|platform_setting|product_save_day|trail)"[^;]*/g) ?? []
    expect(policies.length).toBeGreaterThan(0)
    for (const p of policies) expect(p).toMatch(/FOR SELECT/)
  })

  it('two-step sign-in secrets have RLS on and no policy at all (#48)', () => {
    expect(tables.some(t => t.name === 'two_factor')).toBe(true)
    expect(rlsOn('two_factor')).toBe(true)
    expect(hasPolicy('two_factor')).toBe(false)
  })

  it.each(['payment_event', 'payment_reconciliation', 'money_attention', 'promo_code', 'ai_traffic', 'theme_draft', 'theme_version'])('%s has RLS on and no policy (server only, #37, #312, #313, #275, #122, #124)', (name) => {
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['around_person', 'around_table', 'around_ask', 'around_message', 'around_block', 'around_report'])('People around\'s table %s has RLS on and no policy: who wants to meet people is neither the host\'s nor a partner\'s to read (D387)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['group_plan', 'group_member', 'group_question', 'group_vote', 'group_comment', 'group_suggestion', 'group_join_code', 'group_ask', 'group_traveller', 'hunt', 'hunt_team', 'hunt_player', 'hunt_find', 'organiser_profile'])('shared plan table %s has RLS on and no policy (server only, D160)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['field_area', 'field_area_scout', 'field_prospect', 'field_visit', 'field_pack', 'field_photo'])('scouts\' table %s has RLS on and a policy: the scout\'s own, or the organisation\'s owners and admins (D441)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(true)
  })

  it.each(['message_log', 'whatsapp_chat', 'whatsapp_event', 'whatsapp_stop', 'come_back'])('WhatsApp table %s has RLS on and no policy (server only, D299)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['hunt_ticket', 'hunt_ticket_booking', 'sponsor', 'hunt_sponsor', 'sponsor_invoice'])('hunts by the ticket and their sponsors: %s has RLS on and no policy, since 82Brands alone runs them, through the server (D517, D518)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['atlas_entry', 'atlas_apart', 'atlas_category'])('the atlas\'s table %s has RLS on and no policy: contacts, rates and test notes are read through the server, which writes down who looked (D455)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['tip', 'tip_reward', 'tip_spotter'])('spotters\' table %s has RLS on and no policy: whose number a tip came from is read by the server alone (D507)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it('the calls and tests of scouts\' packs have RLS on and no policy: what we wrote about a partner is read through the server (D456)', () => {
    expect(tables.some(t => t.name === 'field_verify')).toBe(true)
    expect(rlsOn('field_verify')).toBe(true)
    expect(hasPolicy('field_verify')).toBe(false)
  })
  it('a partner\'s signed agreement and a scout\'s own number have RLS on and no policy: only the server reads them (#1105, D505)', () => {
    for (const t of ['partner_agreement', 'scout_phone']) {
      expect(tables.some(x => x.name === t), t).toBe(true)
      expect(rlsOn(t), t).toBe(true)
      expect(hasPolicy(t), t).toBe(false)
    }
  })
  it('what a scout earned has RLS on and no policy: only the server reads it (#1107, D503)', () => {
    expect(tables.some(t => t.name === 'scout_pay_line')).toBe(true)
    expect(rlsOn('scout_pay_line')).toBe(true)
    expect(hasPolicy('scout_pay_line')).toBe(false)
  })

  it.each(['field_report', 'field_check_in'])('%s has RLS on and no policy: what scouts wrote, where they were and their number are read through the server alone (D495, D496)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['rule_measure', 'rule_run', 'approval'])('the rules\' table %s has RLS on and no policy: the server reads it, for sys-admins (D431, D449, D451)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['ad_campaign', 'ad_spend'])('what ads sell and cost, %s, has RLS on and no policy: the server reads it, for sys-admins (D501, D502)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['corrective_action', 'corrective_action_event', 'corrective_review', 'corrective_rule_day', 'corrective_look'])('the corrective actions\' table %s has RLS on and no policy: the server reads it, for sys-admins (D478)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['duty_person', 'duty_day', 'duty_call', 'trip_driver', 'ride_car', 'runbook_version', 'trip_incident', 'trip_incident_event'])('trip days\' table %s has RLS on and no policy: the numbers of who is on duty and who drives, and what went wrong on a trip, are read through the server alone (D474 to D476)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['pipeline_lead', 'pipeline_quote', 'sales_card', 'sales_draft', 'sales_batch', 'content_item'])('the pipeline\'s table %s has RLS on and no policy: leads are 82Brands\' own, never a host\'s or a partner\'s (D439)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['atlas_lead_page', 'atlas_lead', 'atlas_ask', 'atlas_lead_report'])('the atlas leads\' table %s has RLS on and no policy: what we might sell, and what guests looked for, are 82Brands\' own (D499, D500)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['ops_token', 'ops_draft'])('the ops API\'s table %s has RLS on and no policy: what opens it, and what desks left, are the server\'s to read (D498)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['tester', 'test_plan', 'test_case'])('Test Lab table %s has RLS on and no policy (server only, D64)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(false)
  })

  it.each(['booking', 'booking_line', 'hold', 'booking_payer', 'payment', 'payment_refund'])('booking table %s has RLS on and only a read policy for members (#35, #104)', (name) => {
    expect(tables.some(t => t.name === name)).toBe(true)
    expect(rlsOn(name)).toBe(true)
    expect(hasPolicy(name)).toBe(true)
    const policies = sqlText.match(new RegExp(`CREATE POLICY "[^"]+" ON "${name}"[^;]*`, 'g')) ?? []
    for (const p of policies) expect(p).toMatch(/FOR SELECT TO authenticated/)
    expect(sqlText).not.toMatch(new RegExp(`GRANT [^;]*ON "${name}" TO [^;]*anon`))
  })

  it('guest contact details are never readable by anon or tenants', () => {
    expect(sqlText).not.toMatch(/GRANT [^;]*ON "interest_signup" TO (anon|authenticated)/)
  })
})
