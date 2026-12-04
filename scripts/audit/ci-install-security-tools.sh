#!/usr/bin/env bash
# Install pinned gitleaks + semgrep for CI (security-sast and audit-artifacts).
set -euo pipefail

GITLEAKS_VERSION="${GITLEAKS_VERSION:-8.30.1}"
SEMGREP_VERSION="${SEMGREP_VERSION:-1.97.0}"

if ! command -v gitleaks >/dev/null 2>&1; then
  tmp_dir="$(mktemp -d)"
  tarball="${tmp_dir}/gitleaks.tar.gz"
  curl -fsSL \
    "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" \
    -o "${tarball}"
  tar -xzf "${tarball}" -C "${tmp_dir}" gitleaks
  sudo mv "${tmp_dir}/gitleaks" /usr/local/bin/gitleaks
  rm -rf "${tmp_dir}"
fi
gitleaks version

if ! command -v semgrep >/dev/null 2>&1; then
  python3 -m pip install --disable-pip-version-check "semgrep==${SEMGREP_VERSION}"
fi
semgrep --version