import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { beginRun } from '../../../utils/starter'
import { STARTER_QUEUE } from '../../../utils/starterImport'

/** POST /api/admin/starter/import — reads the open data in, as a job of a few minutes (#1306, D480). Sys-admins with two-step sign-in. 409 while one runs */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const boss = await usePgBoss()
  const run = await beginRun(me.id)
  await boss.send(STARTER_QUEUE, { run }, { retryLimit: 0, expireInSeconds: 3600, heartbeatSeconds: 60 })
  return { run }
})
