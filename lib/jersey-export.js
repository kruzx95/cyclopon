'use strict';

const path = require('path');
const xlsx = require('./xlsx');

const REPORT_TITLE = 'LAPORAN PEMBELIAN JERSEY MANDIRI';

const COLORS = {
  ink: 'FF0F172A',
  inkSoft: 'FF1E293B',
  band: 'FF334155',
  line: 'FFCBD5E1',
  lineSoft: 'FFE2E8F0',
  zebra: 'FFF1F5F9',
  muted: 'FF64748B',
  white: 'FFFFFFFF'
};

const THIN = { style: 'thin', color: COLORS.line };
const THIN_SOFT = { style: 'thin', color: COLORS.lineSoft };
const ALL_THIN = { all: THIN };
const ALL_SOFT = { all: THIN_SOFT };

const ST = {
  title: {
    font: { bold: true, size: 15, color: COLORS.white },
    fill: COLORS.ink,
    align: { horizontal: 'left', vertical: 'center' }
  },
  subtitle: {
    font: { bold: true, size: 12, color: COLORS.ink },
    align: { horizontal: 'left', vertical: 'center' }
  },
  tagline: {
    font: { size: 9, italic: true, color: COLORS.muted },
    align: { horizontal: 'left', vertical: 'center' }
  },
  section: {
    font: { bold: true, size: 10, color: COLORS.white },
    fill: COLORS.band,
    align: { horizontal: 'left', vertical: 'center' },
    border: ALL_SOFT
  },
  label: {
    font: { bold: true, size: 9.5, color: COLORS.inkSoft },
    align: { horizontal: 'left', vertical: 'center' },
    border: { bottom: THIN_SOFT }
  },
  value: {
    font: { size: 9.5, color: COLORS.ink },
    align: { horizontal: 'left', vertical: 'center' },
    border: { bottom: THIN_SOFT }
  },
  valueMoney: {
    font: { bold: true, size: 10, color: COLORS.ink },
    align: { horizontal: 'right', vertical: 'center' },
    border: { bottom: THIN_SOFT },
    numFmt: '"Rp" #,##0'
  },
  valueCount: {
    font: { bold: true, size: 10, color: COLORS.ink },
    align: { horizontal: 'right', vertical: 'center' },
    border: { bottom: THIN_SOFT },
    numFmt: '#,##0'
  },
  tableHead: {
    font: { bold: true, size: 9, color: COLORS.white },
    fill: COLORS.ink,
    align: { horizontal: 'center', vertical: 'center' },
    border: ALL_THIN
  },
  tableLabel: {
    font: { size: 9, color: COLORS.ink },
    fill: COLORS.white,
    align: { horizontal: 'left', vertical: 'center' },
    border: ALL_THIN
  },
  tableCount: {
    font: { size: 9, color: COLORS.ink },
    fill: COLORS.white,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '#,##0'
  },
  tableMoney: {
    font: { size: 9, color: COLORS.ink },
    fill: COLORS.white,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '"Rp" #,##0'
  },
  tablePct: {
    font: { size: 9, color: COLORS.ink },
    fill: COLORS.white,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '0.0%'
  },
  tableTotalLabel: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'left', vertical: 'center' },
    border: ALL_THIN
  },
  tableTotalCount: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '#,##0'
  },
  tableTotalMoney: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '"Rp" #,##0'
  },
  tableTotalPct: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '0.0%'
  },
  dataTitle: {
    font: { bold: true, size: 14, color: COLORS.white },
    fill: COLORS.ink,
    align: { horizontal: 'left', vertical: 'center' }
  },
  groupBand: {
    font: { bold: true, size: 8.5, color: COLORS.white },
    fill: COLORS.band,
    align: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: ALL_THIN
  },
  header: {
    font: { bold: true, size: 8.5, color: COLORS.white },
    fill: COLORS.ink,
    align: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: ALL_THIN
  },
  totalBlank: { fill: COLORS.lineSoft, border: ALL_THIN },
  totalLabel: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN
  },
  totalCount: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '#,##0'
  },
  totalMoney: {
    font: { bold: true, size: 9.5, color: COLORS.ink },
    fill: COLORS.lineSoft,
    align: { horizontal: 'right', vertical: 'center' },
    border: ALL_THIN,
    numFmt: '"Rp" #,##0'
  },
  emptyRow: {
    font: { italic: true, size: 9.5, color: COLORS.muted },
    align: { horizontal: 'center', vertical: 'center' },
    border: ALL_SOFT
  },
  note: {
    font: { size: 9, color: COLORS.muted },
    fill: COLORS.zebra,
    align: { horizontal: 'left', vertical: 'top', wrapText: true },
    border: ALL_SOFT
  }
};

const GROUP_LABELS = [
  '1. PESANAN',
  '2. DATA PEMBELI',
  '3. RINCIAN JERSEY & PEMBAYARAN',
  '4. VERIFIKASI & SERAH TERIMA'
];

const COLUMNS = [
  { key: 'no', label: 'No.', group: 0, width: 5, align: 'center' },
  { key: 'order_code', label: 'Kode Order', group: 0, width: 13, align: 'center' },
  { key: 'created_at', label: 'Waktu Pesan (WIB)', group: 0, width: 20 },
  { key: 'buyer_name', label: 'Nama Pembeli', group: 1, width: 24 },
  { key: 'whatsapp', label: 'No. WhatsApp', group: 1, width: 17 },
  { key: 'address', label: 'Alamat', group: 1, width: 32 },
  { key: 'jersey_size', label: 'Ukuran', group: 2, width: 10, align: 'center' },
  { key: 'qty', label: 'Jumlah (pcs)', group: 2, width: 12, align: 'right', numFmt: '#,##0' },
  { key: 'unit_price', label: 'Harga Satuan (Rp)', group: 2, width: 17, align: 'right', numFmt: '"Rp" #,##0' },
  { key: 'total_amount', label: 'Total Bayar (Rp)', group: 2, width: 18, align: 'right', numFmt: '"Rp" #,##0' },
  { key: 'sender_account', label: 'Rekening / Pengirim', group: 2, width: 24 },
  { key: 'payment_proof', label: 'Bukti Transfer', group: 2, width: 24 },
  { key: 'payment_status', label: 'Status Pembayaran', group: 3, width: 17, align: 'center' },
  { key: 'pickup_status', label: 'Serah Terima Jersey', group: 3, width: 19, align: 'center' },
  { key: 'picked_up_at', label: 'Waktu Diserahkan (WIB)', group: 3, width: 20 },
  { key: 'wa_receipt_sent', label: 'Nota WA', group: 3, width: 15, align: 'center' },
  { key: 'admin_notes', label: 'Catatan Admin', group: 3, width: 26 }
];

function buildJerseyReport({ rows = [], cfg = {}, exportedAt = new Date() } = {}) {
  const stats = {
    totalOrders: rows.length,
    activeOrders: 0,
    activePcs: 0,
    menunggu: 0,
    terverifikasi: 0,
    ditolak: 0,
    sudahDiserahkan: 0,
    sudahDiserahkanPcs: 0,
    belumDiambil: 0,
    waTerkirim: 0,
    verifiedAmount: 0,
    activeAmount: 0,
    bySize: {}
  };

  for (const r of rows) {
    const qty = Number(r.qty || 1);
    const total = Number(r.total_amount || 0);
    const size = xlsx.sanitizeCellText(r.jersey_size || '-', 12).toUpperCase();

    if (r.payment_status === 'Menunggu') stats.menunggu += 1;
    else if (r.payment_status === 'Terverifikasi') {
      stats.terverifikasi += 1;
      stats.verifiedAmount += total;
    } else if (r.payment_status === 'Ditolak') {
      stats.ditolak += 1;
    }

    if (r.payment_status !== 'Ditolak') {
      stats.activeOrders += 1;
      stats.activePcs += qty;
      stats.activeAmount += total;

      if (!stats.bySize[size]) {
        stats.bySize[size] = { size, orders: 0, pcs: 0, amount: 0 };
      }
      stats.bySize[size].orders += 1;
      stats.bySize[size].pcs += qty;
      stats.bySize[size].amount += total;

      if (r.pickup_status === 'Sudah Diserahkan') {
        stats.sudahDiserahkan += 1;
        stats.sudahDiserahkanPcs += qty;
      } else {
        stats.belumDiambil += 1;
      }
    } else if (r.pickup_status === 'Sudah Diserahkan') {
      stats.sudahDiserahkan += 1;
      stats.sudahDiserahkanPcs += qty;
    }

    if (Number(r.wa_receipt_sent || 0) === 1) {
      stats.waTerkirim += 1;
    }
  }

  const sizeList = Array.isArray(cfg.size_options) ? cfg.size_options : [];
  for (const sz of sizeList) {
    if (!stats.bySize[sz]) stats.bySize[sz] = { size: sz, orders: 0, pcs: 0, amount: 0 };
  }
  const sizeRows = Object.values(stats.bySize);

  const records = rows.map((r, idx) => ({
    no: idx + 1,
    order_code: xlsx.sanitizeCellText(r.order_code, 30),
    created_at: xlsx.formatJakartaDateTime(r.created_at),
    buyer_name: xlsx.sanitizeCellText(r.buyer_name, 120),
    whatsapp: xlsx.sanitizeCellText(r.whatsapp, 30),
    address: xlsx.sanitizeCellText(r.address, 500),
    jersey_size: xlsx.sanitizeCellText(r.jersey_size, 12).toUpperCase(),
    qty: Number(r.qty || 1),
    unit_price: Number(r.unit_price || 0),
    total_amount: Number(r.total_amount || 0),
    sender_account: xlsx.sanitizeCellText(r.sender_account, 120),
    payment_proof: xlsx.sanitizeCellText(
      r.payment_proof_original_name || (r.payment_proof_path ? path.basename(r.payment_proof_path) : ''),
      200
    ),
    payment_status: xlsx.sanitizeCellText(r.payment_status || 'Menunggu', 30),
    pickup_status: xlsx.sanitizeCellText(r.pickup_status || 'Belum Diambil', 40),
    picked_up_at: r.picked_up_at ? xlsx.formatJakartaDateTime(r.picked_up_at) : '-',
    wa_receipt_sent: Number(r.wa_receipt_sent || 0) === 1 ? 'Terkirim' : 'Belum Dikirim',
    admin_notes: xlsx.sanitizeCellText(r.admin_notes, 500)
  }));

  const groups = GROUP_LABELS.map((label, groupIndex) => {
    const indexes = COLUMNS.reduce((acc, col, i) => {
      if (col.group === groupIndex) acc.push(i);
      return acc;
    }, []);
    if (!indexes.length) return null;
    return { label, from: indexes[0], to: indexes[indexes.length - 1] };
  }).filter(Boolean);

  return {
    title: REPORT_TITLE,
    productTitle: cfg.title || 'Pembelian Jersey Mandiri',
    bankSummary: `${cfg.bank_name || 'MANDIRI TASPEN'} - ${cfg.account_number || '2013162773'} (${cfg.account_holder || 'DEVIN FADLULLAH'})`,
    statusLabel: cfg.is_open ? 'Dibuka (Menerima Pesanan)' : 'Ditutup Sementara',
    unitPrice: Number(cfg.price || 200000),
    rows,
    records,
    columns: COLUMNS,
    groups,
    stats,
    sizeRows,
    exportedAt,
    exportedAtLabel: xlsx.formatJakartaDateTime(exportedAt)
  };
}

function addKeyValueRow(sheet, label, value, style) {
  const valueStyle = style ? { ...style, align: { horizontal: 'left', vertical: 'center' } } : ST.value;
  sheet.addRow({
    height: 20,
    merge: [1, 5],
    cells: [
      { value: label, style: ST.label },
      { value, style: valueStyle }
    ]
  });
}

function addSummarySheet(wb, report) {
  const sheet = wb.addSheet('Ringkasan', {
    columns: [{ width: 32 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 18 }, { width: 16 }],
    print: {
      paperSize: 9,
      orientation: 'portrait',
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6 }
    },
    footer: '&L CycloPon · Laporan Jersey Mandiri&R Halaman &P dari &N'
  });

  const { stats } = report;
  const totalOrders = stats.totalOrders;

  sheet.addRow({ height: 36, merge: [0, 5], cells: [{ value: report.title, style: ST.title }] });
  sheet.addRow({ height: 24, merge: [0, 5], cells: [{ value: report.productTitle, style: ST.subtitle }] });
  sheet.addRow({ height: 18, merge: [0, 5], cells: [{ value: 'CycloPon Admin Dashboard - Laporan otomatis pre-order dan serah terima jersey', style: ST.tagline }] });
  sheet.addRow({ height: 8 });

  sheet.addRow({ height: 22, merge: [0, 5], cells: [{ value: 'INFORMASI PRODUK & LAPORAN', style: ST.section }] });
  addKeyValueRow(sheet, 'Tanggal Ekspor (WIB)', report.exportedAtLabel);
  addKeyValueRow(sheet, 'Status Pre-Order', report.statusLabel);
  addKeyValueRow(sheet, 'Harga Satuan Jersey', report.unitPrice, ST.valueMoney);
  addKeyValueRow(sheet, 'Rekening Tujuan', report.bankSummary);
  addKeyValueRow(sheet, 'Total Pesanan Masuk', totalOrders, ST.valueCount);
  addKeyValueRow(sheet, 'Total Kaos Aktif (Non-Ditolak)', stats.activePcs, ST.valueCount);

  sheet.addRow({ height: 8 });
  sheet.addRow({ height: 22, merge: [0, 5], cells: [{ value: 'REKAP STATUS PEMBAYARAN', style: ST.section }] });
  sheet.addRow({
    height: 20,
    cells: [
      { value: 'Status Pembayaran', style: ST.tableHead },
      { value: '', style: ST.tableHead },
      { value: 'Pesanan', style: ST.tableHead },
      { value: 'Porsi', style: ST.tableHead },
      { value: '', style: ST.tableHead },
      { value: '', style: ST.tableHead }
    ],
    merges: [[0, 1], [3, 5]]
  });

  [
    ['Menunggu Verifikasi', stats.menunggu],
    ['Terverifikasi (Lunas)', stats.terverifikasi],
    ['Ditolak', stats.ditolak]
  ].forEach(([label, count], idx) => {
    const fill = idx % 2 === 1 ? COLORS.zebra : COLORS.white;
    sheet.addRow({
      height: 19,
      cells: [
        { value: label, style: { ...ST.tableLabel, fill } },
        { value: '', style: { ...ST.tableLabel, fill } },
        { value: count, style: { ...ST.tableCount, fill } },
        { value: totalOrders ? count / totalOrders : 0, style: { ...ST.tablePct, fill } },
        { value: '', style: { ...ST.tablePct, fill } },
        { value: '', style: { ...ST.tablePct, fill } }
      ],
      merges: [[0, 1], [3, 5]]
    });
  });

  sheet.addRow({
    height: 20,
    cells: [
      { value: 'Total Pesanan', style: ST.tableTotalLabel },
      { value: '', style: ST.tableTotalLabel },
      { value: totalOrders, style: ST.tableTotalCount },
      { value: totalOrders ? 1 : 0, style: ST.tableTotalPct },
      { value: '', style: ST.tableTotalPct },
      { value: '', style: ST.tableTotalPct }
    ],
    merges: [[0, 1], [3, 5]]
  });

  sheet.addRow({ height: 8 });
  sheet.addRow({ height: 22, merge: [0, 5], cells: [{ value: 'REKAP PRODUKSI PER UKURAN (NON-DITOLAK)', style: ST.section }] });
  sheet.addRow({
    height: 20,
    cells: [
      { value: 'Ukuran Jersey', style: ST.tableHead },
      { value: 'Pesanan', style: ST.tableHead },
      { value: 'Jumlah (pcs)', style: ST.tableHead },
      { value: 'Porsi pcs', style: ST.tableHead },
      { value: 'Nominal (Rp)', style: ST.tableHead },
      { value: '', style: ST.tableHead }
    ],
    merges: [[4, 5]]
  });

  report.sizeRows.forEach((szRow, idx) => {
    const fill = idx % 2 === 1 ? COLORS.zebra : COLORS.white;
    sheet.addRow({
      height: 19,
      cells: [
        { value: `Ukuran ${szRow.size}`, style: { ...ST.tableLabel, fill } },
        { value: szRow.orders, style: { ...ST.tableCount, fill } },
        { value: szRow.pcs, style: { ...ST.tableCount, fill } },
        { value: stats.activePcs ? szRow.pcs / stats.activePcs : 0, style: { ...ST.tablePct, fill } },
        { value: szRow.amount, style: { ...ST.tableMoney, fill } },
        { value: '', style: { ...ST.tableMoney, fill } }
      ],
      merges: [[4, 5]]
    });
  });

  sheet.addRow({
    height: 20,
    cells: [
      { value: 'Total Aktif', style: ST.tableTotalLabel },
      { value: stats.activeOrders, style: ST.tableTotalCount },
      { value: stats.activePcs, style: ST.tableTotalCount },
      { value: stats.activePcs ? 1 : 0, style: ST.tableTotalPct },
      { value: stats.activeAmount, style: ST.tableTotalMoney },
      { value: '', style: ST.tableTotalMoney }
    ],
    merges: [[4, 5]]
  });

  sheet.addRow({ height: 8 });
  sheet.addRow({ height: 22, merge: [0, 5], cells: [{ value: 'RINGKASAN KEUANGAN & SERAH TERIMA', style: ST.section }] });
  addKeyValueRow(sheet, 'Dana Terverifikasi (Lunas)', stats.verifiedAmount, ST.valueMoney);
  addKeyValueRow(sheet, 'Total Nominal Aktif (Non-Ditolak)', stats.activeAmount, ST.valueMoney);
  addKeyValueRow(sheet, 'Jersey Sudah Diserahkan (Pesanan)', stats.sudahDiserahkan, ST.valueCount);
  addKeyValueRow(sheet, 'Jersey Sudah Diserahkan (pcs)', stats.sudahDiserahkanPcs, ST.valueCount);
  addKeyValueRow(sheet, 'Pesanan Belum Diambil (Non-Ditolak)', stats.belumDiambil, ST.valueCount);
  addKeyValueRow(sheet, 'Nota Pre-Order Terkirim via WA', stats.waTerkirim, ST.valueCount);

  sheet.addRow({ height: 8 });
  sheet.addRow({
    height: 48,
    merge: [0, 5],
    cells: [{
      value: 'Gunakan sheet "Data Pesanan" untuk melihat rincian tiap pembeli, nomor WhatsApp, rekening pengirim, status pembayaran, serta ceklis penyerahan jersey.',
      style: ST.note
    }]
  });
}

function dataCellStyle(col, alt) {
  const style = {
    font: { size: 9, color: COLORS.ink },
    fill: alt ? COLORS.zebra : COLORS.white,
    border: ALL_THIN,
    align: { horizontal: col.align || 'left', vertical: 'center' }
  };
  if (col.numFmt) style.numFmt = col.numFmt;
  return style;
}

function addDataSheet(wb, report) {
  const totalColumns = report.columns.length;
  const lastColLetter = xlsx.columnName(totalColumns - 1);
  const headerRow = 5;
  const lastDataRow = headerRow + report.rows.length;
  const fullWidth = [0, totalColumns - 1];
  const titleWidth = [0, Math.min(totalColumns - 1, 7)];

  const sheet = wb.addSheet('Data Pesanan', {
    columns: report.columns.map(col => ({ width: col.width })),
    freeze: { rows: headerRow },
    autoFilter: report.rows.length ? `A${headerRow}:${lastColLetter}${lastDataRow}` : null,
    print: {
      paperSize: 9,
      orientation: 'landscape',
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4 }
    },
    printTitles: '$4:$5',
    footer: '&L CycloPon · Pembelian Jersey Mandiri&R Halaman &P dari &N'
  });

  sheet.addRow({ height: 32, merge: titleWidth, cells: [{ value: `DATA PESANAN - ${report.productTitle}`, style: ST.dataTitle }] });
  sheet.addRow({
    height: 20,
    merge: titleWidth,
    cells: [{ value: `Tanggal Ekspor: ${report.exportedAtLabel} | Rekening: ${report.bankSummary}`, style: ST.tagline }]
  });
  sheet.addRow({ height: 6 });

  const bandCells = report.columns.map(() => ({ value: '', style: ST.groupBand }));
  for (const group of report.groups) {
    bandCells[group.from] = { value: group.label, style: ST.groupBand };
  }
  sheet.addRow({ height: 22, cells: bandCells, merges: report.groups.map(g => [g.from, g.to]) });
  sheet.addRow({ height: 34, cells: report.columns.map(col => ({ value: col.label, style: ST.header })) });

  if (report.records.length) {
    for (const record of report.records) {
      const alt = (record.no - 1) % 2 === 1;
      sheet.addRow({
        height: 20,
        cells: report.columns.map(col => ({ value: record[col.key], style: dataCellStyle(col, alt) }))
      });
    }

    const qtyIndex = report.columns.findIndex(col => col.key === 'qty');
    const amountIndex = report.columns.findIndex(col => col.key === 'total_amount');
    const totalCells = report.columns.map(() => ({ value: '', style: ST.totalBlank }));
    const totalMerges = [];
    if (qtyIndex > 1) {
      totalCells[0] = { value: `TOTAL PESANAN AKTIF: ${report.stats.activeOrders} (SEMUA: ${report.stats.totalOrders})`, style: ST.totalLabel };
      totalMerges.push([0, qtyIndex - 1]);
    }
    if (qtyIndex >= 0) {
      totalCells[qtyIndex] = { value: report.stats.activePcs, style: ST.totalCount };
    }
    if (amountIndex >= 0) {
      if (amountIndex - 1 > qtyIndex) {
        totalCells[amountIndex - 1] = { value: 'TOTAL AKTIF', style: ST.totalLabel };
      }
      totalCells[amountIndex] = { value: report.stats.activeAmount, style: ST.totalMoney };
    }
    sheet.addRow({ height: 24, cells: totalCells, merges: totalMerges });
  } else {
    sheet.addRow({ height: 24, merge: fullWidth, cells: [{ value: 'Belum ada data pesanan jersey.', style: ST.emptyRow }] });
  }

  sheet.addRow({ height: 8 });
  sheet.addRow({
    height: 18,
    merge: fullWidth,
    cells: [{ value: `Dicetak dari Dashboard Admin CycloPon pada ${report.exportedAtLabel}.`, style: ST.tagline }]
  });
}

function renderJerseyXlsx(report) {
  const wb = new xlsx.Workbook({
    title: 'Laporan Pembelian Jersey Mandiri',
    creator: 'CycloPon Admin'
  });
  addSummarySheet(wb, report);
  addDataSheet(wb, report);
  return wb.toBuffer();
}

module.exports = {
  buildJerseyReport,
  renderJerseyXlsx,
  COLUMNS,
  REPORT_TITLE
};
