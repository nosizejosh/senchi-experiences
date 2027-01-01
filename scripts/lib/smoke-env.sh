# Sourced by every bash step of the smoke test (BASH_ENV in smoke.yml), in CI and
# under scripts/smoke-step.mjs: every check a step runs is watched for rows it
# leaves behind (scripts/lib/leftovers.mjs, #1290)
case "${NODE_OPTIONS:-}" in
  *scripts/lib/leftovers.mjs*) ;;
  *) [ -f "$PWD/scripts/lib/leftovers.mjs" ] && export NODE_OPTIONS="${NODE_OPTIONS:-} --import file://$PWD/scripts/lib/leftovers.mjs" ;;
esac
true
