#!/usr/bin/env bash
# Scan the Git-tracked working tree with gitleaks (no full history). CI uses --strict.
if [ -z "${BASH_VERSION:-}" ]; then
  exec bash "$0" "$@"
fi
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

GITLEAKS_JSON="${AUDIT_RAW}/security-gitleaks.json"
GITLEAKS_LOG="${AUDIT_RAW}/security-gitleaks.txt"
mkdir -p "${AUDIT_RAW}"

if ! command -v gitleaks >/dev/null 2>&1; then
  {
    echo "STATUS: NOT_RUN"
    echo "gitleaks not installed"
  } > "${GITLEAKS_LOG}"
  echo '[]' > "${GITLEAKS_JSON}"
  write_status_json "security-gitleaks" "not_installed" "info" "gitleaks not available"
  if [[ "${STRICT}" -eq 1 ]]; then
    echo "gitleaks is required in CI (--strict)" >&2
    exit 1
  fi
  exit 0
fi

if ! command -v git >/dev/null 2>&1; then
  echo "git is required for gitleaks tracked-tree scan" >&2
  write_status_json "security-gitleaks" "error" "high" "git not available"
  if [[ "${STRICT}" -eq 1 ]]; then
    exit 1
  fi
  exit 0
fi

SCAN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/gitleaks-wt.XXXXXX")" || exit 1
trap 'rm -rf -- "${SCAN_DIR}"' EXIT

if ! git -C "${REPO_ROOT}" ls-files --cached --deduplicate -z | while IFS= read -r -d '' rel; do
  src="${REPO_ROOT}/${rel}"
  [[ -f "${src}" && ! -L "${src}" ]] || continue
  parent="$(CDPATH='' cd -P -- "${src%/*}" && printf '%s/' "$PWD")" || exit 2
  case "${parent}" in
    "${REPO_ROOT}"/*) ;;
    *) continue ;;
  esac
  dest="${SCAN_DIR}/${rel}"
  mkdir -p -- "${dest%/*}" && cp -- "${src}" "${dest}" || exit 2
done; then
  echo "Failed to prepare tracked working tree for gitleaks" >&2
  write_status_json "security-gitleaks" "error" "high" "tracked-tree preparation failed"
  if [[ "${STRICT}" -eq 1 ]]; then
    exit 1
  fi
  exit 0
fi

if [[ -f "${REPO_ROOT}/.gitleaks.toml" ]]; then
  cp -- "${REPO_ROOT}/.gitleaks.toml" "${SCAN_DIR}/.gitleaks.toml"
elif [[ ! -f "${SCAN_DIR}/.gitleaks.toml" ]]; then
  echo "Missing .gitleaks.toml in repository root" >&2
  write_status_json "security-gitleaks" "error" "high" "missing .gitleaks.toml"
  if [[ "${STRICT}" -eq 1 ]]; then
    exit 1
  fi
  exit 0
fi

gitleaks detect \
  --no-banner \
  --no-git \
  --source "${SCAN_DIR}" \
  --config "${SCAN_DIR}/.gitleaks.toml" \
  --redact \
  --report-format json \
  --report-path "${GITLEAKS_JSON}" \
  > "${GITLEAKS_LOG}" 2>&1
rc=$?

if [[ ! -s "${GITLEAKS_JSON}" ]]; then
  echo '[]' > "${GITLEAKS_JSON}"
fi

leak_count="$(python3 - "${GITLEAKS_JSON}" <<'PY'
import json
import sys
from pathlib import Path
path = Path(sys.argv[1])
try:
    data = json.loads(path.read_text(encoding="utf-8"))
except json.JSONDecodeError:
    print(0)
    raise SystemExit
print(len(data) if isinstance(data, list) else 0)
PY
)"

if [[ "${rc}" -eq 0 && "${leak_count}" -eq 0 ]]; then
  write_status_json "security-gitleaks" "pass" "none" "Gitleaks completed (0 leaks)"
  exit 0
fi

write_status_json "security-gitleaks" "fail" "critical" "Gitleaks reported potential leaks (${leak_count})"
if [[ "${STRICT}" -eq 1 ]]; then
  echo "Gitleaks: ${leak_count} potential leak(s) — see ${GITLEAKS_LOG}" >&2
  exit 1
fi
exit 0