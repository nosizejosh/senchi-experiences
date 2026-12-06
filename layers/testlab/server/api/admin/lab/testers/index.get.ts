import { asc, eq } from 'drizzle-orm'
import { tester, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/** GET /api/admin/lab/testers — sys-admins only (#279): every tester with their account */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  return getAdminDB()
    .select({
      id: tester.id, status: tester.status, devices: tester.devices, momoName: tester.momoName, momoNumber: tester.momoNumber,
      momoNetwork: tester.momoNetwork, agreementSignedOn: tester.agreementSignedOn, notes: tester.notes, createdAt: tester.createdAt,
      name: userTable.name, email: userTable.email, twoFactor: userTable.twoFactorEnabled
    })
    .from(tester)
    .innerJoin(userTable, eq(userTable.id, tester.userId))
    .orderBy(asc(userTable.name))
})
