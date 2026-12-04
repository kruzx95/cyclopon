const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function readZipEntries(buffer) {
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString('utf8', offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    const raw = buffer.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    entries.set(name, data.toString('utf8'));
    offset = dataStart + compSize;
  }
  return entries;
}

const app = require('../server');
const db = require('../db/database');
const { generateAdminSession } = require('../lib/admin-auth');

const ROOT = path.join(__dirname, '..');
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function buildValidOrderForm(overrides = {}, includeProof = true) {
  const fd = new FormData();
  const base = {
    buyer_name: 'Andi Wijaya',
    whatsapp: '081234567890',
    address: 'Jl. HZ Mustofa No. 12, Tasikmalaya',
    jersey_size: 'L',
    qty: '2',
    sender_account: '2013160000 - Andi Wijaya',
    ...overrides
  };
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  if (includeProof) {
    fd.append('payment_proof', new Blob([VALID_PNG], { type: 'image/png' }), 'bukti-jersey.png');
  }
  return fd;
}

test('Pembelian Jersey Mandiri Flow, Receipt, Pickup Checklist & Admin Config', async (t) => {
  let server;
  let baseUrl;
  let adminToken;
  let origConfig;
  const createdOrderIds = [];

  await t.test('setup server and snapshot jersey config', async () => {
    origConfig = db.getJerseyConfig.get();
    await new Promise(resolve => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
    const session = generateAdminSession();
    adminToken = session.token;
  });

  await t.test('public /api/jersey/info returns default price, Mandiri Taspen account, and L/XL options', async () => {
    const res = await fetch(`${baseUrl}/api/jersey/info`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.title, 'Pembelian Jersey Mandiri');
    assert.equal(data.price, 200000);
    assert.equal(data.bank_name, 'MANDIRI TASPEN');
    assert.equal(data.account_number, '2013162773');
    assert.equal(data.account_holder, 'DEVIN FADLULLAH');
    assert.deepEqual(data.size_options, ['L', 'XL']);
  });

  await t.test('admin routes reject unauthenticated access in strict mode', async () => {
    const res = await fetch(`${baseUrl}/api/admin/jersey/orders`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.equal(res.status, 401);

    const exportUnauth = await fetch(`${baseUrl}/api/admin/jersey/export.xlsx`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.equal(exportUnauth.status, 401);
  });

  await t.test('validates order fields, proof upload, and truncated multipart requests cleanly', async () => {
    const badSize = await fetch(`${baseUrl}/api/jersey/orders`, {
      method: 'POST',
      body: buildValidOrderForm({ jersey_size: 'XXL' })
    });
    assert.equal(badSize.status, 400);

    const noProof = await fetch(`${baseUrl}/api/jersey/orders`, {
      method: 'POST',
      body: buildValidOrderForm({}, false)
    });
    assert.equal(noProof.status, 400);

    const badWa = await fetch(`${baseUrl}/api/jersey/orders`, {
      method: 'POST',
      body: buildValidOrderForm({ whatsapp: '123' })
    });
    assert.equal(badWa.status, 400);

    const truncated = await fetch(`${baseUrl}/api/jersey/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=----JerseyTruncatedBoundary' },
      body: '------JerseyTruncatedBoundary\r\nContent-Disposition: form-data; name="payment_proof"; filename="bukti.png"\r\nContent-Type: image/png\r\n\r\nabc'
    });
    assert.equal(truncated.status, 400);
    const truncData = await truncated.json();
    assert.match(truncData.error, /terputus sebelum selesai/i);
  });

  await t.test('creates order, issues tokenized receipt, verifies payment & pickup checklist, and uploads product photo', async () => {
    const createRes = await fetch(`${baseUrl}/api/jersey/orders`, {
      method: 'POST',
      body: buildValidOrderForm({ jersey_size: 'XL', qty: '2' })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.success, true);
    assert.match(created.order.order_code, /^JRS-\d{3,}$/);
    assert.equal(created.order.total_amount, 400000);
    assert.equal(created.order.payment_status, 'Menunggu');
    assert.equal(created.order.pickup_status, 'Belum Diambil');

    const orderListRes = await fetch(`${baseUrl}/api/admin/jersey/orders`, {
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(orderListRes.status, 200);
    const listData = await orderListRes.json();
    const row = (listData.orders || []).find(o => o.order_code === created.order.order_code);
    assert.ok(row, 'created jersey order should appear in admin orders');
    createdOrderIds.push(row.id);

    // Public receipt requires valid token
    const missingTokenRes = await fetch(`${baseUrl}/api/jersey/receipt/${created.order.order_code}`);
    assert.equal(missingTokenRes.status, 400);
    const wrongTokenRes = await fetch(`${baseUrl}/api/jersey/receipt/${created.order.order_code}?t=wrongtoken`);
    assert.equal(wrongTokenRes.status, 404);

    // Admin verifies payment, marks WA sent, and checks off pickup checklist
    const patchRes = await fetch(`${baseUrl}/api/admin/jersey/orders/${row.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({
        payment_status: 'Terverifikasi',
        pickup_status: 'Sudah Diserahkan',
        wa_receipt_sent: 1
      })
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.order.payment_status, 'Terverifikasi');
    assert.equal(patched.order.pickup_status, 'Sudah Diserahkan');
    assert.ok(patched.order.picked_up_at, 'picked_up_at should be recorded when marked picked up');
    assert.equal(patched.order.wa_receipt_sent, 1);

    // Tokenized public receipt reflects updated verified & picked up state
    const receiptRes = await fetch(`${baseUrl}/api/jersey/receipt/${created.order.order_code}?t=${created.order.receipt_token}`);
    assert.equal(receiptRes.status, 200);
    const receiptData = await receiptRes.json();
    assert.equal(receiptData.receipt.payment_status, 'Terverifikasi');
    assert.equal(receiptData.receipt.pickup_status, 'Sudah Diserahkan');

    // Proof file is downloadable via admin endpoint
    const proofRes = await fetch(`${baseUrl}/api/admin/jersey/orders/${row.id}/proof`, {
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(proofRes.status, 200);

    // Admin can upload single and multi-photo gallery (4 photos), set cover, delete one, and delete all
    const imgFd = new FormData();
    imgFd.append('jersey_image', new Blob([VALID_PNG], { type: 'image/png' }), 'jersey-1.png');
    const imgUpRes = await fetch(`${baseUrl}/api/admin/jersey/config/image`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' },
      body: imgUpResBody(imgFd)
    });
    assert.equal(imgUpRes.status, 200);
    const imgUpData = await imgUpRes.json();
    assert.match(imgUpData.config.image_url, /^\/uploads\/jersey\/jersey-photo-.*\.png$/);
    assert.equal(imgUpData.config.image_urls.length, 1);

    const multiFd = new FormData();
    for (let i = 2; i <= 4; i++) {
      multiFd.append('jersey_images', new Blob([VALID_PNG], { type: 'image/png' }), `jersey-${i}.png`);
    }
    const multiUpRes = await fetch(`${baseUrl}/api/admin/jersey/config/image`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' },
      body: multiFd
    });
    assert.equal(multiUpRes.status, 200);
    const multiData = await multiUpRes.json();
    assert.equal(multiData.config.image_urls.length, 4);

    // Promote 4th photo as cover photo
    const fourthUrl = multiData.config.image_urls[3];
    const coverRes = await fetch(`${baseUrl}/api/admin/jersey/config/image`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ cover_url: fourthUrl })
    });
    assert.equal(coverRes.status, 200);
    const coverData = await coverRes.json();
    assert.equal(coverData.config.image_url, fourthUrl);
    assert.equal(coverData.config.image_urls[0], fourthUrl);

    // Delete single image leaves 3 remaining
    const delOneRes = await fetch(`${baseUrl}/api/admin/jersey/config/image?url=${encodeURIComponent(fourthUrl)}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(delOneRes.status, 200);
    const delOneData = await delOneRes.json();
    assert.equal(delOneData.config.image_urls.length, 3);

    const imgDelRes = await fetch(`${baseUrl}/api/admin/jersey/config/image`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(imgDelRes.status, 200);
    const imgDelData = await imgDelRes.json();
    assert.equal(imgDelData.config.image_url, null);
    assert.deepEqual(imgDelData.config.image_urls, []);

    // Export Excel: valid .xlsx workbook with Ringkasan + Data Pesanan sheets
    const xlsxRes = await fetch(`${baseUrl}/api/admin/jersey/export.xlsx`, {
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(xlsxRes.status, 200);
    assert.match(xlsxRes.headers.get('content-type') || '', /spreadsheetml\.sheet/);
    assert.match(xlsxRes.headers.get('content-disposition') || '', /jersey-mandiri-orders-\d{4}-\d{2}-\d{2}\.xlsx/);
    const xlsxBuffer = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBuffer.subarray(0, 2).toString('latin1'), 'PK');
    assert.equal(Number(xlsxRes.headers.get('content-length')), xlsxBuffer.length);

    const entries = readZipEntries(xlsxBuffer);
    for (const name of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
      assert.ok(entries.has(name), `workbook should contain ${name}`);
    }
    const wbXml = entries.get('xl/workbook.xml');
    assert.match(wbXml, /name="Ringkasan"/);
    assert.match(wbXml, /name="Data Pesanan"/);

    const sheet1 = entries.get('xl/worksheets/sheet1.xml');
    assert.match(sheet1, /LAPORAN PEMBELIAN JERSEY MANDIRI/);
    assert.match(sheet1, /REKAP PRODUKSI PER UKURAN/);

    const sheet2 = entries.get('xl/worksheets/sheet2.xml');
    assert.match(sheet2, new RegExp(row.order_code));
    assert.match(sheet2, /Andi Wijaya/);
    assert.match(sheet2, /Sudah Diserahkan/);
    assert.equal(/<f>/.test(sheet2), false, 'exported cells must not contain formulas');
  });

  await t.test('navigation links, registration CTAs, and antislop checks pass', () => {
    const publicPagesWithNav = [
      'public/index.html',
      'public/js/pages/landing.js',
      'public/js/pages/share-card.js',
      'public/js/pages/install.js',
      'public/js/pages/register.js',
      'public/js/pages/guide.js',
      'public/js/pages/ala-ultra-register.js',
      'public/js/pages/jersey.js'
    ];
    for (const rel of publicPagesWithNav) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(src, /href="\/jersey"[^>]*>[\s\S]*?JERSEY/, `${rel} should link /jersey`);
    }

    const adminSidebarSrc = fs.readFileSync(path.join(ROOT, 'public/js/pages/admin-dashboard.js'), 'utf8');
    assert.match(adminSidebarSrc, /href="\/winata\/jersey"[\s\S]*?Jersey Mandiri/);

    const appJsSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
    assert.match(appJsSrc, /Router\.register\('\/jersey'/);
    assert.match(appJsSrc, /Router\.register\('\/jersey\/nota\/:orderCode'/);
    assert.match(appJsSrc, /Router\.register\('\/winata\/jersey'/);

    const jerseyJsSrc = fs.readFileSync(path.join(ROOT, 'public/js/pages/jersey.js'), 'utf8');
    const adminJerseyJsSrc = fs.readFileSync(path.join(ROOT, 'public/js/pages/admin-jersey.js'), 'utf8');
    assert.equal(/—/.test(jerseyJsSrc), false, 'jersey.js must not contain em dashes');
    assert.equal(/—/.test(adminJerseyJsSrc), false, 'admin-jersey.js must not contain em dashes');
    assert.match(adminJerseyJsSrc, /<main class="admin-content">/, 'admin-jersey.js must use .admin-content container');
    assert.match(adminJerseyJsSrc, /setupAdminDrawer\s*\(/, 'admin-jersey.js must wire mobile admin drawer');
    assert.match(adminJerseyJsSrc, /id="jrsConfigImageInput"[^>]*multiple/, 'admin-jersey.js must allow multi-photo upload');
    assert.match(adminJerseyJsSrc, /id="btnJrsExportExcel"[\s\S]*?Export Excel/, 'admin-jersey.js must expose Export Excel button');
    assert.match(jerseyJsSrc, /jrs-gallery-thumbs/, 'jersey.js must render thumbnail gallery for multiple photos');
  });

  await t.test('teardown: delete test jersey orders and restore config', async () => {
    for (const id of createdOrderIds) {
      await fetch(`${baseUrl}/api/admin/jersey/orders/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
    }
    if (origConfig) {
      db.updateJerseyConfig.run({
        title: origConfig.title,
        subtitle: origConfig.subtitle,
        price: origConfig.price,
        is_open: origConfig.is_open,
        available_sizes: origConfig.available_sizes,
        bank_name: origConfig.bank_name,
        account_number: origConfig.account_number,
        account_holder: origConfig.account_holder,
        admin_whatsapp: origConfig.admin_whatsapp,
        pickup_note: origConfig.pickup_note
      });
      db.updateJerseyGallery.run({
        image_path: origConfig.image_path ?? null,
        image_gallery: origConfig.image_gallery ?? '[]'
      });
    }
    await new Promise(resolve => server.close(resolve));
  });
});

function imgUpResBody(fd) {
  return fd;
}
