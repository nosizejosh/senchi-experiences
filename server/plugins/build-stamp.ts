/**
 * Reads the build's date as the server starts, never later: a rebuild rewrites
 * `.output` under a running server, which must go on naming the build it runs
 * (#1362, D521).
 */
import { readBuildStamp } from '../utils/buildStamp'

const stamp = readBuildStamp(process.argv[1])

/** Used by /api/health */
export const buildStamp = () => stamp

export default defineNitroPlugin(() => {})
