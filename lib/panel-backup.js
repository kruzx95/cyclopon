'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const Database = require('better-sqlite3');

const SAFE_BACKUP_FILENAME_RE = /^cyclopon_panel_\d{8}_\d{6}\.tar\.gz(\.enc)?$/;
const MAX_LOCAL_PANEL_BACKUPS = 5;

let activeBackupPromise = null;

function padOctal(num, length) {
  return num.toString(8).padStart(length - 1, '0') + '\0';
}

function createTarHeader(relPath, size, mtimeMs) {
  const header = Buffer.alloc(512, 0);
  const cleanName = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  let namePart = cleanName;
  let prefixPart = '';

  if (Buffer.byteLength(cleanName) > 100) {
    const slashIdx = cleanName.lastIndexOf('/');
    if (slashIdx > 0) {
      prefixPart = cleanName.slice(0, slashIdx);
      namePart = cleanName.slice(slashIdx + 1);
    }
  }

  header.write(namePart.slice(0, 100), 0, 100, 'utf8');
  header.write(padOctal(0o644, 8), 100, 8, 'ascii');
  header.write(padOctal(0, 8), 108, 8, 'ascii');
  header.write(padOctal(0, 8), 116, 8, 'ascii');
  header.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  const mtimeSec = Math.floor((mtimeMs || Date.now()) / 1000);
  header.write(mtimeSec.toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
  header.fill(0x20, 148, 156); // Checksum placeholder spaces
  header.write('0', 156, 1, 'ascii'); // Regular file
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefixPart) {
    header.write(prefixPart.slice(0, 155), 345, 155, 'utf8');
  }

  let checksum = 0;
  for (let i = 0; i < 512; i++) {
    checksum += header[i];
  }
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

/**
 * Pure Node.js POSIX ustar + gzip archive builder (no shell execution).
 */
function buildTarGzBuffer(entries) {
  const chunks = [];
  for (const entry of entries) {
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    chunks.push(createTarHeader(entry.archivePath, dataBuf.length, entry.mtimeMs));
    chunks.push(dataBuf);
    const remainder = dataBuf.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  chunks.push(Buffer.alloc(1024, 0)); // EOF two 512-byte zero blocks
  return zlib.gzipSync(Buffer.concat(chunks), { level: 6 });
}

/**
 * OpenSSL 3.x compatible AES-256-CBC + PBKDF2-SHA256 encryption ("Salted__").
 * Can be decrypted by scripts/restore-verify.sh via `openssl enc -d -aes-256-cbc -pbkdf2`.
 */
function encryptOpenSslPbkdf2(plainBuf, passphrase) {
  const salt = crypto.randomBytes(8);
  const derived = crypto.pbkdf2Sync(String(passphrase), salt, 10000, 48, 'sha256');
  const key = derived.subarray(0, 32);
  const iv = derived.subarray(32, 48);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  return Buffer.concat([Buffer.from('Salted__', 'ascii'), salt, encrypted]);
}

function collectFilesRecursively(baseDir, archivePrefix, entries, excludedNames) {
  if (!fs.existsSync(baseDir)) return 0;
  let count = 0;

  function walk(currentDir, relPrefix) {
    const items = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const item of items) {
      if (excludedNames && excludedNames.has(item.name)) continue;
      if (item.name.startsWith('.')) continue;

      const fullPath = path.join(currentDir, item.name);
      const relPath = relPrefix ? `${relPrefix}/${item.name}` : item.name;
      if (item.isDirectory()) {
        walk(fullPath, relPath);
      } else if (item.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          entries.push({
            archivePath: `${archivePrefix}/${relPath}`,
            data: fs.readFileSync(fullPath),
            mtimeMs: stat.mtimeMs
          });
          count++;
        } catch (err) {
          if (err && err.code !== 'ENOENT') throw err;
        }
      }
    }
  }

  walk(baseDir, '');
  return count;
}

function formatUtcStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    '_' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

/**
 * Upload a buffer to Backblaze B2 using the Native HTTPS API.
 * Never logs or throws raw credentials.
 */
async function uploadBufferToB2({ keyId, appKey, bucketName, fileName, buffer }) {
  const basicAuth = Buffer.from(`${keyId}:${appKey}`, 'utf8').toString('base64');
  const authRes = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
    method: 'GET',
    headers: { Authorization: `Basic ${basicAuth}` }
  });
  if (!authRes.ok) {
    throw new Error(`Autentikasi Backblaze B2 gagal (HTTP ${authRes.status})`);
  }
  const authData = await authRes.json();

  let bucketId = authData.allowed?.bucketId || null;
  if (!bucketId) {
    const listRes = await fetch(`${authData.apiUrl}/b2api/v2/b2_list_buckets`, {
      method: 'POST',
      headers: {
        Authorization: authData.authorizationToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        accountId: authData.accountId,
        bucketName
      })
    });
    if (!listRes.ok) {
      throw new Error(`Gagal mencari bucket B2 "${bucketName}" (HTTP ${listRes.status})`);
    }
    const listData = await listRes.json();
    const matched = (listData.buckets || []).find((b) => b.bucketName === bucketName);
    if (!matched) {
      throw new Error(`Bucket B2 "${bucketName}" tidak ditemukan`);
    }
    bucketId = matched.bucketId;
  }

  const uploadUrlRes = await fetch(`${authData.apiUrl}/b2api/v2/b2_get_upload_url`, {
    method: 'POST',
    headers: {
      Authorization: authData.authorizationToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ bucketId })
  });
  if (!uploadUrlRes.ok) {
    throw new Error(`Gagal mendapatkan URL upload B2 (HTTP ${uploadUrlRes.status})`);
  }
  const uploadUrlData = await uploadUrlRes.json();

  const sha1Hex = crypto.createHash('sha1').update(buffer).digest('hex');
  const encodedName = fileName.split('/').map(encodeURIComponent).join('/');
  const uploadRes = await fetch(uploadUrlData.uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: uploadUrlData.authorizationToken,
      'X-Bz-File-Name': encodedName,
      'Content-Type': 'b2/x-auto',
      'Content-Length': String(buffer.length),
      'X-Bz-Content-Sha1': sha1Hex
    },
    body: buffer
  });
  if (!uploadRes.ok) {
    throw new Error(`Upload file ke B2 gagal (HTTP ${uploadRes.status})`);
  }
  return await uploadRes.json();
}

function getB2EnvConfig() {
  const keyId = (process.env.B2_KEY_ID || '').trim();
  const appKey = (process.env.B2_APP_KEY || '').trim();
  const bucketName = (process.env.B2_BUCKET_NAME || '').trim();
  if (!keyId || !appKey || !bucketName) return null;
  return { keyId, appKey, bucketName };
}

function getBackupEncryptionPassphrase() {
  return (process.env.BACKUP_ENCRYPTION_PASSPHRASE || '').trim();
}

function resolveSafeBackupPath(backupDir, filename) {
  if (!filename || typeof filename !== 'string' || !SAFE_BACKUP_FILENAME_RE.test(filename)) {
    return null;
  }
  const root = path.resolve(backupDir);
  const resolved = path.resolve(root, filename);
  if (!resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

function pruneOldPanelBackups(backupDir, keepCount = MAX_LOCAL_PANEL_BACKUPS) {
  if (!fs.existsSync(backupDir)) return;
  const archives = fs
    .readdirSync(backupDir)
    .filter((f) => SAFE_BACKUP_FILENAME_RE.test(f))
    .map((f) => ({
      name: f,
      mtimeMs: fs.statSync(path.join(backupDir, f)).mtimeMs
    }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const old of archives.slice(keepCount)) {
    fs.rmSync(path.join(backupDir, old.name), { force: true });
    fs.rmSync(path.join(backupDir, `${old.name}.sha256`), { force: true });
    fs.rmSync(path.join(backupDir, `${old.name}.meta.json`), { force: true });
  }
}

function readBackupHistory(backupDir) {
  if (!fs.existsSync(backupDir)) return [];
  const entries = fs
    .readdirSync(backupDir)
    .filter((f) => SAFE_BACKUP_FILENAME_RE.test(f))
    .map((filename) => {
      const filePath = path.join(backupDir, filename);
      const stat = fs.statSync(filePath);
      const metaPath = `${filePath}.meta.json`;
      let meta = {};
      if (fs.existsSync(metaPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        } catch {}
      }
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: meta.createdAt || stat.mtime.toISOString(),
        integrityOk: meta.integrityOk !== undefined ? Boolean(meta.integrityOk) : true,
        encrypted: Boolean(meta.encrypted || filename.endsWith('.enc')),
        sha256: meta.sha256 || null,
        b2Uploaded: Boolean(meta.b2Uploaded),
        b2Bucket: meta.b2Bucket || null,
        b2Error: meta.b2Error || null,
        counts: meta.counts || null
      };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return entries.slice(0, MAX_LOCAL_PANEL_BACKUPS);
}

async function createVerifiedBackup(options = {}) {
  if (activeBackupPromise) {
    const err = new Error('Proses backup sedang berjalan. Tunggu beberapa saat.');
    err.statusCode = 409;
    throw err;
  }

  const run = async () => {
    const rootDir = options.rootDir || path.join(__dirname, '..');
    const dataDir = options.dataDir || path.join(rootDir, 'data');
    const gpxDir = options.gpxDir || path.join(rootDir, 'public', 'gpx');
    const uploadsDir = options.uploadsDir || path.join(rootDir, 'public', 'uploads');
    const backupDir = options.backupDir || path.join(rootDir, 'backups', 'panel');
    const dbInstance = options.db;

    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

    const timestamp = formatUtcStamp(new Date());
    const tempSnapshotPath = path.join(backupDir, `.snapshot_${timestamp}_${process.pid}.db`);

    let integrityOk = false;
    let eventsCount = 0;
    let ridersCount = 0;

    try {
      // 1. Consistent online WAL snapshot (works with active WAL writers)
      const dbFilePath = path.join(dataDir, 'cyclopon.db');
      const liveDb = (dbInstance && typeof dbInstance.backup === 'function')
        ? dbInstance
        : (dbInstance && dbInstance.db && typeof dbInstance.db.backup === 'function' ? dbInstance.db : null);
      if (liveDb) {
        await liveDb.backup(tempSnapshotPath);
      } else {
        if (!fs.existsSync(dbFilePath)) {
          throw new Error('Berkas database cyclopon.db tidak ditemukan.');
        }
        const srcDb = new Database(dbFilePath, { readonly: true });
        try {
          await srcDb.backup(tempSnapshotPath);
        } finally {
          srcDb.close();
        }
      }

      // 2. Verify snapshot integrity (0 Errors on Test Restore)
      const verifyDb = new Database(tempSnapshotPath, { readonly: true });
      try {
        const integrity = verifyDb.pragma('integrity_check', { simple: true });
        if (integrity !== 'ok') {
          throw new Error(`SQLite integrity_check gagal: ${integrity}`);
        }
        integrityOk = true;
        try {
          eventsCount = verifyDb.prepare('SELECT COUNT(*) AS c FROM events').get()?.c || 0;
          ridersCount = verifyDb.prepare('SELECT COUNT(*) AS c FROM riders').get()?.c || 0;
        } catch {}
      } finally {
        verifyDb.close();
      }

      const entries = [];
      const dbBuffer = fs.readFileSync(tempSnapshotPath);
      entries.push({
        archivePath: 'data/cyclopon.db',
        data: dbBuffer,
        mtimeMs: Date.now()
      });

      // Exclude raw db files & server credentials (ga4-service-account.json) from web-downloadable backups
      const excludedDataFiles = new Set([
        'cyclopon.db',
        'cyclopon.db-wal',
        'cyclopon.db-shm',
        'cyclopon.db-journal',
        'ga4-service-account.json'
      ]);
      const dataAssetFiles = collectFilesRecursively(dataDir, 'data', entries, excludedDataFiles);
      const gpxFiles = collectFilesRecursively(gpxDir, 'gpx', entries);
      const uploadFiles = collectFilesRecursively(uploadsDir, 'uploads', entries);

      let archiveBuffer = buildTarGzBuffer(entries);
      const passphrase = options.encryptionPassphrase !== undefined
        ? options.encryptionPassphrase
        : getBackupEncryptionPassphrase();
      const encrypted = Boolean(passphrase);
      const b2Config = options.b2Config !== undefined ? options.b2Config : getB2EnvConfig();
      if (b2Config && !encrypted) {
        const err = new Error('Backup ke B2 dibatalkan: set BACKUP_ENCRYPTION_PASSPHRASE agar arsip terenkripsi sebelum diunggah.');
        err.statusCode = 400;
        throw err;
      }
      const filename = `cyclopon_panel_${timestamp}.tar.gz${encrypted ? '.enc' : ''}`;

      if (encrypted) {
        archiveBuffer = encryptOpenSslPbkdf2(archiveBuffer, passphrase);
      }

      const sha256 = crypto.createHash('sha256').update(archiveBuffer).digest('hex');
      const archivePath = path.join(backupDir, filename);
      fs.writeFileSync(archivePath, archiveBuffer, { mode: 0o600 });

      const shaContent = `${sha256}  ${filename}\n`;
      fs.writeFileSync(`${archivePath}.sha256`, shaContent, { mode: 0o600 });

      // 3. Optional Backblaze B2 upload over HTTPS
      let b2Uploaded = false;
      let b2Error = null;
      let b2Bucket = b2Config ? b2Config.bucketName : null;

      if (b2Config) {
        try {
          await uploadBufferToB2({
            ...b2Config,
            fileName: filename,
            buffer: archiveBuffer
          });
          await uploadBufferToB2({
            ...b2Config,
            fileName: `${filename}.sha256`,
            buffer: Buffer.from(shaContent, 'utf8')
          });
          b2Uploaded = true;
        } catch (err) {
          b2Error = err.message || 'Upload B2 gagal';
        }
      }

      const meta = {
        filename,
        sizeBytes: archiveBuffer.length,
        createdAt: new Date().toISOString(),
        integrityOk,
        encrypted,
        sha256,
        b2Uploaded,
        b2Bucket,
        b2Error,
        counts: {
          events: eventsCount,
          riders: ridersCount,
          dataAssetFiles,
          gpxFiles,
          uploadFiles
        }
      };

      fs.writeFileSync(`${archivePath}.meta.json`, JSON.stringify(meta, null, 2), { mode: 0o600 });
      pruneOldPanelBackups(backupDir, MAX_LOCAL_PANEL_BACKUPS);

      return meta;
    } finally {
      fs.rmSync(tempSnapshotPath, { force: true });
    }
  };

  activeBackupPromise = run();
  try {
    return await activeBackupPromise;
  } finally {
    activeBackupPromise = null;
  }
}

function getBackupStatus(backupDir) {
  const history = readBackupHistory(backupDir);
  return {
    isRunning: Boolean(activeBackupPromise),
    b2Configured: Boolean(getB2EnvConfig()),
    encryptionConfigured: Boolean(getBackupEncryptionPassphrase()),
    latest: history[0] || null,
    history
  };
}

module.exports = {
  SAFE_BACKUP_FILENAME_RE,
  buildTarGzBuffer,
  encryptOpenSslPbkdf2,
  createVerifiedBackup,
  getBackupStatus,
  resolveSafeBackupPath
};
