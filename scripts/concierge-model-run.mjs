#!/usr/bin/env node
/**
 * How the Concierge model test workflow starts the test (#1171). The models
 * someone typed arrive in MODELS, are checked against the list and go to the
 * test as one argument, with no shell in between. Every other argument is
 * passed on; --models is refused, so MODELS is the only way to name them:
 *
 *   MODELS=openai:gpt-6-luna node scripts/concierge-model-run.mjs --site http://localhost:3000 --out model-test
 */
import { execFileSync } from 'node:child_process'
import { modelTestArgs } from './lib/concierge-models.mjs'

let args
try {
  args = modelTestArgs(process.env.MODELS, process.argv.slice(2))
}
catch (e) {
  console.error(e.message)
  process.exit(2)
}
try {
  execFileSync(process.execPath, args, { stdio: 'inherit' })
}
catch (e) {
  // The test has said why; its exit code is the step's
  process.exit(e.status ?? 1)
}
