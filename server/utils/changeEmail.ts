import { APIError, getSessionFromCtx, type createAuthMiddleware } from 'better-auth/api'
import { verifyJWT } from 'better-auth/crypto'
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
 * password; a link goes to the new address; it opens Settings, which names
 * the new address, and nothing changes until the same person, signed in,
 * presses the button there; the old address is told afterwards.
 *
 * Whoever holds the sign-in email holds the account: they can reset its
 * password. So a browser left open can't start it; and a link that went to a
 * mistyped address can't finish it, whether opened there, by a mail scanner,
 * or by its owner because a stranger sent it on.
 */

/** Sent by the button in Settings. A link can't carry a header, nor can another site's page without our leave */
export const CONFIRM_HEADER = 'x-confirm-email'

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

/** The page they asked from, with the token for its button; only ever a page of ours, looked at again once `..` and `.` are worked out */
export function settingsWith(callbackURL: unknown, token: string): string {
  const own = (p: string) => /^\/(?![/\\])/.test(p)
  const path = typeof callbackURL === 'string' && own(callbackURL) ? new URL(callbackURL, 'http://localhost').pathname : ''
  return `${own(path) ? path : '/admin'}?change-email=${encodeURIComponent(token)}`
}

/** A refusal, on record: Better-Auth's own audit hook doesn't run when a hook of ours answers first. Never an address */
const refused = (ctx: HookContext, userId: string | undefined, details: string) => logAuditEvent({
  userId, category: 'auth', action: ctx.path, targetType: 'user', targetId: userId, status: 'failure', details,
  ipAddress: ctx.headers?.get('x-senchi-client-ip') ?? undefined, userAgent: ctx.headers?.get('user-agent') ?? undefined
})

/** Before `/change-email`: the password, and never by a server administrator, whose address is set in Railway */
export async function beforeChangeEmail(ctx: HookContext) {
  const session = await getSessionFromCtx(ctx)
  // Signed out: Better-Auth answers 401
  if (!session) return
  const body = (ctx.body ?? {}) as { password?: unknown }
  // The server finds its administrators by these addresses at every start (NUXT_SUPER_ADMIN_EMAILS): changed here, one would lose the role and a new account could take it
  if (isSuperAdminEmail(session.user.email)) {
    await refused(ctx, session.user.id, 'a server administrator')
    throw new APIError('FORBIDDEN', { message: 'Your email is one the server knows its administrators by. In Railway, take it out of NUXT_SUPER_ADMIN_EMAILS; change it here; then add the new one there.' })
  }
  const account = await ctx.context.internalAdapter.findCredentialAccount(session.user.id)
  if (!account?.password) throw new APIError('BAD_REQUEST', { message: 'Set a password first: sign out, then Forgotten password.' })
  if (typeof body.password !== 'string' || !body.password || body.password.length > ctx.context.password.config.maxPasswordLength || !await ctx.context.password.verify({ hash: account.password, password: body.password })) {
    await refused(ctx, session.user.id, 'wrong password')
    throw new APIError('BAD_REQUEST', { message: 'That isn\'t your password.' })
  }
}

/**
 * Before `/verify-email`, for a link that changes an address. Opened, it only
 * shows the page with the button (signed out, by way of the sign-in). The
 * button's own request goes on to Better-Auth, which checks the signature and
 * that it is the same person; one whose address somebody has taken since is
 * told, and only once the link has proved to be theirs.
 */
export async function beforeVerifyEmail(ctx: HookContext) {
  const query = (ctx.query ?? {}) as { token?: string, callbackURL?: unknown }
  const change = emailChangeOf(query.token)
  if (!change) return
  if (ctx.headers?.get(CONFIRM_HEADER) !== 'yes') throw ctx.redirect(settingsWith(query.callbackURL, query.token!))
  const session = await getSessionFromCtx(ctx)
  if (!session) throw new APIError('UNAUTHORIZED', { message: 'Sign in first, then press it again.' })
  // Read from an unsigned copy, anyone could ask here who has an account
  const signed = await verifyJWT<{ userId?: string }>(query.token!, ctx.context.secret)
  if (!signed || signed.userId !== session.user.id) return
  const holder = await ctx.context.internalAdapter.findUserByEmail(change.to)
  if (holder && holder.user.id !== change.userId) {
    await refused(ctx, session.user.id, 'the address is in use')
    throw new APIError('BAD_REQUEST', { message: 'Somebody has started using that address here. Choose another.' })
  }
}

/** The link, sent to the new address. Never waited for: an answer that took longer would say the address was free */
export async function sendChangeLink(user: { id: string, name?: string | null, email: string }, url: string) {
  // Kept for a server administrator: no link, or a new sys-admin would be made at the next start. The answer is everybody's
  if (isSuperAdminEmail(user.email)) return logAuditEvent({ userId: user.id, category: 'email', action: 'change_email_link', targetType: 'user', targetId: user.id, status: 'failure', details: 'an address kept for a server administrator' })
  const brand = siteBrand().name
  const response = await resendInstance.emails.send({
    from: `${brand} <${runtimeConfig.public.appNotifyEmail}>`,
    to: user.email,
    subject: `Confirm your new email – ${brand}`,
    text: `Hi ${user.name || 'there'}, open this link within an hour, and press Use this email, to sign in to ${brand} with this address from now on: ${url}\n\nIf you didn't ask for this, leave it: nothing changes.`,
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px"><p style="margin:0 0 24px;font-size:20px;font-weight:700;color:#09090b">${escapeText(brand)}</p><h1 style="margin:0 0 12px;font-size:22px;color:#09090b">Confirm your new email</h1><p style="margin:0 0 24px;font-size:15px;color:#52525b;line-height:1.6">Hi ${escapeText(user.name || 'there')}, open this within an hour, then press Use this email, to sign in with this address from now on.</p><a href="${escapeText(url)}" style="display:inline-block;background:#09090b;color:#ffffff;padding:13px 28px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Open Settings</a><p style="margin:24px 0 0;font-size:13px;color:#71717a">If you didn't ask for this, leave it: nothing changes.</p></div></body></html>`
  })
  await logAuditEvent({ userId: user.id, category: 'email', action: 'change_email_link', targetType: 'user', targetId: user.id, status: sendStatus(response), details: response.error?.message })
  if (response.error) console.error(`Failed to send the change-of-email link: ${response.error.message}`)
}

/** Once it has changed: audited, and the old address told, with no address in either. The email isn't waited for: the change stands whether or not it goes, and the audit log says which */
export async function afterEmailChanged(change: EmailChange, seen: { ipAddress?: string, userAgent?: string }) {
  await logAuditEvent({ userId: change.userId, category: 'auth', action: 'change_email', targetType: 'user', targetId: change.userId, status: 'success', ...seen })
  void tellOldAddress(change).catch((e: unknown) => console.error('Failed to tell the old address its sign-in changed:', e instanceof Error ? e.message : 'unknown'))
}

async function tellOldAddress(change: EmailChange) {
  const brand = siteBrand().name
  const contact = runtimeConfig.public.appContactEmail
  const response = await resendInstance.emails.send({
    from: `${brand} <${runtimeConfig.public.appNotifyEmail}>`,
    to: change.from,
    subject: `Your sign-in email was changed – ${brand}`,
    text: `The email you sign in to ${brand} with was changed, so this address and your password no longer sign you in.\n\nIf that was you, there's nothing to do. If it wasn't, tell us now${contact ? `: ${contact}` : ''}, and we'll put it right.`
  })
  await logAuditEvent({ userId: change.userId, category: 'email', action: 'change_email_notice', targetType: 'user', targetId: change.userId, status: sendStatus(response), details: response.error?.message })
  if (response.error) console.error(`Failed to tell the old address its sign-in changed: ${response.error.message}`)
}
