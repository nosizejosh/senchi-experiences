import { requireTester } from '../../utils/tester'

/**
 * GET /api/lab/me — the signed-in tester's own row (#279, D64). Answers even
 * when paused or before two-step sign-in is on, so /lab can say what to do;
 * MoMo details only once two-step sign-in is on. 404 for non-testers.
 */
export default defineEventHandler(async (event) => {
  const { user, tester } = await requireTester(event, { active: false, twoFactor: false })
  return {
    name: user.name,
    status: tester.status,
    twoFactor: tester.twoFactor,
    devices: tester.devices,
    agreementSignedOn: tester.agreementSignedOn,
    ...(tester.twoFactor ? { momoName: tester.momoName, momoNumber: tester.momoNumber, momoNetwork: tester.momoNetwork } : {})
  }
})
