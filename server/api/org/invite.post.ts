/**
 * Invite Member to Organization API
 * 
 * Sends an invitation to join the current active organization.
 * Requires owner or admin role.
 */

import { trace } from '~~/layers/activity/server/utils/trace'
import { getAuthSession } from '../../utils/auth'
import { useDB } from '../../utils/db'
import { invitation, organization } from '../../database/schema'
import { eq, and } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'
import { checkOrgPermission, getActiveOrgId } from '../../utils/orgHelpers'
import { escapeText } from '../../utils/plainText'
import { refuseWhileApplying } from '../../utils/orgApplications'
import { resendInstance } from '../../utils/drivers'
import { runtimeConfig } from '../../utils/runtimeConfig'
import { siteBrand } from '../../../layers/themes/shared/utils/siteBrand'

export default defineEventHandler(async (event) => {
  await checkOrgPermission(event, { invitation: ['create'] })
  const activeOrgId = await getActiveOrgId(event)
  await refuseWhileApplying(activeOrgId)
  
  const session = await getAuthSession(event)
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const db = await useDB(event)
  const body = await readBody(event)
  const { email, role = 'member' } = body
  
  if (!email) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Email is required'
    })
  }
  
  // Validate role
  if (!['member', 'admin'].includes(role)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid role. Must be member or admin'
    })
  }
  
  // Check if invitation already exists
  const existingInvitation = await db
    .select()
    .from(invitation)
    .where(and(
      eq(invitation.organizationId, activeOrgId),
      eq(invitation.email, email),
      eq(invitation.status, 'pending')
    ))
    .limit(1)
  
  if (existingInvitation.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An invitation has already been sent to this email'
    })
  }
  
  // Get organization details for email
  const orgs = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, activeOrgId))
    .limit(1)
  
  if (!orgs.length) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Organization not found'
    })
  }
  
  // Create invitation (expires in 7 days)
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + 7)
  
  const invitationId = uuidv4()
  const newInvitation = await db
    .insert(invitation)
    .values({
      id: invitationId,
      organizationId: activeOrgId,
      email,
      role,
      status: 'pending',
      inviterId: session.user.id,
      expiresAt
    })
    .returning()
  
  // Send invitation email
  const inviteLink = `${runtimeConfig.public.baseURL}/accept-invitation/${invitationId}`
  try {
    const response = await resendInstance.emails.send({
      from: `${siteBrand().name} <${runtimeConfig.public.appNotifyEmail}>`,
      to: email,
      subject: `You've been invited to join ${orgs[0].name}`,
      html: `
        <h2>You've been invited!</h2>
        <p>${escapeText(session.user.name || session.user.email)} has invited you to join <strong>${escapeText(orgs[0].name)}</strong> as a ${role}.</p>
        <p><a href="${inviteLink}" style="background-color: #000; color: #fff; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">Accept Invitation</a></p>
        <p>Or copy this link: ${inviteLink}</p>
        <p><small>This invitation expires on ${expiresAt.toLocaleDateString()}</small></p>
      `
    })
    
    if (response.error) {
      console.error(`Failed to send invitation email: ${response.error.message}`)
      throw createError({
        statusCode: 500,
        statusMessage: 'Failed to send invitation email',
        data: { details: response.error.message }
      })
    }
  } catch (error: any) {
    console.error('Error sending invitation email:', error)
    // Delete the invitation if email failed
    await db.delete(invitation).where(eq(invitation.id, invitationId))
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to send invitation email',
      data: { details: error.message }
    })
  }
  
  // Never the address: it is in the invitation itself
  await trace({ action: 'team.invited', subject: { type: 'organization', id: activeOrgId }, userId: session.user.id, facts: { role } })

  return {
    success: true,
    data: newInvitation[0],
    message: `Invitation sent to ${email}`
  }
})
