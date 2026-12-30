#!/usr/bin/env node
'use strict';

/**
 * CycloPon Air-Gapped Pull Backup (Layer 3)
 *
 * Pulls the latest verified backup archive + .sha256 from the production VPS
 * to your local machine (or secondary server) via SSH/SCP.
 * Because this uses a PULL pattern, the VPS holds zero credentials to your PC.
 *
 * Environment variables (or .env):
 *   VPS_HOST          - SSH host or user@ip (e.g. root@123.45.67.89)
 *   VPS_PORT          - SSH port (default: 22)
 *   VPS_BACKUP_DIR    - Remote backup folder (default: /root/cyclopon/backups)
 *   LOCAL_PULL_DIR    - Local destination folder (default: ./backups/pulled)
 *   PULL_KEEP_LOCAL   - Number of pulled archives to retain locally (default: 30)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
require('dotenv').config();

const VPS_HOST = process.env.VPS_HOST || process.env.DEPLOY_HOST || 'ubuntu@43.163.6.21';
const VPS_PORT = String(process.env.VPS_PORT || process.env.DEPLOY_PORT || '22');
const VPS_BACKUP_DIR = process.env.VPS_BACKUP_DIR || '/var/backups/cyclopon';
const LOCAL_PULL_DIR = path.resolve(process.env.LOCAL_PULL_DIR || './backups/pulled');
const PULL_KEEP_LOCAL = Math.max(1, Number(process.env.PULL_KEEP_LOCAL || 30));

if (!VPS_HOST) {
    console.error('❌ VPS_HOST belum diatur. Contoh:');
    console.error('   $env:VPS_HOST="root@IP_VPS_SUMOPOD"; npm run backup:pull');
    process.exit(1);
}

fs.mkdirSync(LOCAL_PULL_DIR, { recursive: true });

function runSsh(remoteCmd) {
    return execFileSync('ssh', ['-p', VPS_PORT, VPS_HOST, remoteCmd], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit']
    }).trim();
}

function runScp(remoteFile, localPath) {
    execFileSync('scp', ['-P', VPS_PORT, `${VPS_HOST}:${remoteFile}`, localPath], {
        stdio: 'inherit'
    });
}

function sha256File(filePath) {
    const hash = crypto.createHash('sha256');
    hash.update(fs.readFileSync(filePath));
    return hash.digest('hex');
}

console.log(`🔄 [Pull Backup] Checking latest backup on ${VPS_HOST}:${VPS_BACKUP_DIR}...`);

const latestFile = runSsh(
    `ls -t "${VPS_BACKUP_DIR}"/cyclopon_backup_*.tar.gz* 2>/dev/null | grep -v '\\.sha256$' | head -n 1`
);

if (!latestFile) {
    console.error('❌ Tidak ada file backup ditemukan di VPS.');
    process.exit(1);
}

const fileName = path.basename(latestFile);
const localDest = path.join(LOCAL_PULL_DIR, fileName);

if (fs.existsSync(localDest)) {
    console.log(`✅ Backup terbaru sudah ada secara lokal: ${localDest}`);
    process.exit(0);
}

console.log(`⬇️  Downloading ${fileName}...`);
runScp(latestFile, localDest);

const hasSha = runSsh(`[ -f "${latestFile}.sha256" ] && echo "yes" || echo "no"`);
if (hasSha === 'yes') {
    const localShaPath = `${localDest}.sha256`;
    runScp(`${latestFile}.sha256`, localShaPath);
    const expected = fs.readFileSync(localShaPath, 'utf8').trim().split(/\s+/)[0];
    const actual = sha256File(localDest);
    if (expected !== actual) {
        console.error(`❌ Checksum mismatch! Expected ${expected}, got ${actual}`);
        fs.unlinkSync(localDest);
        process.exit(1);
    }
    console.log(`✅ SHA-256 verified: ${actual}`);
}

// Prune old local pulled backups
const pulledFiles = fs
    .readdirSync(LOCAL_PULL_DIR)
    .filter((f) => f.startsWith('cyclopon_backup_') && !f.endsWith('.sha256'))
    .map((f) => ({
        name: f,
        mtime: fs.statSync(path.join(LOCAL_PULL_DIR, f)).mtimeMs
    }))
    .sort((a, b) => b.mtime - a.mtime);

for (const old of pulledFiles.slice(PULL_KEEP_LOCAL)) {
    fs.rmSync(path.join(LOCAL_PULL_DIR, old.name), { force: true });
    fs.rmSync(path.join(LOCAL_PULL_DIR, `${old.name}.sha256`), { force: true });
}

console.log(`🎉 [Pull Backup] Tersimpan aman di: ${localDest}`);
