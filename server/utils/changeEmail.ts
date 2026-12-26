import { APIError, getSessionFromCtx, type createAuthMiddleware } from 'better-auth/api'
import { siteBrand } from '../../layers/themes/shared/utils/siteBrand'
import { logAuditEvent } from './auditLogger'
import { resendInstance } from './drivers'
import { sendStatus } from './outbox'
import { escapeText } from './plainText'
import { runtimeConfig } from './runtimeConfig'
import { isSuperAdminEmail } from './tenantSignup'

/**
 * Changing the email you sign in with (#711, D381): Better-Auth's own
 * `changeEmail`, with what it leaves out. Settings → Profile asks for the
 * password; a link goes to the new address and nothing changes until it is
 * opened by the same person, signed in; the old address is told afterwards.
 *
 * Whoever holds the sign-in email holds the account: they can reset its
 * password. So a browser left open can't start it, and a link that went to a
 * mistyped address, or that a mail scanner opened, can't finish it.
 */

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

export interface EmailChange { from: string, to: string, userId: string }

/**
 * The change a verification link is for, or null when it verifies a new
 * account. Read, not trusted: Better-Auth checks the signature before it
 * changes anything.
 */
export function emailChangeOf(token: unknown): EmailChange | null {
  try {
    const p = JSON.parse(Buffer.from(String(token).split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>
    return typeof p.updateTo === 'string' && typeof p.email === 'string' && typeof p.userId === 'string' ? { from: p.email, to: p.updateTo, userId: p.userId } : null
  }
  catch { return null }
}

/** The page they asked from, with what to say there; only ever a page of ours */
export function backWith(callbackURL: unknown, say: 'sign-in-first' | 'in-use'): string {
  const page = typeof callbackURL === 'string' && /^\/(?![/\\])/.test(callbackURL) ? new URL(callbackURL, 'http://localhost').pathname : '/admin'
  return `${page}?email=${say}`
}

/** Before `/change-email`: the password, and never a server administrator's address. Returns what to answer instead of going on, if anything */
export async function beforeChangeEmail(ctx: HookContext) {
  const session = await getSessionFromCtx(ctx)
  // Signed out: Better-Auth answers 401
  if (!session) return
  const body = (ctx.body ?? {}) as { newEmail?: unknown, password?: unknown }
  // The server finds its administrators by these addresses at every start (NUXT_SUPER_ADMIN_EMAILS): changed here, one would lose the role and a new account could take it
  if (isSuperAdminEmail(session.user.email)) throw new APIError('FORBIDDEN', { message: 'Your email is one the server knows its administrators by. Change NUXT_SUPER_ADMIN_EMAILS in Railway first.' })
  const account = await ctx.context.internalAdapter.findCredentialAccount(session.user.id)
  if (!account?.password) throw new APIError('BAD_REQUEST', { message: 'Set a password first: sign out, then Forgotten password.' })
  if (typeof body.password !== 'string' || !body.password || body.password.length > ctx.context.password.config.maxPasswordLength || !await ctx.context.password.verify({ hash: account.password, password: body.password })) throw new APIError('BAD_REQUEST', { message: 'That isn\'t your password.' })
  // As for an address in use: the same answer, and no email, so nobody learns whose it is
  if (typeof body.newEmail === 'string' && isSuperAdminEmail(body.newEmail)) return ctx.json({ status: true })
}

/**
 * Before `/verify-email`: a link that changes an address works only for
 * someone signed in (Better-Auth checks it is the same person). Anyone else's
 * click leaves everything as it was: they sign in, and the page asks them to
 * open the link again. So does one whose address somebody has taken since.
 */
export async function beforeVerifyEmail(ctx: HookContext) {
  const query = (ctx.query ?? {}) as { token?: unknown, callbackURL?: unknown }
  const change = emailChangeOf(query.token)
  if (!change) return
  if (!await getSessionFromCtx(ctx)) throw ctx.redirect(`/signin?redirect=${encodeURIComponent(backWith(query.callbackURL, 'sign-in-first'))}`)
  const holder = await ctx.context.internalAdapter.findUserByEmail(change.to)
  if (holder && holder.user.id !== change.userId) throw ctx.redirect(backWith(query.callbackURL, 'in-use'))
}

/** The link, sent to the new address */
export async function sendChangeLink(user: { id: string, name?: string | null, email: string }, url: string) {
  const brand = siteBrand().name
  const response = await resendInstance.emails.send({
    from: `${brand} <${runtimeConfig.public.appNotifyEmail}>`,
    to: user.email,
    subject: `Confirm your new email – ${brand}`,
    text: `Hi ${user.name || 'there'}, open this link in the browser where you're signed in to ${brand}, within an hour, to sign in with this address from now on: ${url}\n\nIf you didn't ask for this, leave it: nothing changes.`,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px"><p style="margin:0 0 24px;font-size:20px;font-weight:700;color:#09090b">${escapeText(brand)}</p><h1 style="margin:0 0 12px;font-size:22px;color:#09090b">Confirm your new email</h1><p style="margin:0 0 24px;font-size:15px;color:#52525b;line-height:1.6">Hi ${escapeText(user.name || 'there')}, open this in the browser where you're signed in, within an hour, to sign in with this address from now on.</p><a href="${escapeText(url)}" style="display:inline-block;background:#09090b;color:#ffffff;padding:13px 28px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Use this email</a><p style="margin:24px 0 0;font-size:13px;color:#71717a">If you didn't ask for this, leave it: nothing changes.</p></div></body></html>`
  })
  await logAuditEvent({ userId: user.id, category: 'email', action: 'change_email_link', targetType: 'user', targetId: user.id, status: sendStatus(response), details: response.error?.message })
  if (response.error) {
    console.error(`Failed to send the change-of-email link: ${response.error.message}`)
    throw new APIError('INTERNAL_SERVER_ERROR', { message: 'We couldn\'t send the link. Try again in a few minutes.' })
  }
}

/** Once it has changed: audited, and the old address told, with no address in either. The change stands if the email fails */
export async function afterEmailChanged(change: EmailChange, seen: { ipAddress?: string, userAgent?: string }) {
  await logAuditEvent({ userId: change.userId, category: 'auth', action: 'change_email', targetType: 'user', targetId: change.userId, status: 'success', ...seen })
  const brand = siteBrand().name
  const contact = runtimeConfig.public.appContactEmail
  const response = await resendInstance.emails.send({
    from: `${brand} <${runtimeConfig.public.appNotifyEmail}>`,
    to: change.from,
    subject: `Your sign-in email was changed – ${brand}`,
    text: `The email you sign in to ${brand} with was changed, so this address no longer works for it.\n\nIf that was you, there's nothing to do. If it wasn't, tell us now${contact ? `: ${contact}` : ''}, and we'll put it right.`
  })
  await logAuditEvent({ userId: change.userId, category: 'email', action: 'change_email_notice', targetType: 'user', targetId: change.userId, status: sendStatus(response), details: response.error?.message })
  if (response.error) console.error(`Failed to tell the old address its sign-in changed: ${response.error.message}`)
}
