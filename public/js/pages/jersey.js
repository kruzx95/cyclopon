/**
 * Pembelian Jersey Mandiri (/jersey) & Nota Pre-Order (/jersey/nota/:orderCode)
 */

function renderJerseyPage(params = {}) {
  const app = document.getElementById('app');
  if (!app) return;

  const isReceiptView = Boolean(params && params.orderCode);
  const receiptCode = isReceiptView ? String(params.orderCode).trim().toUpperCase() : '';
  const urlQuery = new URLSearchParams(window.location.search);
  const receiptTokenFromUrl = urlQuery.get('t') || '';

  document.title = isReceiptView
    ? `Nota Pre-Order ${receiptCode} | CycloPon`
    : 'Pembelian Jersey Mandiri | CycloPon';

  const escapeHtml = window.escapeHtml || function (str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  function formatRupiah(num) {
    const val = Number(num || 0);
    return `Rp ${val.toLocaleString('id-ID')}`;
  }

  const icons = {
    shirt: '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"></path></svg>',
    upload: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>',
    download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>',
    copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>',
    refresh: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>',
    check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    chevLeft: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"></path></svg>',
    chevRight: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>',
    close: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>'
  };

  const state = {
    loading: true,
    loadError: '',
    config: null,
    receipt: null,
    activePhotoIndex: 0,
    submitting: false,
    readingProof: false,
    errorMsg: '',
    proofFile: null,
    proofFileName: '',
    proofPreviewUrl: '',
    form: {
      buyer_name: '',
      whatsapp: '',
      address: '',
      jersey_size: '',
      qty: 1,
      sender_account: ''
    }
  };

  app.innerHTML = `
    <div class="jrs-page">
      <nav class="landing-nav">
        <a href="/" data-link class="brand-title">
          <img src="/icons/cyclopon-mark.svg" alt="" width="28" height="28" class="brand-logo-mark">
          <div class="brand-name-group">
            <span class="brand-name">CYCLOPON</span>
          </div>
        </a>

        <div class="nav-actions-group">
          <a href="/" data-link class="btn-guide-nav" title="Kembali ke Beranda" aria-label="Beranda">
            <span class="nav-label-full">BERANDA</span>
            <span class="nav-label-short">BERANDA</span>
          </a>

          <a href="/ala-ala-ultra" data-link class="btn-guide-nav" title="Pendaftaran Peserta ALA-ALA ULTRA 2027" aria-label="ALA-ALA ULTRA">
            <span class="nav-label-full">ALA-ALA ULTRA</span>
            <span class="nav-label-short">ALA-ALA ULTRA</span>
          </a>

          <a href="/jersey" data-link class="btn-guide-nav active" title="Pembelian Jersey Mandiri" aria-label="Jersey">
            <span class="nav-label-full">JERSEY</span>
            <span class="nav-label-short">JERSEY</span>
          </a>

          <a href="/install" data-link class="btn-guide-nav" title="Tutorial Install Aplikasi PWA di HP" aria-label="Install aplikasi">
            <span class="nav-label-full">INSTALL</span>
            <span class="nav-label-short">INSTALL</span>
          </a>

          <a href="/register" data-link class="btn-register-nav" title="Daftar Menjadi Peserta Event" aria-label="Daftar">
            <span class="nav-label-full">DAFTAR</span>
            <span class="nav-label-short">DAFTAR</span>
          </a>
        </div>

        <button type="button" class="mobile-menu-btn" aria-label="Buka menu navigasi" aria-expanded="false">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
      </nav>

      <main class="jrs-main" id="jerseyRoot"></main>

      <footer class="landing-footer">
        <div class="footer-inner">
          <div class="footer-left">
            <a href="/" data-link class="footer-brand-lockup">
              <img src="/icons/cyclopon-mark.svg" alt="" width="28" height="28" class="brand-logo-mark">
              <div class="footer-brand-info">
                <span class="footer-brand-title">CYCLOPON</span>
                <span class="footer-brand-tagline">PRECISION LIVE TELEMETRY FOR CYCLING EVENTS</span>
              </div>
            </a>
          </div>
          <div class="footer-right">
            <div class="footer-meta-row">
              <span class="footer-chip">POWERED BY TRACCAR ENGINE</span>
              <span class="footer-sep">·</span>
              <span class="footer-author">CREATED BY <a href="https://www.instagram.com/kruzamidiwinata/" target="_blank" rel="noopener noreferrer" class="footer-author-link">@KRUZAMIDIWINATA</a></span>
            </div>
            <div class="footer-copy">© 2026 CYCLOPON TELEMETRY · ALL RIGHTS RESERVED</div>
          </div>
        </div>
      </footer>
    </div>
  `;

  if (typeof initMobileNavDrawer === 'function') initMobileNavDrawer();
  const rootEl = document.getElementById('jerseyRoot');

  function syncInputsFromDom() {
    if (!rootEl) return;
    const fields = rootEl.querySelectorAll('input[name], textarea[name]');
    fields.forEach(el => {
      if (el.type === 'file') return;
      if (el.type === 'radio') {
        if (el.checked) state.form[el.name] = el.value;
      } else if (el.name === 'qty') {
        const q = Number(el.value);
        state.form.qty = Number.isInteger(q) && q >= 1 ? Math.min(20, q) : 1;
      } else {
        state.form[el.name] = el.value;
      }
    });
  }

  function getReceiptUrl(receipt) {
    return `${window.location.origin}/jersey/nota/${encodeURIComponent(receipt.order_code)}?t=${encodeURIComponent(receipt.receipt_token)}`;
  }

  async function copyTextWithFallback(text, msg) {
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {}
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (typeof showToast === 'function') {
      showToast(copied ? msg : 'Silakan salin secara manual.', copied ? 'success' : 'info');
    }
  }

  function renderQrIntoBox(containerEl, url) {
    if (!containerEl || typeof QRCode === 'undefined') return;
    containerEl.innerHTML = '';
    try {
      new QRCode(containerEl, {
        text: url,
        width: 96,
        height: 96,
        colorDark: '#0D1117',
        colorLight: '#FFFFFF',
        correctLevel: QRCode.CorrectLevel.M
      });
    } catch {}
  }

  function downloadReceiptPng(receipt) {
    const qrContainer = document.getElementById('jrsReceiptQrBox');
    const qrCanvas = qrContainer?.querySelector('canvas');
    const qrImg = qrContainer?.querySelector('img');

    const canvas = document.createElement('canvas');
    const w = 960;
    const h = 1160;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#0D1117';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    ctx.fillStyle = '#0D1117';
    ctx.fillRect(24, 24, w - 48, 128);

    ctx.fillStyle = '#6EE7B7';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('NOTA BUKTI PRE-ORDER JERSEY', 56, 72);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(String(receipt.title || 'Pembelian Jersey Mandiri').slice(0, 42), 56, 122);

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('KODE PENGAMBILAN', 56, 210);

    ctx.fillStyle = '#0D1117';
    ctx.font = 'bold 58px monospace';
    ctx.fillText(receipt.order_code, 56, 274);

    const payLabel = receipt.payment_status === 'Terverifikasi'
      ? 'TERVERIFIKASI (LUNAS)'
      : (receipt.payment_status === 'Ditolak' ? 'DITOLAK' : 'MENUNGGU VERIFIKASI');
    const pickLabel = receipt.pickup_status === 'Sudah Diserahkan'
      ? 'SUDAH DISERAHKAN'
      : 'BELUM DIAMBIL';

    ctx.fillStyle = receipt.payment_status === 'Terverifikasi' ? '#065F46' : (receipt.payment_status === 'Ditolak' ? '#991B1B' : '#92400E');
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`BAYAR: ${payLabel}`, 56, 326);
    ctx.fillStyle = receipt.pickup_status === 'Sudah Diserahkan' ? '#065F46' : '#334155';
    ctx.fillText(`AMBIL: ${pickLabel}`, 56, 360);

    if (qrCanvas) {
      ctx.drawImage(qrCanvas, w - 266, 186, 200, 200);
    } else if (qrImg && qrImg.complete) {
      ctx.drawImage(qrImg, w - 266, 186, 200, 200);
    }

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, 414);
    ctx.lineTo(w - 56, 414);
    ctx.stroke();

    const rows = [
      ['NAMA PEMBELI', receipt.buyer_name],
      ['WHATSAPP', receipt.whatsapp],
      ['ALAMAT', String(receipt.address || '-').slice(0, 68)],
      ['UKURAN & JUMLAH', `Ukuran ${receipt.jersey_size} (${receipt.qty} pcs)`],
      ['TOTAL PEMBAYARAN', formatRupiah(receipt.total_amount)],
      ['REKENING PENGIRIM', receipt.sender_account],
      ['WAKTU PESANAN', String(receipt.created_at || '-').slice(0, 19)]
    ];

    let y = 472;
    for (const [lbl, val] of rows) {
      ctx.fillStyle = '#64748B';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(lbl, 56, y);
      ctx.fillStyle = '#0D1117';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(String(val || '-'), 56, y + 34);
      y += 82;
    }

    ctx.fillStyle = '#ECFDF5';
    ctx.fillRect(56, 1020, w - 112, 82);
    ctx.fillStyle = '#065F46';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Tunjukkan nota ini kepada panitia saat pengambilan jersey.', 76, 1068);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `Nota-Jersey-${receipt.order_code}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function renderReceiptView(receipt) {
    const payClass = receipt.payment_status === 'Terverifikasi'
      ? 'is-open'
      : (receipt.payment_status === 'Ditolak' ? 'is-closed' : 'is-warn');
    const payLabel = receipt.payment_status === 'Terverifikasi'
      ? 'TERVERIFIKASI (LUNAS)'
      : (receipt.payment_status === 'Ditolak' ? 'DITOLAK' : 'MENUNGGU VERIFIKASI');
    const pickClass = receipt.pickup_status === 'Sudah Diserahkan' ? 'is-open' : 'is-neutral';
    const pickLabel = receipt.pickup_status === 'Sudah Diserahkan' ? 'SUDAH DISERAHKAN' : 'BELUM DIAMBIL';
    const receiptUrl = getReceiptUrl(receipt);

    rootEl.innerHTML = `
      <div class="jrs-receipt-wrap">
        <section class="jrs-receipt-card" aria-live="polite">
          <div class="jrs-receipt-head">
            <div>
              <span class="jrs-tag">NOTA BUKTI PRE-ORDER JERSEY</span>
              <div class="jrs-receipt-code">${escapeHtml(receipt.order_code)}</div>
              <div class="jrs-receipt-badges">
                <span class="jrs-status-pill ${payClass}">Pembayaran: ${escapeHtml(payLabel)}</span>
                <span class="jrs-status-pill ${pickClass}">Pengambilan: ${escapeHtml(pickLabel)}</span>
              </div>
            </div>
            <div class="jrs-qr-box" id="jrsReceiptQrBox" aria-label="QR Nota Pre-Order ${escapeHtml(receipt.order_code)}"></div>
          </div>

          <div class="jrs-receipt-grid">
            <div>
              <div class="jrs-receipt-item-lbl">Nama Pembeli</div>
              <div class="jrs-receipt-item-val">${escapeHtml(receipt.buyer_name)}</div>
            </div>
            <div>
              <div class="jrs-receipt-item-lbl">Nomor WhatsApp</div>
              <div class="jrs-receipt-item-val mono">${escapeHtml(receipt.whatsapp)}</div>
            </div>
            <div>
              <div class="jrs-receipt-item-lbl">Ukuran &amp; Jumlah</div>
              <div class="jrs-receipt-item-val">Ukuran ${escapeHtml(receipt.jersey_size)} (${Number(receipt.qty || 1)} pcs)</div>
            </div>
            <div>
              <div class="jrs-receipt-item-lbl">Total Pembayaran</div>
              <div class="jrs-receipt-item-val mono">${escapeHtml(formatRupiah(receipt.total_amount))}</div>
            </div>
            <div>
              <div class="jrs-receipt-item-lbl">Rekening Pengirim</div>
              <div class="jrs-receipt-item-val">${escapeHtml(receipt.sender_account)}</div>
            </div>
            <div>
              <div class="jrs-receipt-item-lbl">Waktu Pesanan</div>
              <div class="jrs-receipt-item-val mono">${escapeHtml((receipt.created_at || '-').slice(0, 19))}</div>
            </div>
            <div style="grid-column:1/-1">
              <div class="jrs-receipt-item-lbl">Alamat</div>
              <div class="jrs-receipt-item-val">${escapeHtml(receipt.address)}</div>
            </div>
            ${receipt.picked_up_at ? `
              <div style="grid-column:1/-1">
                <div class="jrs-receipt-item-lbl">Waktu Diserahkan Panitia</div>
                <div class="jrs-receipt-item-val mono">${escapeHtml(String(receipt.picked_up_at).slice(0, 19))}</div>
              </div>
            ` : ''}
          </div>

          <p class="jrs-pickup-note">
            <strong>Alat Pengambilan Jersey:</strong> ${escapeHtml(receipt.pickup_note || 'Simpan Nota Bukti Pre-Order ini (unduh PNG atau simpan tautan) untuk ditunjukkan kepada panitia saat pengambilan kaos.')}
          </p>

          <div class="jrs-receipt-actions">
            <button type="button" class="jrs-btn-primary" id="btnDownloadJerseyReceipt">${icons.download} Unduh Nota PO (PNG)</button>
            <button type="button" class="jrs-btn-secondary" id="btnCopyJerseyReceiptUrl">${icons.copy} Salin Link Nota</button>
            ${isReceiptView
              ? `<button type="button" class="jrs-btn-secondary" id="btnRefreshJerseyReceipt">${icons.refresh} Cek Status Terbaru</button>`
              : `<button type="button" class="jrs-btn-secondary" id="btnOrderMoreJersey">Pesan Jersey Lagi</button>`}
            <a href="/jersey" data-link class="jrs-btn-secondary" style="${isReceiptView ? '' : 'display:none'}">Buat Pesanan Baru</a>
          </div>
        </section>
      </div>
    `;

    renderQrIntoBox(document.getElementById('jrsReceiptQrBox'), receiptUrl);
    document.getElementById('btnDownloadJerseyReceipt')?.addEventListener('click', () => downloadReceiptPng(receipt));
    document.getElementById('btnCopyJerseyReceiptUrl')?.addEventListener('click', () => {
      copyTextWithFallback(receiptUrl, 'Link Nota PO disalin.');
    });
    document.getElementById('btnRefreshJerseyReceipt')?.addEventListener('click', loadInitialData);
    document.getElementById('btnOrderMoreJersey')?.addEventListener('click', () => {
      state.receipt = null;
      state.proofFile = null;
      state.proofFileName = '';
      if (state.proofPreviewUrl) {
        URL.revokeObjectURL(state.proofPreviewUrl);
        state.proofPreviewUrl = '';
      }
      state.form = {
        buyer_name: '',
        whatsapp: '',
        address: '',
        jersey_size: (state.config?.size_options && state.config.size_options[0]) || 'L',
        qty: 1,
        sender_account: ''
      };
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function render() {
    if (!rootEl) return;

    if (state.loading) {
      rootEl.innerHTML = `
        <div class="jrs-state-card" role="status" aria-live="polite">
          <h2>Memuat Halaman Jersey</h2>
          <p>Mengambil informasi produk, harga, dan stok ukuran terbaru...</p>
        </div>
      `;
      return;
    }

    if (state.loadError) {
      rootEl.innerHTML = `
        <div class="jrs-state-card" role="alert">
          <h2>Gagal Memuat Halaman</h2>
          <p>${escapeHtml(state.loadError)}</p>
          <button type="button" class="jrs-btn-primary" id="btnRetryJerseyLoad" style="max-width:240px;margin:0 auto">Muat Ulang</button>
        </div>
      `;
      document.getElementById('btnRetryJerseyLoad')?.addEventListener('click', loadInitialData);
      return;
    }

    if (state.receipt) {
      renderReceiptView(state.receipt);
      return;
    }

    const cfg = state.config || {};
    const sizeOptions = Array.isArray(cfg.size_options) && cfg.size_options.length ? cfg.size_options : ['L', 'XL'];
    if (!sizeOptions.includes(state.form.jersey_size)) {
      state.form.jersey_size = sizeOptions[0];
    }
    const unitPrice = Number(cfg.price || 200000);
    const totalAmount = unitPrice * Number(state.form.qty || 1);
    const galleryUrls = Array.isArray(cfg.image_urls) && cfg.image_urls.length
      ? cfg.image_urls
      : (cfg.image_url ? [cfg.image_url] : []);
    if (state.activePhotoIndex >= galleryUrls.length) state.activePhotoIndex = 0;
    const activePhotoUrl = galleryUrls[state.activePhotoIndex] || '';

    rootEl.innerHTML = `
      <div class="jrs-grid">
        <section class="jrs-card">
          <div class="jrs-eyebrow-row">
            <span class="jrs-tag">OFFICIAL MERCHANDISE</span>
            <span class="jrs-status-pill ${cfg.is_open ? 'is-open' : 'is-closed'}">
              ${cfg.is_open ? 'PRE-ORDER DIBUKA' : 'PRE-ORDER DITUTUP'}
            </span>
          </div>

          <h1 class="jrs-title">${escapeHtml(cfg.title || 'Pembelian Jersey Mandiri')}</h1>
          <p class="jrs-subtitle">${escapeHtml(cfg.subtitle || 'Pre-order resmi jersey event untuk peserta dan umum.')}</p>

          <div class="jrs-gallery">
            <div class="jrs-media-frame">
              ${activePhotoUrl
                ? `
                  <button type="button" class="jrs-media-zoom-btn" id="btnJrsZoomPhoto" aria-label="Perbesar foto jersey">
                    <img id="jrsMainPhoto" src="${escapeHtml(activePhotoUrl)}" alt="${escapeHtml(cfg.title || 'Jersey Event')} (${state.activePhotoIndex + 1})" class="jrs-media-img">
                  </button>
                  ${galleryUrls.length > 1 ? `
                    <button type="button" class="jrs-gallery-nav is-prev" id="btnJrsPrevPhoto" aria-label="Foto sebelumnya">${icons.chevLeft}</button>
                    <button type="button" class="jrs-gallery-nav is-next" id="btnJrsNextPhoto" aria-label="Foto berikutnya">${icons.chevRight}</button>
                    <span class="jrs-gallery-counter" id="jrsPhotoCounter">${state.activePhotoIndex + 1} / ${galleryUrls.length}</span>
                  ` : ''}
                `
                : `<div class="jrs-media-placeholder">
                    ${icons.shirt}
                    <strong>Desain Foto Jersey Menyusul</strong>
                    <span>Gambar resmi jersey akan segera ditampilkan di sini. Pre-order sudah dapat dipesan.</span>
                  </div>`}
            </div>
            ${galleryUrls.length > 1 ? `
              <div class="jrs-gallery-thumbs" role="group" aria-label="Pilihan foto jersey">
                ${galleryUrls.map((url, idx) => `
                  <button type="button" class="jrs-thumb-btn ${idx === state.activePhotoIndex ? 'is-active' : ''}" data-jrs-thumb="${idx}" aria-label="Lihat foto ${idx + 1}">
                    <img src="${escapeHtml(url)}" alt="${escapeHtml(cfg.title || 'Jersey')} foto ${idx + 1}" loading="lazy">
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="jrs-price-box">
            <span class="jrs-price-lbl">Harga Resmi</span>
            <div>
              <span class="jrs-price-val">${escapeHtml(formatRupiah(unitPrice))}</span>
              <span class="jrs-price-unit">/ pcs</span>
            </div>
          </div>

          <div class="jrs-bank-box">
            <div class="jrs-bank-title">Rekening Tujuan Transfer</div>
            <div class="jrs-bank-row">
              <span class="jrs-bank-lbl">Bank</span>
              <span class="jrs-bank-val">${escapeHtml(cfg.bank_name || 'MANDIRI TASPEN')}</span>
            </div>
            <div class="jrs-bank-row">
              <span class="jrs-bank-lbl">Nomor Rekening</span>
              <span class="jrs-bank-val jrs-bank-acc-wrap">
                <span class="mono">${escapeHtml(cfg.account_number || '2013162773')}</span>
                <button type="button" class="jrs-btn-copy" id="btnCopyJerseyAccount">Salin</button>
              </span>
            </div>
            <div class="jrs-bank-row">
              <span class="jrs-bank-lbl">Atas Nama</span>
              <span class="jrs-bank-val">${escapeHtml(cfg.account_holder || 'DEVIN FADLULLAH')}</span>
            </div>
          </div>

          <p class="jrs-pickup-note">${escapeHtml(cfg.pickup_note || 'Simpan Nota Bukti Pre-Order untuk ditunjukkan saat pengambilan jersey ke panitia.')}</p>
        </section>

        <section class="jrs-card">
          ${!cfg.is_open
            ? `<div style="padding:12px 0">
                <h2 class="jrs-form-title">Pre-Order Ditutup Sementara</h2>
                <p class="jrs-form-desc" style="margin-bottom:0">Pemesanan jersey mandiri saat ini sedang ditutup oleh panitia.</p>
              </div>`
            : `
              <h2 class="jrs-form-title">Formulir Pemesanan Pre-Order</h2>
              <p class="jrs-form-desc">Lakukan transfer sesuai total tagihan ke rekening di samping, lalu isi formulir dan unggah bukti transfer di bawah.</p>

              ${state.errorMsg ? `<div class="jrs-error-banner" role="alert" style="margin-bottom:14px">${escapeHtml(state.errorMsg)}</div>` : ''}

              <form id="jerseyOrderForm" class="jrs-stack" novalidate>
                <div class="jrs-field">
                  <label class="jrs-label" for="jrsBuyerName">1. Nama Lengkap <span class="jrs-req">*</span></label>
                  <input class="jrs-input" id="jrsBuyerName" name="buyer_name" type="text" required maxlength="120" value="${escapeHtml(state.form.buyer_name)}" placeholder="Nama lengkap penerima jersey">
                </div>

                <div class="jrs-field">
                  <label class="jrs-label" for="jrsWhatsapp">2. Nomor WhatsApp Aktif <span class="jrs-req">*</span></label>
                  <input class="jrs-input" id="jrsWhatsapp" name="whatsapp" type="tel" required maxlength="30" value="${escapeHtml(state.form.whatsapp)}" placeholder="08xxxxxxxxxx">
                  <p class="jrs-hint">Digunakan panitia untuk mengirim Nota Pre-Order resmi dan info pengambilan jersey.</p>
                </div>

                <div class="jrs-field">
                  <label class="jrs-label" for="jrsAddress">3. Alamat Lengkap <span class="jrs-req">*</span></label>
                  <textarea class="jrs-textarea" id="jrsAddress" name="address" required maxlength="500" placeholder="Alamat domisili atau pengiriman">${escapeHtml(state.form.address)}</textarea>
                </div>

                <div class="jrs-grid-2">
                  <fieldset class="jrs-size-group">
                    <legend>4. Ukuran Jersey <span class="jrs-req">*</span></legend>
                    <div class="jrs-size-grid">
                      ${sizeOptions.map(sz => `
                        <label class="jrs-size-opt">
                          <input type="radio" name="jersey_size" value="${escapeHtml(sz)}" ${state.form.jersey_size === sz ? 'checked' : ''} style="accent-color:#1C3E24">
                          <span>${escapeHtml(sz)}</span>
                        </label>
                      `).join('')}
                    </div>
                  </fieldset>

                  <div class="jrs-field">
                    <label class="jrs-label" for="jrsQty">5. Jumlah (pcs) <span class="jrs-req">*</span></label>
                    <div class="jrs-qty-stepper">
                      <button type="button" class="jrs-qty-btn" id="btnJrsQtyMinus" aria-label="Kurangi jumlah">-</button>
                      <input class="jrs-qty-input" id="jrsQty" name="qty" type="number" min="1" max="20" value="${Number(state.form.qty || 1)}" readonly>
                      <button type="button" class="jrs-qty-btn" id="btnJrsQtyPlus" aria-label="Tambah jumlah">+</button>
                    </div>
                  </div>
                </div>

                <div class="jrs-total-bar">
                  <span>Total Transfer (${Number(state.form.qty || 1)} × ${escapeHtml(formatRupiah(unitPrice))})</span>
                  <strong id="jrsTotalDisplay">${escapeHtml(formatRupiah(totalAmount))}</strong>
                </div>

                <div class="jrs-field">
                  <label class="jrs-label" for="jrsSenderAcc">6. Nomor Rekening / Atas Nama Pengirim <span class="jrs-req">*</span></label>
                  <input class="jrs-input" id="jrsSenderAcc" name="sender_account" type="text" required maxlength="120" value="${escapeHtml(state.form.sender_account)}" placeholder="Contoh: 1234567890 - Budi Santoso">
                </div>

                <div class="jrs-field">
                  <label class="jrs-label" for="jrsProofFile">7. Unggah Bukti Transfer <span class="jrs-req">*</span></label>
                  <div class="jrs-file-box">
                    <input class="jrs-file-hidden" id="jrsProofFile" name="payment_proof" type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf">
                    <label class="jrs-file-trigger" for="jrsProofFile">
                      ${icons.upload}
                      <span>${state.proofFile ? 'Ganti Bukti Transfer' : 'Pilih Bukti Transfer (JPG, PNG, PDF)'}</span>
                    </label>
                    <div class="jrs-file-meta">
                      ${state.readingProof
                        ? 'Memproses berkas bukti transfer...'
                        : (state.proofFile
                          ? `${escapeHtml(state.proofFileName || state.proofFile.name)} (${Math.max(1, Math.round(state.proofFile.size / 1024))} KB)`
                          : 'Maksimal 1 berkas, ukuran maksimal 10 MB.')}
                    </div>
                    ${state.proofPreviewUrl ? `<img src="${state.proofPreviewUrl}" alt="Pratinjau bukti transfer" class="jrs-file-preview">` : ''}
                  </div>
                </div>

                <button type="submit" class="jrs-btn-primary" id="btnSubmitJerseyOrder" ${state.submitting || state.readingProof ? 'disabled' : ''}>
                  ${icons.check}
                  <span>${state.submitting ? 'Mengirim Pesanan...' : 'Kirim Pemesanan & Terbitkan Nota'}</span>
                </button>
              </form>
            `}
        </section>
      </div>
    `;

    document.getElementById('btnCopyJerseyAccount')?.addEventListener('click', () => {
      copyTextWithFallback(cfg.account_number || '2013162773', 'Nomor rekening disalin.');
    });

    function setActivePhoto(nextIndex) {
      if (!galleryUrls.length) return;
      state.activePhotoIndex = (nextIndex + galleryUrls.length) % galleryUrls.length;
      const mainImg = document.getElementById('jrsMainPhoto');
      const counter = document.getElementById('jrsPhotoCounter');
      if (mainImg) {
        mainImg.src = galleryUrls[state.activePhotoIndex];
        mainImg.alt = `${cfg.title || 'Jersey Event'} (${state.activePhotoIndex + 1})`;
      }
      if (counter) {
        counter.textContent = `${state.activePhotoIndex + 1} / ${galleryUrls.length}`;
      }
      rootEl.querySelectorAll('[data-jrs-thumb]').forEach(btn => {
        btn.classList.toggle('is-active', Number(btn.dataset.jrsThumb) === state.activePhotoIndex);
      });
    }

    function openLightbox() {
      if (!galleryUrls.length) return;
      document.getElementById('jrsPhotoLightbox')?.remove();
      const lb = document.createElement('div');
      lb.id = 'jrsPhotoLightbox';
      lb.className = 'jrs-lightbox';
      lb.setAttribute('role', 'dialog');
      lb.setAttribute('aria-modal', 'true');
      lb.setAttribute('aria-label', 'Pratinjau Foto Jersey');

      const renderLb = () => {
        const url = galleryUrls[state.activePhotoIndex] || galleryUrls[0];
        lb.innerHTML = `
          <button type="button" class="jrs-lightbox-close" id="btnCloseJrsLightbox" aria-label="Tutup pratinjau">${icons.close}</button>
          <div class="jrs-lightbox-stage">
            <img src="${escapeHtml(url)}" alt="${escapeHtml(cfg.title || 'Jersey')} (${state.activePhotoIndex + 1})" class="jrs-lightbox-img">
          </div>
          ${galleryUrls.length > 1 ? `
            <div class="jrs-lightbox-bar">
              <button type="button" class="jrs-btn-secondary" id="btnLbPrev" aria-label="Foto sebelumnya">${icons.chevLeft} Sebelumnya</button>
              <span>${state.activePhotoIndex + 1} / ${galleryUrls.length}</span>
              <button type="button" class="jrs-btn-secondary" id="btnLbNext" aria-label="Foto berikutnya">Berikutnya ${icons.chevRight}</button>
            </div>
          ` : ''}
        `;
        lb.querySelector('#btnCloseJrsLightbox')?.addEventListener('click', closeLb);
        lb.querySelector('#btnLbPrev')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setActivePhoto(state.activePhotoIndex - 1);
          renderLb();
        });
        lb.querySelector('#btnLbNext')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setActivePhoto(state.activePhotoIndex + 1);
          renderLb();
        });
      };

      const onKey = (ev) => {
        if (ev.key === 'Escape') closeLb();
        else if (ev.key === 'ArrowLeft' && galleryUrls.length > 1) {
          setActivePhoto(state.activePhotoIndex - 1);
          renderLb();
        } else if (ev.key === 'ArrowRight' && galleryUrls.length > 1) {
          setActivePhoto(state.activePhotoIndex + 1);
          renderLb();
        }
      };

      function closeLb() {
        document.removeEventListener('keydown', onKey);
        lb.remove();
        document.body.style.overflow = '';
      }

      document.body.appendChild(lb);
      document.body.style.overflow = 'hidden';
      document.addEventListener('keydown', onKey);
      lb.addEventListener('click', (ev) => {
        if (ev.target === lb) closeLb();
      });
      renderLb();
    }

    document.getElementById('btnJrsPrevPhoto')?.addEventListener('click', () => setActivePhoto(state.activePhotoIndex - 1));
    document.getElementById('btnJrsNextPhoto')?.addEventListener('click', () => setActivePhoto(state.activePhotoIndex + 1));
    document.getElementById('btnJrsZoomPhoto')?.addEventListener('click', openLightbox);
    rootEl.querySelectorAll('[data-jrs-thumb]').forEach(btn => {
      btn.addEventListener('click', () => setActivePhoto(Number(btn.dataset.jrsThumb)));
    });

    document.getElementById('btnJrsQtyMinus')?.addEventListener('click', () => {
      syncInputsFromDom();
      state.form.qty = Math.max(1, Number(state.form.qty || 1) - 1);
      render();
    });

    document.getElementById('btnJrsQtyPlus')?.addEventListener('click', () => {
      syncInputsFromDom();
      state.form.qty = Math.min(20, Number(state.form.qty || 1) + 1);
      render();
    });

    document.getElementById('jrsProofFile')?.addEventListener('change', async (e) => {
      syncInputsFromDom();
      const file = e.target.files?.[0];
      if (!file) return;
      const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
      if (!['.jpg', '.jpeg', '.png', '.pdf'].includes(ext)) {
        state.errorMsg = 'Format bukti transfer harus JPG, PNG, atau PDF.';
        e.target.value = '';
        render();
        return;
      }
      if (file.size <= 0) {
        state.errorMsg = 'Berkas bukti transfer kosong atau gagal dibaca.';
        e.target.value = '';
        render();
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        state.errorMsg = 'Ukuran berkas maksimal 10 MB.';
        e.target.value = '';
        render();
        return;
      }

      state.readingProof = true;
      state.errorMsg = '';
      render();

      try {
        const buf = typeof file.arrayBuffer === 'function'
          ? await file.arrayBuffer()
          : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error || new Error('Gagal membaca berkas.'));
            reader.readAsArrayBuffer(file);
          });
        if (!buf || !buf.byteLength) throw new Error('Berkas kosong.');

        const safeMime = file.type || (ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg'));
        const bufferedFile = typeof File === 'function'
          ? new File([buf], file.name, { type: safeMime, lastModified: file.lastModified || Date.now() })
          : new Blob([buf], { type: safeMime });

        state.proofFile = bufferedFile;
        state.proofFileName = file.name;
        if (state.proofPreviewUrl) {
          URL.revokeObjectURL(state.proofPreviewUrl);
          state.proofPreviewUrl = '';
        }
        if (safeMime.startsWith('image/')) {
          state.proofPreviewUrl = URL.createObjectURL(bufferedFile);
        }
      } catch {
        state.proofFile = null;
        state.proofFileName = '';
        state.errorMsg = 'Gagal membaca berkas bukti transfer. Pastikan foto tersedia secara lokal lalu pilih ulang.';
      } finally {
        state.readingProof = false;
        render();
      }
    });

    document.getElementById('jerseyOrderForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.submitting || state.readingProof) return;
      syncInputsFromDom();

      const f = state.form;
      let err = '';
      if (!f.buyer_name.trim()) err = 'Nama lengkap wajib diisi.';
      else if (f.whatsapp.replace(/\D/g, '').length < 9 || f.whatsapp.replace(/\D/g, '').length > 16) err = 'Nomor WhatsApp aktif tidak valid (minimal 9 digit).';
      else if (!f.address.trim()) err = 'Alamat lengkap wajib diisi.';
      else if (!f.jersey_size) err = 'Ukuran jersey wajib dipilih.';
      else if (!f.sender_account.trim()) err = 'Nomor rekening / nama pengirim wajib diisi.';
      else if (!state.proofFile) err = 'Unggah bukti transfer pembayaran terlebih dahulu.';

      if (err) {
        state.errorMsg = err;
        render();
        return;
      }

      state.submitting = true;
      state.errorMsg = '';
      render();

      try {
        const fd = new FormData();
        fd.append('buyer_name', f.buyer_name.trim());
        fd.append('whatsapp', f.whatsapp.trim());
        fd.append('address', f.address.trim());
        fd.append('jersey_size', f.jersey_size);
        fd.append('qty', String(Number(f.qty || 1)));
        fd.append('sender_account', f.sender_account.trim());
        fd.append('payment_proof', state.proofFile, state.proofFileName || state.proofFile.name || 'bukti-transfer.png');

        const res = await fetch('/api/jersey/orders', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Gagal mengirim pemesanan jersey.');
        }

        state.receipt = data.order;
        if (state.proofPreviewUrl) {
          URL.revokeObjectURL(state.proofPreviewUrl);
          state.proofPreviewUrl = '';
        }
        if (typeof showToast === 'function') {
          showToast(`Pesanan diterima (${data.order.order_code})`, 'success');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (submitErr) {
        state.errorMsg = submitErr.message || 'Gagal mengirim pemesanan.';
      } finally {
        state.submitting = false;
        render();
      }
    });
  }

  async function loadInitialData() {
    state.loading = true;
    state.loadError = '';
    render();

    try {
      if (isReceiptView) {
        if (!receiptTokenFromUrl) {
          throw new Error('Tautan nota tidak lengkap (token hilang).');
        }
        const res = await fetch(`/api/jersey/receipt/${encodeURIComponent(receiptCode)}?t=${encodeURIComponent(receiptTokenFromUrl)}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Nota tidak ditemukan.');
        }
        state.receipt = data.receipt;
      } else {
        const res = await fetch('/api/jersey/info', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal memuat info jersey.');
        state.config = data;
      }
    } catch (err) {
      state.loadError = err.message || 'Gagal menghubungi server.';
    } finally {
      state.loading = false;
      render();
    }
  }

  loadInitialData();
}

window.renderJerseyPage = renderJerseyPage;
