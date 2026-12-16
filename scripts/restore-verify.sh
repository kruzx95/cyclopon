#!/usr/bin/env bash
# ==============================================================================
# CycloPon 0-Error Restore Verification & Recovery Script
# Usage:
#   ./scripts/restore-verify.sh <backup_file.tar.gz|backup_file.tar.gz.enc> [--restore-dir <path>]
# ==============================================================================

set -euo pipefail

if [ $# -lt 1 ]; then
    echo "Usage: $0 <backup_file.tar.gz|backup_file.tar.gz.enc> [--restore-dir <path>]"
    exit 1
fi

BACKUP_FILE="$1"
RESTORE_DIR=""

if [ "${2:-}" = "--restore-dir" ] && [ -n "${3:-}" ]; then
    RESTORE_DIR="$3"
fi

if [ ! -f "${BACKUP_FILE}" ]; then
    echo "❌ File not found: ${BACKUP_FILE}" >&2
    exit 1
fi

# 1. Verify SHA-256 checksum if present
if [ -f "${BACKUP_FILE}.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
    echo "🔍 Verifying SHA-256 checksum..."
    (cd "$(dirname "${BACKUP_FILE}")" && sha256sum -c "$(basename "${BACKUP_FILE}").sha256")
fi

WORK_DIR=$(mktemp -d)
cleanup() {
    rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

TAR_PATH="${BACKUP_FILE}"

# 2. Decrypt if .enc
if [[ "${BACKUP_FILE}" == *.enc ]]; then
    if [ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
        echo "❌ Encrypted backup detected. Set BACKUP_ENCRYPTION_PASSPHRASE env var first." >&2
        exit 1
    fi
    echo "🔓 Decrypting backup archive..."
    TAR_PATH="${WORK_DIR}/decrypted.tar.gz"
    openssl enc -d -aes-256-cbc -pbkdf2 \
        -in "${BACKUP_FILE}" \
        -out "${TAR_PATH}" \
        -pass "env:BACKUP_ENCRYPTION_PASSPHRASE"
fi

# 3. Extract
EXTRACT_DIR="${RESTORE_DIR:-${WORK_DIR}/extracted}"
mkdir -p "${EXTRACT_DIR}"
echo "📦 Extracting archive to ${EXTRACT_DIR}..."
tar -xzf "${TAR_PATH}" -C "${EXTRACT_DIR}"

# 4. Verify SQLite database integrity & row counts
DB_PATH="${EXTRACT_DIR}/data/cyclopon.db"
if [ ! -f "${DB_PATH}" ]; then
    echo "❌ cyclopon.db missing inside backup!" >&2
    exit 1
fi

echo "🧪 Running SQLite PRAGMA integrity_check..."
if command -v sqlite3 >/dev/null 2>&1; then
    RESULT=$(sqlite3 "${DB_PATH}" "PRAGMA integrity_check;")
    if [ "${RESULT}" != "ok" ]; then
        echo "❌ integrity_check FAILED: ${RESULT}" >&2
        exit 1
    fi
    echo "  ✅ PRAGMA integrity_check: ok"
    sqlite3 "${DB_PATH}" "SELECT 'events: ' || COUNT(*) FROM events; SELECT 'riders: ' || COUNT(*) FROM riders;" 2>/dev/null || true
elif command -v node >/dev/null 2>&1 && [ -d "./node_modules/better-sqlite3" ]; then
    node -e '
        const Database = require("better-sqlite3");
        const db = new Database(process.argv[1], { readonly: true });
        const check = db.pragma("integrity_check", { simple: true });
        if (check !== "ok") {
            console.error("❌ integrity_check FAILED:", check);
            process.exit(1);
        }
        console.log("  ✅ PRAGMA integrity_check: ok");
        try {
            const events = db.prepare("SELECT COUNT(*) AS c FROM events").get().c;
            const riders = db.prepare("SELECT COUNT(*) AS c FROM riders").get().c;
            console.log(`  📊 Rows -> events: ${events}, riders: ${riders}`);
        } catch (_) {}
        db.close();
    ' "${DB_PATH}"
else
    echo "⚠️  Neither sqlite3 nor better-sqlite3 found on host; skipping DB query check."
fi

GPX_COUNT=$(find "${EXTRACT_DIR}/gpx" -type f 2>/dev/null | wc -l | tr -d ' ')
UPLOAD_COUNT=$(find "${EXTRACT_DIR}/uploads" -type f 2>/dev/null | wc -l | tr -d ' ')
echo "  📁 Files -> gpx: ${GPX_COUNT}, uploads: ${UPLOAD_COUNT}"
echo "🎉 Restore verification PASSED with 0 errors."
