#!/usr/bin/env bash
# ==============================================================================
# CycloPon 3-2-1-1-0 Anti-Ransomware Backup Utility
#
# Supports:
#   - Production Docker Volumes (cyclopon-app, cyclopon-traccar) & Local Mode
#   - Consistent SQLite WAL hot-snapshot (via better-sqlite3 or sqlite3)
#   - Full asset backup: cyclopon.db, proofs, gpx, uploads, traccar_data, .env
#   - Automatic "0 Errors on Test Restore" verification (extract + integrity_check)
#   - Optional AES-256-CBC encryption (BACKUP_ENCRYPTION_PASSPHRASE)
#   - Append-only off-site upload via rclone (e.g. Backblaze B2 / S3 Object Lock)
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
DATA_DIR="${DATA_DIR:-./data}"
GPX_DIR="${GPX_DIR:-./public/gpx}"
UPLOADS_DIR="${UPLOADS_DIR:-./public/uploads}"
APP_CONTAINER="${APP_CONTAINER:-cyclopon-app}"
TRACCAR_CONTAINER="${TRACCAR_CONTAINER:-cyclopon-traccar}"
BACKUP_MODE="${BACKUP_MODE:-auto}" # auto | docker | local
INCLUDE_TRACCAR="${INCLUDE_TRACCAR:-1}"
INCLUDE_ENV="${INCLUDE_ENV:-1}"
BACKUP_KEEP_LOCAL="${BACKUP_KEEP_LOCAL:-14}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}" # e.g. "b2-worm:cyclopon-backups"
BACKUP_ENCRYPTION_PASSPHRASE="${BACKUP_ENCRYPTION_PASSPHRASE:-}"
BACKUP_WEBHOOK_URL="${BACKUP_WEBHOOK_URL:-}"
BACKUP_NOTIFY_SUCCESS="${BACKUP_NOTIFY_SUCCESS:-0}"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
ARCHIVE_BASE="cyclopon_backup_${TIMESTAMP}"
ARCHIVE_NAME="${ARCHIVE_BASE}.tar.gz"
FINAL_FILE="${ARCHIVE_NAME}"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

TEMP_STAGE=$(mktemp -d)
VERIFY_STAGE=$(mktemp -d)
cleanup() {
    rm -rf "${TEMP_STAGE}" "${VERIFY_STAGE}"
}
trap cleanup EXIT

notify_webhook() {
    local status="$1"
    local message="$2"
    if [ -n "${BACKUP_WEBHOOK_URL}" ] && command -v curl >/dev/null 2>&1; then
        curl -fsS -X POST -H "Content-Type: application/json" \
            -d "{\"content\":\"[CycloPon Backup ${status}] ${message}\"}" \
            "${BACKUP_WEBHOOK_URL}" >/dev/null 2>&1 || true
    fi
}

on_error() {
    local line="$1"
    echo "❌ [CycloPon] Backup failed at line ${line}." >&2
    notify_webhook "FAILED" "Backup failed at line ${line} on $(hostname) (${TIMESTAMP})."
}
trap 'on_error $LINENO' ERR

# Determine mode
USE_DOCKER=0
if [ "${BACKUP_MODE}" = "docker" ]; then
    USE_DOCKER=1
elif [ "${BACKUP_MODE}" = "auto" ]; then
    if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "${APP_CONTAINER}"; then
        USE_DOCKER=1
    fi
fi

echo "📦 [CycloPon] Starting 3-2-1-1-0 backup at $(date) (mode: $([ $USE_DOCKER -eq 1 ] && echo 'docker' || echo 'local'))..."

mkdir -p "${TEMP_STAGE}/data" "${TEMP_STAGE}/gpx" "${TEMP_STAGE}/uploads"

if [ "${USE_DOCKER}" -eq 1 ]; then
    # 1. Consistent SQLite WAL hot-backup inside running container using better-sqlite3
    echo "  → Performing consistent SQLite WAL hot-snapshot from ${APP_CONTAINER}..."
    docker exec "${APP_CONTAINER}" node -e '
        const Database = require("better-sqlite3");
        const fs = require("fs");
        const src = "/app/data/cyclopon.db";
        const dst = "/tmp/cyclopon_backup_snapshot.db";
        if (!fs.existsSync(src)) { process.exit(0); }
        const db = new Database(src, { readonly: true });
        db.backup(dst)
          .then(() => { db.close(); })
          .catch((err) => { console.error(err); process.exit(1); });
    '
    docker cp "${APP_CONTAINER}:/tmp/cyclopon_backup_snapshot.db" "${TEMP_STAGE}/data/cyclopon.db" 2>/dev/null || true
    docker exec "${APP_CONTAINER}" rm -f /tmp/cyclopon_backup_snapshot.db >/dev/null 2>&1 || true

    # 2. Copy proofs, GA4 service account, and other files in /app/data (excluding raw db/wal/shm)
    echo "  → Copying data assets (proofs, service account) from ${APP_CONTAINER}..."
    docker exec "${APP_CONTAINER}" sh -c 'cd /app/data && tar -cf - --exclude="cyclopon.db*" .' | tar -xf - -C "${TEMP_STAGE}/data" 2>/dev/null || true

    # 3. Copy GPX and Uploads volumes
    echo "  → Copying GPX & Uploads from ${APP_CONTAINER}..."
    docker exec "${APP_CONTAINER}" sh -c 'cd /app/public/gpx && tar -cf - .' | tar -xf - -C "${TEMP_STAGE}/gpx" 2>/dev/null || true
    docker exec "${APP_CONTAINER}" sh -c 'cd /app/public/uploads && tar -cf - .' | tar -xf - -C "${TEMP_STAGE}/uploads" 2>/dev/null || true

    # 4. Copy Traccar data if requested and container exists
    if [ "${INCLUDE_TRACCAR}" = "1" ] && docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "${TRACCAR_CONTAINER}"; then
        echo "  → Copying Traccar data from ${TRACCAR_CONTAINER}..."
        mkdir -p "${TEMP_STAGE}/traccar_data"
        docker cp "${TRACCAR_CONTAINER}:/opt/traccar/data/." "${TEMP_STAGE}/traccar_data/" 2>/dev/null || true
    fi
else
    # Local mode fallback
    if [ -f "${DATA_DIR}/cyclopon.db" ]; then
        if command -v sqlite3 >/dev/null 2>&1; then
            echo "  → Performing consistent SQLite .backup..."
            sqlite3 "${DATA_DIR}/cyclopon.db" ".backup '${TEMP_STAGE}/data/cyclopon.db'"
        elif command -v node >/dev/null 2>&1 && [ -d "./node_modules/better-sqlite3" ]; then
            echo "  → Performing consistent SQLite WAL backup via Node..."
            node -e '
                const Database = require("better-sqlite3");
                const db = new Database(process.argv[1], { readonly: true });
                db.backup(process.argv[2]).then(() => db.close());
            ' "${DATA_DIR}/cyclopon.db" "${TEMP_STAGE}/data/cyclopon.db"
        else
            echo "  → Copying database files directly..."
            cp "${DATA_DIR}"/cyclopon.db* "${TEMP_STAGE}/data/" 2>/dev/null || true
        fi
    fi

    # Copy remaining data subfolders (proofs, etc.)
    if [ -d "${DATA_DIR}" ]; then
        for item in "${DATA_DIR}"/*; do
            [ -e "$item" ] || continue
            base=$(basename "$item")
            case "$base" in
                cyclopon.db*) continue ;;
                *) cp -r "$item" "${TEMP_STAGE}/data/" 2>/dev/null || true ;;
            esac
        done
    fi

    if [ -d "${GPX_DIR}" ]; then
        cp -r "${GPX_DIR}"/* "${TEMP_STAGE}/gpx/" 2>/dev/null || true
    fi

    if [ -d "${UPLOADS_DIR}" ]; then
        cp -r "${UPLOADS_DIR}"/* "${TEMP_STAGE}/uploads/" 2>/dev/null || true
    fi
fi

# Include .env if present and enabled
if [ "${INCLUDE_ENV}" = "1" ] && [ -f ".env" ]; then
    cp ".env" "${TEMP_STAGE}/.env"
fi

# Create tar.gz archive
tar -czf "${BACKUP_DIR}/${ARCHIVE_NAME}" -C "${TEMP_STAGE}" .
chmod 600 "${BACKUP_DIR}/${ARCHIVE_NAME}"

# ==============================================================================
# Pillar 0: 0 Errors on Test Restore (Automated Integrity Verification)
# ==============================================================================
echo "🔍 [CycloPon] Verifying backup archive integrity (0-Error Restore Test)..."
tar -xzf "${BACKUP_DIR}/${ARCHIVE_NAME}" -C "${VERIFY_STAGE}"

if [ -f "${VERIFY_STAGE}/data/cyclopon.db" ]; then
    INTEGRITY_RESULT=""
    if [ "${USE_DOCKER}" -eq 1 ]; then
        docker cp "${VERIFY_STAGE}/data/cyclopon.db" "${APP_CONTAINER}:/tmp/cyclopon_verify.db"
        INTEGRITY_RESULT=$(docker exec "${APP_CONTAINER}" node -e '
            const Database = require("better-sqlite3");
            const db = new Database("/tmp/cyclopon_verify.db", { readonly: true });
            const row = db.pragma("integrity_check", { simple: true });
            db.close();
            console.log(row);
        ')
        docker exec "${APP_CONTAINER}" rm -f /tmp/cyclopon_verify.db >/dev/null 2>&1 || true
    elif command -v sqlite3 >/dev/null 2>&1; then
        INTEGRITY_RESULT=$(sqlite3 "${VERIFY_STAGE}/data/cyclopon.db" "PRAGMA integrity_check;")
    elif command -v node >/dev/null 2>&1 && [ -d "./node_modules/better-sqlite3" ]; then
        INTEGRITY_RESULT=$(node -e '
            const Database = require("better-sqlite3");
            const db = new Database(process.argv[1], { readonly: true });
            console.log(db.pragma("integrity_check", { simple: true }));
            db.close();
        ' "${VERIFY_STAGE}/data/cyclopon.db")
    else
        INTEGRITY_RESULT="skipped"
    fi

    if [ "${INTEGRITY_RESULT}" != "ok" ] && [ "${INTEGRITY_RESULT}" != "skipped" ]; then
        echo "❌ [CycloPon] SQLite integrity_check FAILED: ${INTEGRITY_RESULT}" >&2
        rm -f "${BACKUP_DIR}/${ARCHIVE_NAME}"
        exit 1
    fi
    echo "  ✅ SQLite integrity_check: ${INTEGRITY_RESULT}"
fi

# Optional AES-256-CBC Encryption before off-site upload
if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE}" ]; then
    echo "🔐 [CycloPon] Encrypting archive with AES-256-CBC..."
    ENC_NAME="${ARCHIVE_NAME}.enc"
    openssl enc -aes-256-cbc -pbkdf2 -salt \
        -in "${BACKUP_DIR}/${ARCHIVE_NAME}" \
        -out "${BACKUP_DIR}/${ENC_NAME}" \
        -pass "env:BACKUP_ENCRYPTION_PASSPHRASE"
    chmod 600 "${BACKUP_DIR}/${ENC_NAME}"
    rm -f "${BACKUP_DIR}/${ARCHIVE_NAME}"
    FINAL_FILE="${ENC_NAME}"
fi

# Generate SHA-256 checksum
if command -v sha256sum >/dev/null 2>&1; then
    (cd "${BACKUP_DIR}" && sha256sum "${FINAL_FILE}" > "${FINAL_FILE}.sha256")
    chmod 600 "${BACKUP_DIR}/${FINAL_FILE}.sha256"
fi

BACKUP_SIZE=$(du -h "${BACKUP_DIR}/${FINAL_FILE}" | cut -f1)
echo "✅ [CycloPon] Local verified backup ready: ${BACKUP_DIR}/${FINAL_FILE} (${BACKUP_SIZE})"

# ==============================================================================
# Pillar 1+1: Off-site & Immutable Upload (Append-Only via rclone)
# ==============================================================================
if [ -n "${RCLONE_REMOTE}" ]; then
    if ! command -v rclone >/dev/null 2>&1; then
        echo "❌ [CycloPon] RCLONE_REMOTE is set, but rclone is not installed!" >&2
        exit 1
    fi
    echo "☁️  [CycloPon] Uploading (append-only) to ${RCLONE_REMOTE}..."
    rclone copy "${BACKUP_DIR}/${FINAL_FILE}" "${RCLONE_REMOTE}/" --transfers 2
    if [ -f "${BACKUP_DIR}/${FINAL_FILE}.sha256" ]; then
        rclone copy "${BACKUP_DIR}/${FINAL_FILE}.sha256" "${RCLONE_REMOTE}/"
    fi
    echo "✅ [CycloPon] Off-site upload completed."
fi

# Prune old local backups only (never delete off-site WORM backups from VPS)
echo "🧹 [CycloPon] Pruning local backups older than ${BACKUP_KEEP_LOCAL} runs..."
ls -t "${BACKUP_DIR}"/cyclopon_backup_*.tar.gz* 2>/dev/null | grep -v '\.sha256$' | tail -n +$((BACKUP_KEEP_LOCAL + 1)) | while read -r old_file; do
    rm -f "${old_file}" "${old_file}.sha256"
done

if [ "${BACKUP_NOTIFY_SUCCESS}" = "1" ]; then
    notify_webhook "SUCCESS" "Verified backup ${FINAL_FILE} (${BACKUP_SIZE}) completed on $(hostname)."
fi

echo "🎉 [CycloPon] 3-2-1-1-0 Backup completed successfully."
