const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const db = require('../db/database');
const { requireAdminAuth } = require('../lib/admin-auth');
const { getClientIp } = require('../lib/event-access');
const { buildJerseyReport, renderJerseyXlsx } = require('../lib/jersey-export');
const { XLSX_MIME, getJakartaDateYmd } = require('../lib/xlsx');

const publicRouter = express.Router();
const adminRouter = express.Router();

adminRouter.use(requireAdminAuth);

const proofDir = path.join(__dirname, '..', 'data', 'jersey-proofs');
const imageDir = path.join(__dirname, '..', 'public', 'uploads', 'jersey');
for (const dir of [proofDir, imageDir]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const PROOF_EXTS = new Set(['.jpg', '.jpeg', '.png', '.pdf']);
const PROOF_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const DEFAULTS = {
  title: 'Pembelian Jersey Mandiri',
  subtitle: 'Pre-order resmi jersey event untuk peserta dan umum.',
  price: 200000,
  is_open: 1,
  available_sizes: 'L, XL',
  bank_name: 'MANDIRI TASPEN',
  account_number: '2013162773',
  account_holder: 'DEVIN FADLULLAH',
  admin_whatsapp: '082215739924',
  pickup_note: 'Simpan Nota Bukti Pre-Order (Kode Order & QR) untuk ditunjukkan kepada panitia saat pengambilan jersey.'
};

function cleanStr(val, maxLen = 500) {
  if (val == null) return '';
  return String(val).trim().slice(0, maxLen);
}

function normalizePhoneDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

function parseSizeOptions(raw) {
  const source = raw != null && String(raw).trim() !== '' ? String(raw) : DEFAULTS.available_sizes;
  const seen = new Set();
  const list = [];
  for (const part of source.split(',')) {
    const val = part.trim().toUpperCase().slice(0, 12);
    if (val && !seen.has(val)) {
      seen.add(val);
      list.push(val);
    }
  }
  return list.length > 0 ? list : ['L', 'XL'];
}

function parseImageGallery(cfg = {}) {
  const list = [];
  const seen = new Set();
  const pushUrl = (raw) => {
    const val = cleanStr(raw, 300);
    if (val && val.startsWith('/uploads/jersey/') && !seen.has(val)) {
      seen.add(val);
      list.push(val);
    }
  };
  if (cfg.image_gallery) {
    try {
      const parsed = JSON.parse(cfg.image_gallery);
      if (Array.isArray(parsed)) parsed.forEach(pushUrl);
    } catch {}
  }
  if (cfg.image_path) pushUrl(cfg.image_path);
  return list;
}

const MAX_JERSEY_GALLERY = 8;

function persistJerseyGallery(urls) {
  const clean = [];
  const seen = new Set();
  for (const raw of (urls || [])) {
    const val = cleanStr(raw, 300);
    if (val && val.startsWith('/uploads/jersey/') && !seen.has(val)) {
      seen.add(val);
      clean.push(val);
    }
  }
  const primary = clean[0] || null;
  db.updateJerseyGallery.run({
    image_path: primary,
    image_gallery: JSON.stringify(clean)
  });
  return clean;
}

function unlinkJerseyAsset(publicUrl) {
  if (!publicUrl) return;
  const oldName = path.basename(String(publicUrl));
  const oldFull = path.resolve(imageDir, oldName);
  if (oldFull.startsWith(imageDir + path.sep)) cleanupFile(oldFull);
}

function normalizeConfig(cfg = {}) {
  const sizes = parseSizeOptions(cfg.available_sizes);
  const priceNum = Number(cfg.price);
  const gallery = parseImageGallery(cfg);
  return {
    title: cleanStr(cfg.title, 120) || DEFAULTS.title,
    subtitle: cleanStr(cfg.subtitle, 300) || DEFAULTS.subtitle,
    price: Number.isInteger(priceNum) && priceNum >= 1000 ? priceNum : DEFAULTS.price,
    is_open: Number(cfg.is_open ?? 1) === 1,
    available_sizes: sizes.join(', '),
    size_options: sizes,
    bank_name: cleanStr(cfg.bank_name, 80) || DEFAULTS.bank_name,
    account_number: cleanStr(cfg.account_number, 60) || DEFAULTS.account_number,
    account_holder: cleanStr(cfg.account_holder, 120) || DEFAULTS.account_holder,
    admin_whatsapp: cleanStr(cfg.admin_whatsapp, 30) || DEFAULTS.admin_whatsapp,
    image_url: gallery[0] || null,
    image_urls: gallery,
    pickup_note: cleanStr(cfg.pickup_note, 400) || DEFAULTS.pickup_note,
    updated_at: cfg.updated_at || null
  };
}

function makeUploadStorage(destDir, prefix, allowedExts) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = allowedExts.has(ext) ? ext : '.bin';
      const rand = crypto.randomBytes(6).toString('hex');
      cb(null, `${prefix}-${Date.now()}-${rand}${safeExt}`);
    }
  });
}

const uploadProof = multer({
  storage: makeUploadStorage(proofDir, 'jersey-proof', PROOF_EXTS),
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (PROOF_EXTS.has(ext) && (!mime || PROOF_MIMES.has(mime) || mime === 'application/octet-stream')) {
      return cb(null, true);
    }
    const err = new Error('Format bukti transfer harus JPG, PNG, atau PDF.');
    err.status = 400;
    return cb(err);
  },
  limits: { fileSize: 10 * 1024 * 1024 }
});

const uploadProductImage = multer({
  storage: makeUploadStorage(imageDir, 'jersey-photo', IMAGE_EXTS),
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (IMAGE_EXTS.has(ext) && (!mime || IMAGE_MIMES.has(mime) || mime === 'application/octet-stream')) {
      return cb(null, true);
    }
    const err = new Error('Format gambar jersey harus JPG, PNG, atau WEBP.');
    err.status = 400;
    return cb(err);
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

function hasValidFileSignature(filePath, ext) {
  let fd;
  try {
    const buf = Buffer.alloc(12);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    if (bytesRead < 4) return false;

    if (ext === '.jpg' || ext === '.jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (ext === '.png') {
      return bytesRead >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    }
    if (ext === '.pdf') {
      return buf.subarray(0, 4).toString('ascii') === '%PDF';
    }
    if (ext === '.webp') {
      return bytesRead >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP';
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function cleanupFile(fileOrPath) {
  const target = typeof fileOrPath === 'string' ? fileOrPath : fileOrPath?.path;
  if (!target) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {}
}

function safeTokenEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb || sa.length !== sb.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(sa, 'utf8'), Buffer.from(sb, 'utf8'));
  } catch {
    return false;
  }
}

function mapUploadErrorMessage(uploadErr, defaultMsg) {
  const rawMsg = String(uploadErr?.message || '');
  if (uploadErr?.code === 'LIMIT_FILE_SIZE') {
    return 'Ukuran berkas melebihi batas maksimal yang diizinkan.';
  }
  if (/unexpected end of form|multipart|part ended/i.test(rawMsg)) {
    return 'Pengunggahan berkas terputus sebelum selesai. Pastikan koneksi stabil, pilih ulang berkas, lalu kirim lagi.';
  }
  return rawMsg || defaultMsg;
}

// IP Rate limiter for public pre-order creation (30 req/min)
const submitRateMap = new Map();
const rateTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of submitRateMap.entries()) {
    if (now - rec.resetTime > 60000) submitRateMap.delete(ip);
  }
}, 60000);
if (rateTimer.unref) rateTimer.unref();

function submitRateLimiter(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  let rec = submitRateMap.get(ip);
  if (!rec || now - rec.resetTime > 60000) {
    rec = { count: 1, resetTime: now };
    submitRateMap.set(ip, rec);
  } else {
    rec.count += 1;
  }
  if (rec.count > 30) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan pengiriman pesanan. Silakan tunggu sebentar.' });
  }
  return next();
}

function buildReceiptPayload(order, cfg) {
  return {
    order_code: order.order_code,
    receipt_token: order.receipt_token,
    buyer_name: order.buyer_name,
    whatsapp: order.whatsapp,
    address: order.address,
    jersey_size: order.jersey_size,
    qty: Number(order.qty || 1),
    unit_price: Number(order.unit_price || cfg.price),
    total_amount: Number(order.total_amount || cfg.price),
    sender_account: order.sender_account,
    payment_status: order.payment_status,
    pickup_status: order.pickup_status,
    picked_up_at: order.picked_up_at || null,
    created_at: order.created_at,
    title: cfg.title,
    bank_name: cfg.bank_name,
    account_number: cfg.account_number,
    account_holder: cfg.account_holder,
    admin_whatsapp: cfg.admin_whatsapp,
    pickup_note: cfg.pickup_note,
    image_url: cfg.image_url
  };
}

// ── Public Routes ──

publicRouter.get('/info', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const cfg = normalizeConfig(db.getJerseyConfig.get() || {});
  res.json(cfg);
});

publicRouter.post('/orders', submitRateLimiter, (req, res) => {
  uploadProof.single('payment_proof')(req, res, (uploadErr) => {
    if (uploadErr) {
      cleanupFile(req.file);
      return res.status(uploadErr.status || 400).json({
        error: mapUploadErrorMessage(uploadErr, 'Gagal memproses berkas bukti transfer.')
      });
    }

    const body = req.body || {};
    const fail = (status, message) => {
      cleanupFile(req.file);
      return res.status(status).json({ error: message });
    };

    try {
      const cfg = normalizeConfig(db.getJerseyConfig.get() || {});
      if (!cfg.is_open) {
        return fail(403, 'Pre-order pembelian jersey mandiri sedang ditutup oleh panitia.');
      }

      const buyerName = cleanStr(body.buyer_name, 120);
      const whatsapp = cleanStr(body.whatsapp, 30);
      const address = cleanStr(body.address, 500);
      const jerseySize = cleanStr(body.jersey_size, 12).toUpperCase();
      const qtyRaw = body.qty == null || body.qty === '' ? 1 : Number(body.qty);
      const senderAccount = cleanStr(body.sender_account, 120);

      if (!buyerName) return fail(400, 'Nama lengkap pembeli wajib diisi.');
      const waDigits = normalizePhoneDigits(whatsapp);
      if (waDigits.length < 9 || waDigits.length > 16) {
        return fail(400, 'Nomor WhatsApp aktif tidak valid (minimal 9 digit angka).');
      }
      if (!address) return fail(400, 'Alamat lengkap pembeli wajib diisi.');
      if (!cfg.size_options.includes(jerseySize)) {
        return fail(400, `Pilihan ukuran jersey wajib dipilih (${cfg.size_options.join(' atau ')}).`);
      }
      if (!Number.isInteger(qtyRaw) || qtyRaw < 1 || qtyRaw > 20) {
        return fail(400, 'Jumlah pesanan minimal 1 pcs dan maksimal 20 pcs per transaksi.');
      }
      if (!senderAccount) {
        return fail(400, 'Nomor rekening / nama pengirim wajib diisi untuk verifikasi transfer.');
      }
      if (!req.file) {
        return fail(400, 'Bukti transfer pembayaran wajib diunggah (JPG, PNG, atau PDF, maks 10 MB).');
      }

      const uploadedExt = path.extname(req.file.filename || req.file.originalname || '').toLowerCase();
      if (!hasValidFileSignature(req.file.path, uploadedExt)) {
        return fail(400, 'Isi berkas bukti transfer tidak sesuai format JPG, PNG, atau PDF yang valid.');
      }

      const unitPrice = cfg.price;
      const totalAmount = unitPrice * qtyRaw;
      const receiptToken = crypto.randomBytes(8).toString('hex');

      const insertTx = db.db.transaction(() => {
        const latestCfg = normalizeConfig(db.getJerseyConfig.get() || {});
        if (!latestCfg.is_open) {
          const err = new Error('Pre-order pembelian jersey mandiri baru saja ditutup.');
          err.status = 403;
          throw err;
        }
        const seqRow = db.getMaxJerseyOrderSeq.get();
        const nextNum = Number(seqRow?.max_seq || 0) + 1;
        const orderCode = `JRS-${String(nextNum).padStart(3, '0')}`;

        const info = db.createJerseyOrder.run({
          order_code: orderCode,
          receipt_token: receiptToken,
          buyer_name: buyerName,
          whatsapp,
          address,
          jersey_size: jerseySize,
          qty: qtyRaw,
          unit_price: unitPrice,
          total_amount: totalAmount,
          sender_account: senderAccount,
          payment_proof_path: req.file.filename,
          payment_proof_original_name: cleanStr(req.file.originalname, 200),
          payment_proof_mime: cleanStr(req.file.mimetype, 100)
        });

        return db.getJerseyOrderById.get(info.lastInsertRowid);
      });

      const created = insertTx.immediate();
      return res.status(201).json({
        success: true,
        order: buildReceiptPayload(created, cfg)
      });
    } catch (err) {
      cleanupFile(req.file);
      const status = err.status || 500;
      if (status >= 500) console.error('[Jersey] Gagal menyimpan pesanan:', err.message);
      return res.status(status).json({
        error: status < 500 ? (err.message || 'Permintaan tidak valid.') : 'Gagal menyimpan pesanan jersey.'
      });
    }
  });
});

publicRouter.get('/receipt/:orderCode', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const code = cleanStr(req.params.orderCode, 30).toUpperCase();
  const token = cleanStr(req.query.t, 40);
  if (!code || !token) {
    return res.status(400).json({ error: 'Kode order dan token nota wajib disertakan.' });
  }
  const order = db.getJerseyOrderByCode.get(code);
  if (!order || !safeTokenEqual(order.receipt_token, token)) {
    return res.status(404).json({ error: 'Nota bukti pre-order jersey tidak ditemukan.' });
  }
  const cfg = normalizeConfig(db.getJerseyConfig.get() || {});
  return res.json({
    success: true,
    receipt: buildReceiptPayload(order, cfg)
  });
});

// ── Admin Routes (/api/admin/jersey) ──

adminRouter.get('/config', (_req, res) => {
  const cfg = normalizeConfig(db.getJerseyConfig.get() || {});
  res.json({ config: cfg });
});

function handleUpdateConfig(req, res) {
  const body = req.body || {};
  const existing = db.getJerseyConfig.get() || {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  let price = Number(existing.price || DEFAULTS.price);
  if (has('price')) {
    const parsedPrice = Number(body.price);
    if (!Number.isInteger(parsedPrice) || parsedPrice < 1000) {
      return res.status(400).json({ error: 'Harga jersey harus berupa angka bulat minimal Rp 1.000.' });
    }
    price = parsedPrice;
  }

  const isOpen = has('is_open')
    ? (body.is_open === false || body.is_open === 0 || body.is_open === '0' ? 0 : 1)
    : (Number(existing.is_open ?? 1) === 1 ? 1 : 0);

  const availableSizes = has('available_sizes')
    ? parseSizeOptions(cleanStr(body.available_sizes, 100)).join(', ')
    : parseSizeOptions(existing.available_sizes).join(', ');

  const pick = (key, fallback, maxLen) => (
    has(key) ? (cleanStr(body[key], maxLen) || fallback) : (existing[key] || fallback)
  );

  db.updateJerseyConfig.run({
    title: pick('title', DEFAULTS.title, 120),
    subtitle: pick('subtitle', DEFAULTS.subtitle, 300),
    price,
    is_open: isOpen,
    available_sizes: availableSizes,
    bank_name: pick('bank_name', DEFAULTS.bank_name, 80),
    account_number: pick('account_number', DEFAULTS.account_number, 60),
    account_holder: pick('account_holder', DEFAULTS.account_holder, 120),
    admin_whatsapp: pick('admin_whatsapp', DEFAULTS.admin_whatsapp, 30),
    pickup_note: pick('pickup_note', DEFAULTS.pickup_note, 400)
  });

  const updated = normalizeConfig(db.getJerseyConfig.get() || {});
  res.json({ success: true, config: updated });
}

adminRouter.put('/config', handleUpdateConfig);
adminRouter.patch('/config', handleUpdateConfig);

adminRouter.post('/config/image', (req, res) => {
  const uploadHandler = uploadProductImage.fields([
    { name: 'jersey_images', maxCount: MAX_JERSEY_GALLERY },
    { name: 'jersey_image', maxCount: MAX_JERSEY_GALLERY }
  ]);
  uploadHandler(req, res, (uploadErr) => {
    const filesObj = req.files || {};
    const uploadedFiles = [
      ...(Array.isArray(filesObj.jersey_images) ? filesObj.jersey_images : []),
      ...(Array.isArray(filesObj.jersey_image) ? filesObj.jersey_image : [])
    ];
    const cleanupBatch = () => uploadedFiles.forEach(f => cleanupFile(f));

    if (uploadErr) {
      cleanupBatch();
      return res.status(uploadErr.status || 400).json({
        error: mapUploadErrorMessage(uploadErr, 'Gagal mengunggah gambar jersey.')
      });
    }
    if (uploadedFiles.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 berkas gambar jersey (JPG, PNG, atau WEBP, maks 5 MB/foto).' });
    }

    for (const file of uploadedFiles) {
      const ext = path.extname(file.filename || '').toLowerCase();
      if (!hasValidFileSignature(file.path, ext)) {
        cleanupBatch();
        return res.status(400).json({ error: 'Isi berkas gambar jersey tidak valid (harus JPG, PNG, atau WEBP asli).' });
      }
    }

    const existingCfg = db.getJerseyConfig.get() || {};
    const existingGallery = parseImageGallery(existingCfg);
    if (existingGallery.length + uploadedFiles.length > MAX_JERSEY_GALLERY) {
      cleanupBatch();
      return res.status(400).json({
        error: `Maksimal ${MAX_JERSEY_GALLERY} foto jersey. Hapus beberapa foto lama terlebih dahulu.`
      });
    }

    const newUrls = uploadedFiles.map(f => `/uploads/jersey/${path.basename(f.path)}`);
    persistJerseyGallery([...existingGallery, ...newUrls]);
    const updated = normalizeConfig(db.getJerseyConfig.get() || {});
    return res.json({ success: true, config: updated });
  });
});

adminRouter.patch('/config/image', (req, res) => {
  const body = req.body || {};
  const existingCfg = db.getJerseyConfig.get() || {};
  const existingGallery = parseImageGallery(existingCfg);

  if (Array.isArray(body.urls)) {
    const allowedSet = new Set(existingGallery);
    const reordered = body.urls.map(u => cleanStr(u, 300)).filter(u => allowedSet.has(u));
    for (const u of existingGallery) {
      if (!reordered.includes(u)) reordered.push(u);
    }
    persistJerseyGallery(reordered);
  } else if (body.cover_url) {
    const target = cleanStr(body.cover_url, 300);
    if (!existingGallery.includes(target)) {
      return res.status(404).json({ error: 'Foto jersey yang dipilih tidak ditemukan.' });
    }
    persistJerseyGallery([target, ...existingGallery.filter(u => u !== target)]);
  } else {
    return res.status(400).json({ error: 'Permintaan pengaturan urutan foto tidak valid.' });
  }

  const updated = normalizeConfig(db.getJerseyConfig.get() || {});
  return res.json({ success: true, config: updated });
});

adminRouter.delete('/config/image', (req, res) => {
  const existingCfg = db.getJerseyConfig.get() || {};
  const existingGallery = parseImageGallery(existingCfg);
  const targetUrl = cleanStr((req.query && req.query.url) || (req.body && req.body.url), 300);

  if (targetUrl) {
    if (!existingGallery.includes(targetUrl)) {
      return res.status(404).json({ error: 'Foto jersey tidak ditemukan.' });
    }
    unlinkJerseyAsset(targetUrl);
    persistJerseyGallery(existingGallery.filter(u => u !== targetUrl));
  } else {
    existingGallery.forEach(unlinkJerseyAsset);
    persistJerseyGallery([]);
  }

  const updated = normalizeConfig(db.getJerseyConfig.get() || {});
  res.json({ success: true, config: updated });
});

adminRouter.get('/orders', (_req, res) => {
  const rows = db.getAllJerseyOrders.all();
  const bySize = {};
  let totalPcs = 0;
  let menunggu = 0;
  let terverifikasi = 0;
  let ditolak = 0;
  let sudahDiserahkan = 0;
  let belumDiambil = 0;

  for (const r of rows) {
    const qty = Number(r.qty || 1);
    if (r.payment_status !== 'Ditolak') {
      totalPcs += qty;
      const sz = cleanStr(r.jersey_size, 12).toUpperCase() || '-';
      bySize[sz] = (bySize[sz] || 0) + qty;
    }
    if (r.payment_status === 'Menunggu') menunggu += 1;
    else if (r.payment_status === 'Terverifikasi') terverifikasi += 1;
    else if (r.payment_status === 'Ditolak') ditolak += 1;

    if (r.pickup_status === 'Sudah Diserahkan') sudahDiserahkan += 1;
    else if (r.payment_status !== 'Ditolak') belumDiambil += 1;
  }

  res.json({
    summary: {
      total_orders: rows.length,
      total_pcs: totalPcs,
      by_size: bySize,
      menunggu,
      terverifikasi,
      ditolak,
      sudah_diserahkan: sudahDiserahkan,
      belum_diambil: belumDiambil
    },
    orders: rows
  });
});

adminRouter.patch('/orders/:id', (req, res) => {
  const existing = db.getJerseyOrderById.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Data pesanan jersey tidak ditemukan.' });

  const b = req.body || {};
  const nextPayStatus = b.payment_status != null ? cleanStr(b.payment_status, 30) : existing.payment_status;
  if (!['Menunggu', 'Terverifikasi', 'Ditolak'].includes(nextPayStatus)) {
    return res.status(400).json({ error: 'Status pembayaran tidak valid.' });
  }

  const nextPickupStatus = b.pickup_status != null ? cleanStr(b.pickup_status, 30) : existing.pickup_status;
  if (!['Belum Diambil', 'Sudah Diserahkan'].includes(nextPickupStatus)) {
    return res.status(400).json({ error: 'Status pengambilan jersey tidak valid.' });
  }

  let nextPickedUpAt = existing.picked_up_at || null;
  if (nextPickupStatus === 'Sudah Diserahkan' && existing.pickup_status !== 'Sudah Diserahkan') {
    nextPickedUpAt = new Date().toISOString();
  } else if (nextPickupStatus === 'Belum Diambil') {
    nextPickedUpAt = null;
  }

  const nextWaSent = b.wa_receipt_sent != null
    ? (b.wa_receipt_sent === true || b.wa_receipt_sent === 1 || b.wa_receipt_sent === '1' ? 1 : 0)
    : Number(existing.wa_receipt_sent || 0);

  const nextNotes = b.admin_notes != null ? cleanStr(b.admin_notes, 500) : (existing.admin_notes || '');

  db.updateJerseyOrderStatus.run({
    id: existing.id,
    payment_status: nextPayStatus,
    pickup_status: nextPickupStatus,
    picked_up_at: nextPickedUpAt,
    wa_receipt_sent: nextWaSent,
    admin_notes: nextNotes
  });

  const updated = db.getJerseyOrderById.get(existing.id);
  res.json({ success: true, order: updated });
});

adminRouter.get('/orders/:id/proof', (req, res) => {
  const order = db.getJerseyOrderById.get(req.params.id);
  if (!order || !order.payment_proof_path) {
    return res.status(404).json({ error: 'Berkas bukti transfer tidak ditemukan.' });
  }
  const filename = path.basename(order.payment_proof_path);
  const fullPath = path.resolve(proofDir, filename);
  if (!fullPath.startsWith(proofDir + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'File bukti transfer tidak ditemukan di penyimpanan server.' });
  }
  const safeMime = PROOF_MIMES.has(String(order.payment_proof_mime || '').toLowerCase())
    ? String(order.payment_proof_mime).toLowerCase()
    : 'application/octet-stream';
  res.setHeader('Content-Type', safeMime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  return res.sendFile(fullPath);
});

adminRouter.delete('/orders/:id', (req, res) => {
  const existing = db.getJerseyOrderById.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Data pesanan tidak ditemukan.' });
  if (existing.payment_proof_path) {
    const filename = path.basename(existing.payment_proof_path);
    const fullPath = path.resolve(proofDir, filename);
    if (fullPath.startsWith(proofDir + path.sep)) cleanupFile(fullPath);
  }
  db.deleteJerseyOrder.run(existing.id);
  res.json({ success: true });
});

adminRouter.get('/export.xlsx', (_req, res) => {
  const rows = db.getAllJerseyOrders.all().slice().reverse();
  const cfg = normalizeConfig(db.getJerseyConfig.get() || {});
  const report = buildJerseyReport({ rows, cfg, exportedAt: new Date() });
  const buffer = renderJerseyXlsx(report);
  const filename = `jersey-mandiri-orders-${getJakartaDateYmd()}.xlsx`;

  res.setHeader('Content-Type', XLSX_MIME);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cache-Control', 'no-store');
  res.end(buffer);
});

module.exports = {
  publicRouter,
  adminRouter
};
