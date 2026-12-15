import { describe, expect, it } from 'vitest'
import { aiAssistant, aiBookings, aiCaller, aiReferral, lastMonths, monthOf } from '../../../layers/catalogue/shared/utils/aiTraffic'
import { withAssistant } from '../../../layers/booking/shared/utils/cameFrom'
import { readAttribution } from '../../../layers/booking/shared/utils/attribution'

describe('AI assistants as a way in (#122, D113)', () => {
  it('knows an assistant by its link tag or the page before', () => {
    expect(aiReferral({ utmSource: 'chatgpt.com' })).toBe('chatgpt.com')
    expect(aiReferral({ referrer: 'https://www.perplexity.ai/search/abc' })).toBe('perplexity.ai')
    expect(aiReferral({ referrer: 'https://gemini.google.com/app' })).toBe('gemini.google.com')
    expect(aiReferral({ referrer: 'https://claude.ai/chat/1' })).toBe('claude.ai')
    expect(aiReferral({ referrer: 'https://www.google.com/' })).toBeNull()
    expect(aiReferral({ referrer: 'not a url' })).toBeNull()
    expect(aiAssistant('notchatgpt.com')).toBeNull()
    expect(aiAssistant('instagram')).toBeNull()
  })
  it('names the assistant behind an API call from its user agent', () => {
    expect(aiCaller('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot')).toBe('chatgpt.com')
    expect(aiCaller('Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)')).toBe('claude.ai')
    expect(aiCaller('Mozilla/5.0 (compatible; PerplexityBot/1.0)')).toBe('perplexity.ai')
    expect(aiCaller('curl/8.5.0')).toBe('other')
    expect(aiCaller(undefined)).toBe('other')
  })
  it('makes an assistant the source of an untagged visit, and keeps a link\'s own tags', () => {
    expect(withAssistant(null, 'perplexity.ai')).toEqual({ source: 'perplexity.ai', medium: 'ai', campaign: null })
    expect(withAssistant(readAttribution({ utm_source: 'chatgpt.com' }), 'chatgpt.com')).toEqual({ source: 'chatgpt.com', medium: 'ai', campaign: null })
    expect(withAssistant(readAttribution({ utm_source: 'instagram', utm_medium: 'social' }), 'claude.ai')).toEqual({ source: 'instagram', medium: 'social', campaign: null })
    expect(withAssistant(readAttribution({ utm_source: 'instagram' }), 'claude.ai')).toEqual({ source: 'instagram', medium: null, campaign: null })
    expect(withAssistant(null, null)).toBeNull()
  })
  it('counts by the month, oldest first', () => {
    expect(monthOf(new Date('2026-12-15T23:59:00Z'))).toBe('2026-12-01')
    expect(lastMonths(3, new Date('2027-01-10T09:00:00Z'))).toEqual(['2026-11-01', '2026-12-01', '2027-01-01'])
  })
  it('splits bookings an assistant made from ones it sent, and leaves the rest out', () => {
    const rows = aiBookings([
      { month: '2026-12-01', source: 'claude', medium: 'agent', agentName: 'Claude', status: 'confirmed', totalPesewas: 41100 },
      { month: '2026-12-01', source: 'claude', medium: 'agent', agentName: 'Claude', status: 'expired', totalPesewas: 41100 },
      { month: '2026-12-01', source: 'trip-planner-x', medium: 'agent', agentName: 'Trip Planner X', status: 'paid', totalPesewas: 20000 },
      { month: '2026-12-01', source: 'chatgpt.com', medium: 'ai', agentName: null, status: 'paid', totalPesewas: 93900 },
      { month: '2026-11-01', source: 'perplexity.ai', medium: 'ai', agentName: null, status: 'awaiting_payment', totalPesewas: 26100 },
      { month: '2026-12-01', source: 'instagram', medium: 'social', agentName: null, status: 'paid', totalPesewas: 50000 }
    ])
    expect(rows).toEqual([
      { way: 'made', who: 'claude.ai', month: '2026-12-01', bookings: 2, booked: 1, bookedPesewas: 41100 },
      { way: 'made', who: 'trip-planner-x', month: '2026-12-01', bookings: 1, booked: 1, bookedPesewas: 20000 },
      { way: 'sent', who: 'chatgpt.com', month: '2026-12-01', bookings: 1, booked: 1, bookedPesewas: 93900 },
      { way: 'sent', who: 'perplexity.ai', month: '2026-11-01', bookings: 1, booked: 0, bookedPesewas: 0 }
    ])
  })
})
