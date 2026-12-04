#!/usr/bin/env bash
# Optional deep security scan (manual). Fast scan is default in run_security_audit.sh.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

export AUDIT_SECURITY_MODE=deep

log_info "Running deep security audit (optional, slower)"
bash "${SCRIPT_DIR}/run_security_audit.sh"

DEEP_OUT="${AUDIT_RAW}/security-deep-notes.md"
{
  echo "# Deep security audit notes"
  echo
  echo "Mode: deep (manual)"
  echo "Fast scan remains the default for \`npm run audit\`."
  echo
  echo "## gitleaks / semgrep"
  echo "Use \`bash scripts/audit/run_gitleaks.sh\` and \`bash scripts/audit/run_semgrep.sh\` (tracked-tree gitleaks; semgrep on src)."
  bash "${SCRIPT_DIR}/run_gitleaks.sh" 2>&1 || true
  bash "${SCRIPT_DIR}/run_semgrep.sh" 2>&1 || true
} > "${DEEP_OUT}"

log_info "Deep security notes written to ${DEEP_OUT}"
exit 0
