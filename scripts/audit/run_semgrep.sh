#!/usr/bin/env bash
# Semgrep SAST on */src (tests excluded). scripts/ and database/ are out of scope by design.
# semgrep_evaluate.py ignores PartialParsing errors (TS syntax limits); see scripts/audit/tests/.
# CI uses --strict.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

STRICT=0
for arg in "$@"; do
  case "${arg}" in
    --strict) STRICT=1 ;;
  esac
done

SAST_JSON="${AUDIT_RAW}/security-sast-semgrep.json"
SAST_LOG="${AUDIT_RAW}/security-sast-semgrep.txt"
mkdir -p "${AUDIT_RAW}"

scan_paths=()
for rel in backend/src frontend/src website/src; do
  if [[ -d "${REPO_ROOT}/${rel}" ]]; then
    scan_paths+=("${REPO_ROOT}/${rel}")
  fi
done

if ! command -v semgrep >/dev/null 2>&1 || [[ ${#scan_paths[@]} -eq 0 ]]; then
  {
    echo "STATUS: NOT_RUN"
    echo "semgrep not installed or scan paths missing"
  } > "${SAST_LOG}"
  echo '{"results":[],"errors":[]}' > "${SAST_JSON}"
  write_status_json "security-sast" "not_installed" "info" "semgrep not available"
  if [[ "${STRICT}" -eq 1 ]]; then
    echo "semgrep is required in CI (--strict)" >&2
    exit 1
  fi
  exit 0
fi

export SEMGREP_SEND_METRICS=off
semgrep --version > "${SAST_LOG}" 2>&1 || true

semgrep scan \
  --metrics=off \
  --disable-version-check \
  --config p/typescript \
  --config p/nodejs \
  --config p/security-audit \
  --exclude '**/*.test.ts' \
  --exclude '**/*.test.tsx' \
  --exclude 'scripts/audit' \
  --error \
  --json \
  --quiet \
  "${scan_paths[@]}" > "${SAST_JSON}" 2>> "${SAST_LOG}" || true

read -r sast_status finding_count error_count < <(
  python3 "${SCRIPT_DIR}/semgrep_evaluate.py" "${SAST_JSON}" | tr '\t' ' '
)

if [[ "${sast_status}" == "pass" ]]; then
  write_status_json "security-sast" "pass" "none" "Semgrep: findings=0 errors=0"
  exit 0
fi

if [[ "${sast_status}" == "findings" ]]; then
  write_status_json "security-sast" "fail" "high" "Semgrep: findings=${finding_count} errors=${error_count}"
  if [[ "${STRICT}" -eq 1 ]]; then
    echo "Semgrep reported ${finding_count} finding(s) — see ${SAST_JSON}" >&2
    exit 1
  fi
  exit 0
fi

write_status_json "security-sast" "fail" "high" "Semgrep: findings=${finding_count} errors=${error_count} (incomplete scan)"
if [[ "${STRICT}" -eq 1 ]]; then
  echo "Semgrep scan incomplete or errored — see ${SAST_LOG}" >&2
  exit 1
fi
exit 0