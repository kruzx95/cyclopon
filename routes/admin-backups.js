'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db/database');
const { requireAdminAuth, recordAdminAudit } = require('../lib/admin-auth');
const { getClientIp } = require('../lib/event-access');
const {
  createVerifiedBackup,
  getBackupStatus,
  resolveSafeBackupPath
} = require('../lib/panel-backup');

const router = express.Router();
const defaultBackupDir = path.join(__dirname, '..', 'backups', 'panel');

router.use(requireAdminAuth);

// GET /api/admin/backups/status — Return panel backup status and recent history (no secrets)
router.get('/status', (req, res) => {
  try {
    const status = getBackupStatus(defaultBackupDir);
    res.json({ success: true, ...status });
  } catch (err) {
    console.error('[Admin Backups] Status error:', err);
    res.status(500).json({ error: 'Gagal membaca status backup.' });
  }
});

// POST /api/admin/backups/run — Create a verified SQLite WAL + asset snapshot (and upload to B2 if configured)
router.post('/run', async (req, res) => {
  try {
    const result = await createVerifiedBackup({
      db: db.db || db,
      backupDir: defaultBackupDir
    });
    recordAdminAudit(
      'BACKUP_CREATE',
      req.headers['x-forwarded-for'] || 'admin',
      getClientIp(req),
      `file=${result.filename} size=${result.sizeBytes} b2=${result.b2Uploaded}`
    );
    const status = getBackupStatus(defaultBackupDir);
    res.json({
      success: true,
      backup: result,
      ...status
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    console.error('[Admin Backups] Run error:', err);
    res.status(statusCode).json({
      error: statusCode < 500 ? (err.message || 'Permintaan tidak valid.') : 'Gagal membuat backup.'
    });
  }
});

// GET /api/admin/backups/download/:filename — Securely download a verified panel backup archive
router.get('/download/:filename', (req, res) => {
  const safePath = resolveSafeBackupPath(defaultBackupDir, req.params.filename);
  if (!safePath) {
    return res.status(400).json({ error: 'Nama berkas backup tidak valid.' });
  }
  if (!fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Berkas backup tidak ditemukan.' });
  }

  recordAdminAudit(
    'BACKUP_DOWNLOAD',
    'admin',
    getClientIp(req),
    `file=${path.basename(safePath)}`
  );

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(safePath)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(safePath);
});

module.exports = router;
