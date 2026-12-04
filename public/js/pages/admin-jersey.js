/**
 * Admin: Pembelian Jersey Mandiri (/winata/jersey)
 * Manajemen pesanan, verifikasi bukti transfer, ceklis penyerahan jersey,
 * pengiriman Nota PO via WhatsApp, serta upload gambar & pengaturan produk.
 */

async function renderAdminJersey() {
  loadCss('/css/admin.css?v=97');

  const adminUser = sessionStorage.getItem('adminUser') || localStorage.getItem('adminUser');
  if (!adminUser) {
    Router.navigate('/winata');
    return;
  }
  if (!sessionStorage.getItem('adminUser')) sessionStorage.setItem('adminUser', adminUser);

  const app = document.getElementById('app');
  const escapeHtml = window.escapeHtml || function (str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  function formatRupiah(val) {
    return `Rp ${Number(val || 0).toLocaleString('id-ID')}`;
  }

  function formatWibTime(value) {
    if (!value) return '-';
    if (typeof formatSosTime === 'function') {
      const f = formatSosTime(value, true);
      if (f && f !== '-') return `${f} WIB`;
    }
    return String(value).slice(0, 16);
  }

  function toWaDigits(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('0')) return '62' + digits.slice(1);
    if (digits.startsWith('62')) return digits;
    return '62' + digits;
  }

  const state = {
    activeTab: 'orders', // 'orders' | 'settings'
    loading: true,
    error: '',
    config: null,
    orders: [],
    summary: {
      total_orders: 0,
      total_pcs: 0,
      by_size: {},
      menunggu: 0,
      terverifikasi: 0,
      ditolak: 0,
      sudah_diserahkan: 0,
      belum_diambil: 0
    },
    search: '',
    filter: 'all',
    savingConfig: false,
    uploadingImage: false
  };

  app.innerHTML = `
    <div class="admin-layout">
      ${adminSidebar('jersey')}
      <main class="admin-content">
        <div class="page-header">
          <div class="page-header-title-col">
            <span class="page-header-tag">// MERCHANDISE · PRE-ORDER MANAGEMENT</span>
            <h1>Pembelian Jersey Mandiri</h1>
            <p style="color:#4B5563;font-size:13px;margin:4px 0 0">
              Verifikasi pembayaran, kirim Nota Pre-Order ke WhatsApp pembeli, ceklis penyerahan jersey, dan unggah foto jersey.
            </p>
          </div>
          <div class="page-header-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <a href="/jersey" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Lihat Halaman Publik</a>
            <button type="button" id="btnJrsAdminRefresh" class="btn btn-outline">Muat Ulang</button>
            <button type="button" id="btnJrsExportExcel" class="btn btn-primary" title="Unduh laporan pesanan jersey dalam format Excel (.xlsx)">Export Excel</button>
          </div>
        </div>

        <div class="aau-admin-tabs" role="tablist" aria-label="Menu Admin Jersey">
          <button type="button" class="aau-admin-tab active" role="tab" aria-selected="true" data-jrs-tab="orders">
            Daftar Pesanan &amp; Serah Terima
          </button>
          <button type="button" class="aau-admin-tab" role="tab" aria-selected="false" data-jrs-tab="settings">
            Gambar Jersey &amp; Pengaturan
          </button>
        </div>

        <div id="jrsAdminBody">
          <div class="card" style="text-align:center;padding:36px">Memuat data penjualan jersey...</div>
        </div>
      </main>
    </div>
  `;

  if (typeof setupAdminDrawer === 'function') setupAdminDrawer();
  if (typeof AdminSosMonitor !== 'undefined') AdminSosMonitor.init();

  const bodyEl = document.getElementById('jrsAdminBody');

  function recomputeSummary() {
    const bySize = {};
    let totalPcs = 0;
    let menunggu = 0;
    let terverifikasi = 0;
    let ditolak = 0;
    let sudahDiserahkan = 0;
    let belumDiambil = 0;

    for (const r of state.orders) {
      const qty = Number(r.qty || 1);
      if (r.payment_status !== 'Ditolak') {
        totalPcs += qty;
        const sz = String(r.jersey_size || '-').toUpperCase();
        bySize[sz] = (bySize[sz] || 0) + qty;
      }
      if (r.payment_status === 'Menunggu') menunggu += 1;
      else if (r.payment_status === 'Terverifikasi') terverifikasi += 1;
      else if (r.payment_status === 'Ditolak') ditolak += 1;

      if (r.pickup_status === 'Sudah Diserahkan') sudahDiserahkan += 1;
      else if (r.payment_status !== 'Ditolak') belumDiambil += 1;
    }

    state.summary = {
      total_orders: state.orders.length,
      total_pcs: totalPcs,
      by_size: bySize,
      menunggu,
      terverifikasi,
      ditolak,
      sudah_diserahkan: sudahDiserahkan,
      belum_diambil: belumDiambil
    };
  }

  function getFilteredOrders() {
    const q = state.search.trim().toLowerCase();
    return state.orders.filter(r => {
      if (state.filter === 'pending' && r.payment_status !== 'Menunggu') return false;
      if (state.filter === 'ready_pickup' && (r.payment_status !== 'Terverifikasi' || r.pickup_status === 'Sudah Diserahkan')) return false;
      if (state.filter === 'picked_up' && r.pickup_status !== 'Sudah Diserahkan') return false;
      if (state.filter === 'rejected' && r.payment_status !== 'Ditolak') return false;
      if (!q) return true;
      return [
        r.order_code,
        r.buyer_name,
        r.whatsapp,
        r.address,
        r.sender_account,
        r.jersey_size
      ].some(v => String(v || '').toLowerCase().includes(q));
    });
  }

  function openDialog(title, contentHtml, onMount) {
    document.querySelector('.aau-modal-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'aau-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="aau-modal-card">
        <div class="aau-modal-head">
          <h2 style="font-size:15px;font-weight:900;margin:0;color:#0D1117">${escapeHtml(title)}</h2>
          <button type="button" id="btnCloseJrsModal" class="btn btn-outline" style="padding:5px 12px;font-size:12px">Tutup</button>
        </div>
        <div class="aau-modal-body">${contentHtml}</div>
      </div>
    `;
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    const close = () => {
      document.removeEventListener('keydown', onEsc);
      overlay.remove();
      document.body.style.overflow = '';
    };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);
    document.getElementById('btnCloseJrsModal')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    if (typeof onMount === 'function') onMount(overlay, close);
  }

  async function openProofModal(order) {
    openDialog(`Bukti Transfer: ${order.order_code} (${order.buyer_name})`, '<p style="margin:0">Memuat berkas bukti transfer...</p>', async (overlay) => {
      const modalBody = overlay.querySelector('.aau-modal-body');
      try {
        const res = await fetch(`/api/admin/jersey/orders/${order.id}/proof`, { credentials: 'include' });
        if (!res.ok) throw new Error('Berkas bukti transfer tidak ditemukan.');
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const isPdf = (order.payment_proof_mime || '').includes('pdf') || (order.payment_proof_path || '').toLowerCase().endsWith('.pdf');

        modalBody.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
            <div>
              <strong>Rekening Pengirim:</strong> ${escapeHtml(order.sender_account)}<br>
              <strong>Pesanan:</strong> Ukuran ${escapeHtml(order.jersey_size)} (${Number(order.qty || 1)} pcs) · <strong>Total:</strong> ${escapeHtml(formatRupiah(order.total_amount))}
            </div>
            <a href="${blobUrl}" download="${escapeHtml(order.payment_proof_original_name || order.order_code)}" class="btn btn-outline">Unduh Berkas</a>
          </div>
          ${isPdf
            ? `<iframe src="${blobUrl}" title="Pratinjau PDF Bukti Transfer" style="width:100%;height:460px;border:1px solid #CBD5E1;border-radius:8px"></iframe>`
            : `<img src="${blobUrl}" alt="Bukti transfer ${escapeHtml(order.order_code)}" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #CBD5E1;display:block;margin:0 auto">`}
        `;
      } catch (err) {
        modalBody.innerHTML = `<div class="aau-admin-pill is-bad" style="display:block;padding:12px">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  async function patchOrder(orderId, payload, successToast) {
    try {
      const res = await fetch(`/api/admin/jersey/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal memperbarui pesanan.');
      const idx = state.orders.findIndex(o => o.id === orderId);
      if (idx >= 0) state.orders[idx] = data.order;
      recomputeSummary();
      refreshTableAndStats();
      if (successToast && typeof showToast === 'function') showToast(successToast, 'success');
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message, 'error');
      renderBody();
    }
  }

  function buildReceiptWaUrl(order) {
    const waDigits = toWaDigits(order.whatsapp);
    if (!waDigits) return '';
    const receiptUrl = `${window.location.origin}/jersey/nota/${encodeURIComponent(order.order_code)}?t=${encodeURIComponent(order.receipt_token)}`;
    const statusText = order.payment_status === 'Terverifikasi'
      ? 'TERVERIFIKASI (LUNAS)'
      : (order.payment_status === 'Ditolak' ? 'DITOLAK / PERLU KONFIRMASI' : 'MENUNGGU VERIFIKASI');
    const text = [
      `Halo ${order.buyer_name},`,
      '',
      `Berikut Nota Bukti Pre-Order Pembelian Jersey Mandiri Anda:`,
      `Kode Order : ${order.order_code}`,
      `Ukuran     : ${order.jersey_size} (${Number(order.qty || 1)} pcs)`,
      `Total      : ${formatRupiah(order.total_amount)}`,
      `Status     : ${statusText}`,
      '',
      `Simpan dan tunjukkan Nota Pre-Order digital berikut ke panitia saat pengambilan jersey:`,
      receiptUrl
    ].join('\n');
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;
  }

  function buildRowsHtml(filtered) {
    if (!filtered.length) {
      return `<tr><td colspan="7" style="text-align:center;padding:28px;color:#475569">
        ${state.orders.length === 0 ? 'Belum ada pesanan Pembelian Jersey Mandiri.' : 'Tidak ada pesanan yang cocok dengan filter.'}
      </td></tr>`;
    }

    return filtered.map(r => {
      const isPickedUp = r.pickup_status === 'Sudah Diserahkan';
      const waSentPill = Number(r.wa_receipt_sent || 0) === 1
        ? `<div style="margin-top:4px"><span class="aau-admin-pill is-valid">Nota WA Terkirim</span></div>`
        : '';
      const receiptUrl = `${window.location.origin}/jersey/nota/${encodeURIComponent(r.order_code)}?t=${encodeURIComponent(r.receipt_token)}`;

      return `
        <tr data-order-id="${r.id}">
          <td style="vertical-align:top">
            <strong style="font-family:var(--font-mono);font-size:13px;color:#0D1117">${escapeHtml(r.order_code)}</strong>
            <div style="font-size:11px;color:#475569">${escapeHtml(formatWibTime(r.created_at))}</div>
            ${waSentPill}
          </td>
          <td style="vertical-align:top">
            <div style="font-weight:800;color:#0D1117">${escapeHtml(r.buyer_name)}</div>
            <div style="font-size:12px;color:#334155;font-family:var(--font-mono)">${escapeHtml(r.whatsapp)}</div>
            <div style="font-size:11.5px;color:#475569;margin-top:2px;max-width:240px">${escapeHtml(r.address)}</div>
          </td>
          <td style="vertical-align:top">
            <div style="font-weight:800;color:#0D1117">Ukuran ${escapeHtml(r.jersey_size)} · <span class="mono">${Number(r.qty || 1)} pcs</span></div>
            <div style="font-family:var(--font-mono);font-weight:800;color:#065F46;font-size:12.5px">${escapeHtml(formatRupiah(r.total_amount))}</div>
            <div style="font-size:11.5px;color:#475569;margin-top:2px">Pengirim: ${escapeHtml(r.sender_account)}</div>
          </td>
          <td style="vertical-align:top">
            <button type="button" class="btn btn-outline btn-jrs-proof aau-btn-compact is-inline" data-id="${r.id}">Lihat Bukti</button>
          </td>
          <td style="vertical-align:top">
            <select class="aau-admin-select-inline sel-jrs-payment" style="padding-right:34px;min-width:132px" data-id="${r.id}" aria-label="Status Pembayaran ${escapeHtml(r.order_code)}">
              ${['Menunggu', 'Terverifikasi', 'Ditolak'].map(opt => `<option value="${opt}" ${r.payment_status === opt ? 'selected' : ''}>${opt}</option>`).join('')}
            </select>
          </td>
          <td style="vertical-align:top">
            <label style="display:inline-flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;border:1.5px solid ${isPickedUp ? '#10B981' : '#CBD5E1'};background:${isPickedUp ? '#ECFDF5' : '#FFFFFF'};cursor:pointer;font-size:12px;font-weight:800;color:${isPickedUp ? '#065F46' : '#0D1117'};min-height:36px">
              <input type="checkbox" class="chk-jrs-pickup" data-id="${r.id}" ${isPickedUp ? 'checked' : ''} style="width:16px;height:16px;accent-color:#1C3E24">
              <span>${isPickedUp ? 'Sudah Diserahkan' : 'Belum Diambil'}</span>
            </label>
            ${r.picked_up_at ? `<div style="font-size:11px;color:#065F46;margin-top:4px">${escapeHtml(formatWibTime(r.picked_up_at))}</div>` : ''}
          </td>
          <td style="vertical-align:top">
            <div style="display:flex;flex-direction:column;gap:5px;min-width:120px">
              <button type="button" class="btn btn-primary btn-jrs-wa aau-btn-compact" data-id="${r.id}">Kirim Nota WA</button>
              <a href="${escapeHtml(receiptUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline aau-btn-compact" style="text-align:center">Lihat Nota PO</a>
              <button type="button" class="btn btn-danger btn-jrs-delete aau-btn-compact" data-id="${r.id}">Hapus</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function wireTableEvents(tbody) {
    if (!tbody) return;
    tbody.querySelectorAll('.btn-jrs-proof').forEach(btn => {
      btn.addEventListener('click', () => {
        const order = state.orders.find(o => o.id === Number(btn.dataset.id));
        if (order) openProofModal(order);
      });
    });

    tbody.querySelectorAll('.sel-jrs-payment').forEach(sel => {
      sel.addEventListener('change', () => {
        const id = Number(sel.dataset.id);
        patchOrder(id, { payment_status: sel.value }, `Status pembayaran diperbarui ke ${sel.value}.`);
      });
    });

    tbody.querySelectorAll('.chk-jrs-pickup').forEach(chk => {
      chk.addEventListener('change', () => {
        const id = Number(chk.dataset.id);
        const nextStatus = chk.checked ? 'Sudah Diserahkan' : 'Belum Diambil';
        patchOrder(id, { pickup_status: nextStatus }, nextStatus === 'Sudah Diserahkan' ? 'Jersey ditandai sudah diserahkan.' : 'Status serah terima dikembalikan ke Belum Diambil.');
      });
    });

    tbody.querySelectorAll('.btn-jrs-wa').forEach(btn => {
      btn.addEventListener('click', async () => {
        const order = state.orders.find(o => o.id === Number(btn.dataset.id));
        if (!order) return;
        const waUrl = buildReceiptWaUrl(order);
        if (!waUrl) {
          if (typeof showToast === 'function') showToast('Nomor WhatsApp pembeli tidak valid.', 'error');
          return;
        }
        window.open(waUrl, '_blank', 'noopener,noreferrer');
        if (Number(order.wa_receipt_sent || 0) !== 1) {
          await patchOrder(order.id, { wa_receipt_sent: 1 }, 'Nota WA dikirim & dicatat.');
        }
      });
    });

    tbody.querySelectorAll('.btn-jrs-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        const order = state.orders.find(o => o.id === Number(btn.dataset.id));
        if (!order) return;
        if (!confirm(`Hapus pesanan ${order.order_code} (${order.buyer_name})?`)) return;
        try {
          const res = await fetch(`/api/admin/jersey/orders/${order.id}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menghapus pesanan.');
          state.orders = state.orders.filter(o => o.id !== order.id);
          recomputeSummary();
          refreshTableAndStats();
          if (typeof showToast === 'function') showToast(`Pesanan ${order.order_code} dihapus.`, 'info');
        } catch (err) {
          if (typeof showToast === 'function') showToast(err.message, 'error');
        }
      });
    });
  }

  function refreshTableAndStats() {
    if (state.activeTab !== 'orders') return;
    const filtered = getFilteredOrders();
    const tbody = document.getElementById('jrsOrdersTbody');
    const countEl = document.getElementById('jrsFilterCount');
    if (tbody) {
      tbody.innerHTML = buildRowsHtml(filtered);
      wireTableEvents(tbody);
    }
    if (countEl) {
      countEl.textContent = `Menampilkan ${filtered.length} dari ${state.orders.length} pesanan`;
    }
    const s = state.summary;
    const statTotal = document.getElementById('jrsStatTotal');
    const statPcs = document.getElementById('jrsStatPcs');
    const statMenunggu = document.getElementById('jrsStatMenunggu');
    const statVerif = document.getElementById('jrsStatVerif');
    const statPicked = document.getElementById('jrsStatPicked');
    if (statTotal) statTotal.textContent = String(s.total_orders);
    if (statPcs) {
      const sizeBreakdown = Object.entries(s.by_size || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
      statPcs.innerHTML = sizeBreakdown
        ? `${s.total_pcs}<div style="font-size:11px;font-weight:600;color:#475569;margin-top:2px">${escapeHtml(sizeBreakdown)}</div>`
        : `${s.total_pcs}`;
    }
    if (statMenunggu) statMenunggu.textContent = String(s.menunggu);
    if (statVerif) statVerif.textContent = String(s.terverifikasi);
    if (statPicked) statPicked.textContent = String(s.sudah_diserahkan);
  }

  function renderOrdersTab() {
    const s = state.summary;
    const filtered = getFilteredOrders();
    const sizeBreakdown = Object.entries(s.by_size || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');

    bodyEl.innerHTML = `
      <div class="aau-admin-stats">
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Total Pesanan</div>
          <div class="aau-admin-stat-val" id="jrsStatTotal">${s.total_orders}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Total Kaos (pcs)</div>
          <div class="aau-admin-stat-val" id="jrsStatPcs">${sizeBreakdown
            ? `${s.total_pcs}<div style="font-size:11px;font-weight:600;color:#475569;margin-top:2px">${escapeHtml(sizeBreakdown)}</div>`
            : `${s.total_pcs}`}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Menunggu Verifikasi</div>
          <div class="aau-admin-stat-val" id="jrsStatMenunggu" style="color:#92400E">${s.menunggu}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Terverifikasi (Lunas)</div>
          <div class="aau-admin-stat-val" id="jrsStatVerif" style="color:#065F46">${s.terverifikasi}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Sudah Diserahkan</div>
          <div class="aau-admin-stat-val" id="jrsStatPicked" style="color:#1C3E24">${s.sudah_diserahkan}</div>
        </div>
      </div>

      <div class="card">
        <div class="aau-admin-toolbar">
          <input type="text" id="jrsAdminSearch" class="aau-admin-search" value="${escapeHtml(state.search)}" placeholder="Cari kode order, nama, WA, alamat, pengirim..." aria-label="Cari pesanan jersey">
          <div class="aau-admin-filter-group">
            <select id="jrsAdminFilter" class="aau-admin-select-inline" style="padding-right:34px" aria-label="Filter pesanan jersey">
              <option value="all" ${state.filter === 'all' ? 'selected' : ''}>Semua Pesanan</option>
              <option value="pending" ${state.filter === 'pending' ? 'selected' : ''}>Menunggu Verifikasi</option>
              <option value="ready_pickup" ${state.filter === 'ready_pickup' ? 'selected' : ''}>Lunas - Belum Diambil</option>
              <option value="picked_up" ${state.filter === 'picked_up' ? 'selected' : ''}>Sudah Diserahkan</option>
              <option value="rejected" ${state.filter === 'rejected' ? 'selected' : ''}>Ditolak</option>
            </select>
          </div>
          <span class="aau-admin-count" id="jrsFilterCount">Menampilkan ${filtered.length} dari ${state.orders.length} pesanan</span>
        </div>

        <div class="table-responsive-wrapper">
          <table class="rider-table aau-admin-table">
            <thead>
              <tr>
                <th>Kode Order</th>
                <th>Pembeli</th>
                <th>Pesanan &amp; Pengirim</th>
                <th>Bukti</th>
                <th>Pembayaran</th>
                <th>Serah Terima Jersey</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody id="jrsOrdersTbody">${buildRowsHtml(filtered)}</tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('jrsAdminSearch')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      refreshTableAndStats();
    });
    document.getElementById('jrsAdminFilter')?.addEventListener('change', (e) => {
      state.filter = e.target.value;
      refreshTableAndStats();
    });
    wireTableEvents(document.getElementById('jrsOrdersTbody'));
  }

  function renderSettingsTab() {
    const cfg = state.config || {};
    const galleryUrls = Array.isArray(cfg.image_urls) && cfg.image_urls.length
      ? cfg.image_urls
      : (cfg.image_url ? [cfg.image_url] : []);
    const remainingSlots = Math.max(0, 8 - galleryUrls.length);

    bodyEl.innerHTML = `
      <div class="card" style="margin-bottom:20px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div>
            <h2 style="font-size:15.5px;font-weight:900;color:#0D1117;margin:0 0 4px">Galeri Foto Jersey (Halaman Depan)</h2>
            <p style="font-size:12.5px;color:#475569;margin:0">
              Unggah hingga <strong>8 foto</strong> sekaligus (JPG, PNG, WEBP, maks 5 MB/foto). Semua foto tampil di galeri halaman <code>/jersey</code>.
            </p>
          </div>
          <span class="aau-admin-pill ${galleryUrls.length ? 'is-valid' : 'is-warn'}">${galleryUrls.length} / 8 Foto</span>
        </div>

        ${galleryUrls.length > 0 ? `
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:12px;margin-bottom:16px">
            ${galleryUrls.map((url, idx) => `
              <div style="border:1.5px solid ${idx === 0 ? '#1C3E24' : '#CBD5E1'};border-radius:10px;padding:8px;background:#FFFFFF;display:flex;flex-direction:column;gap:8px">
                <div style="position:relative;aspect-ratio:1/1;background:#F8FAFC;border-radius:7px;overflow:hidden;border:1px solid #E2E8F0">
                  <img src="${escapeHtml(url)}" alt="Foto Jersey ${idx + 1}" style="width:100%;height:100%;object-fit:contain;display:block">
                  ${idx === 0 ? `<span class="aau-admin-pill is-valid" style="position:absolute;top:6px;left:6px;font-size:10px;padding:2px 7px">Foto Utama</span>` : ''}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  ${idx > 0 ? `<button type="button" class="btn btn-outline aau-btn-compact btn-jrs-set-cover" data-url="${escapeHtml(url)}" style="flex:1">Jadikan Utama</button>` : ''}
                  <button type="button" class="btn btn-danger aau-btn-compact btn-jrs-del-one" data-url="${escapeHtml(url)}" style="${idx === 0 ? 'width:100%' : ''}">Hapus</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div style="padding:20px;text-align:center;background:#F8FAFC;border:1.5px dashed #CBD5E1;border-radius:10px;color:#64748B;font-size:12.5px;margin-bottom:14px">
            Belum ada foto jersey diunggah. Pilih 1 atau beberapa foto di bawah lalu klik Unggah Foto Jersey.
          </div>
        `}

        <div style="display:flex;flex-direction:column;gap:10px">
          <input type="file" id="jrsConfigImageInput" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple class="input" ${remainingSlots === 0 ? 'disabled' : ''}>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <button type="button" id="btnUploadJerseyImg" class="btn btn-primary" ${state.uploadingImage || remainingSlots === 0 ? 'disabled' : ''}>
              ${state.uploadingImage ? 'Mengunggah Foto...' : (remainingSlots === 0 ? 'Kuota 8 Foto Penuh' : 'Unggah Foto Jersey')}
            </button>
            ${galleryUrls.length > 0 ? `<button type="button" id="btnDeleteJerseyImg" class="btn btn-outline">Hapus Semua Foto</button>` : ''}
            <span style="font-size:12px;color:#64748B">Tips: Saat memilih file, Anda bisa blok/pilih 4 foto sekaligus.</span>
          </div>
        </div>
      </div>

      <form class="card" id="jrsConfigForm">
        <h2 style="font-size:15.5px;font-weight:900;color:#0D1117;margin:0 0 14px">Pengaturan Produk &amp; Rekening Pembayaran</h2>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgJrsTitle">Judul Halaman Produk</label>
            <input class="input" type="text" id="cfgJrsTitle" maxlength="120" value="${escapeHtml(cfg.title || 'Pembelian Jersey Mandiri')}">
          </div>
          <div class="form-group">
            <label for="cfgJrsOpen">Status Pre-Order</label>
            <select class="input" id="cfgJrsOpen" style="padding-right:34px">
              <option value="1" ${cfg.is_open ? 'selected' : ''}>Dibuka (Menerima Pesanan)</option>
              <option value="0" ${!cfg.is_open ? 'selected' : ''}>Ditutup Sementara</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label for="cfgJrsSubtitle">Subjudul / Deskripsi Singkat</label>
          <input class="input" type="text" id="cfgJrsSubtitle" maxlength="300" value="${escapeHtml(cfg.subtitle || '')}">
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgJrsPrice">Harga Satuan Jersey (Rp)</label>
            <input class="input" type="number" min="1000" step="1000" id="cfgJrsPrice" value="${Number(cfg.price || 200000)}">
          </div>
          <div class="form-group">
            <label for="cfgJrsSizes">Pilihan Ukuran (Pisahkan Koma)</label>
            <input class="input" type="text" id="cfgJrsSizes" maxlength="100" value="${escapeHtml(cfg.available_sizes || 'L, XL')}" placeholder="L, XL">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgJrsBank">Bank Pembayaran</label>
            <input class="input" type="text" id="cfgJrsBank" maxlength="80" value="${escapeHtml(cfg.bank_name || 'MANDIRI TASPEN')}">
          </div>
          <div class="form-group">
            <label for="cfgJrsAccNum">Nomor Rekening</label>
            <input class="input" type="text" id="cfgJrsAccNum" maxlength="60" value="${escapeHtml(cfg.account_number || '2013162773')}">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgJrsHolder">Atas Nama Rekening</label>
            <input class="input" type="text" id="cfgJrsHolder" maxlength="120" value="${escapeHtml(cfg.account_holder || 'DEVIN FADLULLAH')}">
          </div>
          <div class="form-group">
            <label for="cfgJrsAdminWa">Nomor WhatsApp Admin</label>
            <input class="input" type="tel" id="cfgJrsAdminWa" maxlength="30" value="${escapeHtml(cfg.admin_whatsapp || '')}">
          </div>
        </div>

        <div class="form-group">
          <label for="cfgJrsPickupNote">Catatan Pengambilan Jersey (Tampil di Halaman &amp; Nota PO)</label>
          <textarea class="input" id="cfgJrsPickupNote" rows="2" maxlength="400">${escapeHtml(cfg.pickup_note || '')}</textarea>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:14px">
          <button type="submit" class="btn btn-primary" id="btnSaveJrsConfig" ${state.savingConfig ? 'disabled' : ''}>
            ${state.savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan Jersey'}
          </button>
        </div>
      </form>
    `;

    document.getElementById('btnUploadJerseyImg')?.addEventListener('click', async () => {
      const input = document.getElementById('jrsConfigImageInput');
      const selectedFiles = Array.from(input?.files || []);
      if (selectedFiles.length === 0) {
        if (typeof showToast === 'function') showToast('Pilih minimal 1 gambar jersey terlebih dahulu.', 'error');
        return;
      }
      if (selectedFiles.length > remainingSlots) {
        if (typeof showToast === 'function') showToast(`Sisa slot hanya ${remainingSlots} foto (maksimal 8 foto).`, 'error');
        return;
      }

      const bufferedEntries = [];
      try {
        for (const f of selectedFiles) {
          const buf = typeof f.arrayBuffer === 'function'
            ? await f.arrayBuffer()
            : await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(reader.error || new Error('Gagal membaca file gambar.'));
              reader.readAsArrayBuffer(f);
            });
          const safeMime = f.type || 'image/jpeg';
          const safeFile = typeof File === 'function'
            ? new File([buf], f.name, { type: safeMime, lastModified: f.lastModified || Date.now() })
            : new Blob([buf], { type: safeMime });
          bufferedEntries.push({ file: safeFile, name: f.name || 'jersey.jpg' });
        }
      } catch (readErr) {
        if (typeof showToast === 'function') showToast(readErr.message || 'Gagal membaca file gambar.', 'error');
        return;
      }

      state.uploadingImage = true;
      renderSettingsTab();
      try {
        const fd = new FormData();
        for (const item of bufferedEntries) {
          fd.append('jersey_images', item.file, item.name);
        }
        const res = await fetch('/api/admin/jersey/config/image', {
          method: 'POST',
          credentials: 'include',
          body: fd
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Gagal mengunggah gambar.');
        state.config = data.config;
        if (typeof showToast === 'function') showToast(`${bufferedEntries.length} foto jersey berhasil ditambahkan.`, 'success');
      } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
      } finally {
        state.uploadingImage = false;
        renderSettingsTab();
      }
    });

    bodyEl.querySelectorAll('.btn-jrs-set-cover').forEach(btn => {
      btn.addEventListener('click', async () => {
        const coverUrl = btn.dataset.url;
        if (!coverUrl) return;
        try {
          const res = await fetch('/api/admin/jersey/config/image', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ cover_url: coverUrl })
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || 'Gagal mengatur foto utama.');
          state.config = data.config;
          renderSettingsTab();
          if (typeof showToast === 'function') showToast('Foto utama jersey diperbarui.', 'success');
        } catch (err) {
          if (typeof showToast === 'function') showToast(err.message, 'error');
        }
      });
    });

    bodyEl.querySelectorAll('.btn-jrs-del-one').forEach(btn => {
      btn.addEventListener('click', async () => {
        const url = btn.dataset.url;
        if (!url || !confirm('Hapus foto jersey ini?')) return;
        try {
          const res = await fetch(`/api/admin/jersey/config/image?url=${encodeURIComponent(url)}`, {
            method: 'DELETE',
            credentials: 'include'
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menghapus foto.');
          state.config = data.config;
          renderSettingsTab();
          if (typeof showToast === 'function') showToast('Foto jersey dihapus.', 'info');
        } catch (err) {
          if (typeof showToast === 'function') showToast(err.message, 'error');
        }
      });
    });

    document.getElementById('btnDeleteJerseyImg')?.addEventListener('click', async () => {
      if (!confirm('Hapus semua foto jersey saat ini?')) return;
      try {
        const res = await fetch('/api/admin/jersey/config/image', {
          method: 'DELETE',
          credentials: 'include'
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menghapus gambar.');
        state.config = data.config;
        renderSettingsTab();
        if (typeof showToast === 'function') showToast('Semua foto jersey dihapus.', 'info');
      } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
      }
    });

    document.getElementById('jrsConfigForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.savingConfig) return;
      const payload = {
        title: document.getElementById('cfgJrsTitle').value,
        is_open: document.getElementById('cfgJrsOpen').value === '1',
        subtitle: document.getElementById('cfgJrsSubtitle').value,
        price: Number(document.getElementById('cfgJrsPrice').value),
        available_sizes: document.getElementById('cfgJrsSizes').value,
        bank_name: document.getElementById('cfgJrsBank').value,
        account_number: document.getElementById('cfgJrsAccNum').value,
        account_holder: document.getElementById('cfgJrsHolder').value,
        admin_whatsapp: document.getElementById('cfgJrsAdminWa').value,
        pickup_note: document.getElementById('cfgJrsPickupNote').value
      };
      state.savingConfig = true;
      renderSettingsTab();
      try {
        const res = await fetch('/api/admin/jersey/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menyimpan pengaturan.');
        state.config = data.config;
        if (typeof showToast === 'function') showToast('Pengaturan Pembelian Jersey disimpan.', 'success');
      } catch (err) {
        if (typeof showToast === 'function') showToast(err.message, 'error');
      } finally {
        state.savingConfig = false;
        renderSettingsTab();
      }
    });
  }

  function renderBody() {
    if (state.loading) {
      bodyEl.innerHTML = '<div class="card" style="text-align:center;padding:36px">Memuat data penjualan jersey...</div>';
      return;
    }
    if (state.error) {
      bodyEl.innerHTML = `<div class="card" style="padding:24px"><div class="aau-admin-pill is-bad">${escapeHtml(state.error)}</div></div>`;
      return;
    }
    if (state.activeTab === 'orders') renderOrdersTab();
    else renderSettingsTab();
  }

  async function loadAllData() {
    state.loading = true;
    state.error = '';
    renderBody();
    try {
      const [cfgRes, ordRes] = await Promise.all([
        fetch('/api/admin/jersey/config', { credentials: 'include' }),
        fetch('/api/admin/jersey/orders', { credentials: 'include' })
      ]);
      if (cfgRes.status === 401 || ordRes.status === 401) {
        Router.navigate('/winata');
        return;
      }
      const cfgData = await cfgRes.json();
      const ordData = await ordRes.json();
      if (!cfgRes.ok) throw new Error(cfgData.error || 'Gagal memuat pengaturan jersey.');
      if (!ordRes.ok) throw new Error(ordData.error || 'Gagal memuat pesanan jersey.');
      state.config = cfgData.config;
      state.orders = ordData.orders || [];
      recomputeSummary();
    } catch (err) {
      state.error = err.message || 'Gagal memuat data admin jersey.';
    } finally {
      state.loading = false;
      renderBody();
    }
  }

  document.querySelectorAll('[data-jrs-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.jrsTab;
      if (state.activeTab === tab) return;
      state.activeTab = tab;
      document.querySelectorAll('[data-jrs-tab]').forEach(b => {
        const isAct = b.dataset.jrsTab === tab;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', String(isAct));
      });
      renderBody();
    });
  });

  document.getElementById('btnJrsAdminRefresh')?.addEventListener('click', loadAllData);

  const exportBtn = document.getElementById('btnJrsExportExcel');
  exportBtn?.addEventListener('click', async () => {
    const origText = exportBtn.textContent;
    exportBtn.disabled = true;
    exportBtn.textContent = 'Menyiapkan Excel...';
    try {
      const res = await fetch('/api/admin/jersey/export.xlsx', { credentials: 'include' });
      if (!res.ok) throw new Error('Gagal menyiapkan file Excel.');
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
      const todayFallback = new Date().toISOString().slice(0, 10);
      const filename = filenameMatch?.[1] || `jersey-mandiri-orders-${todayFallback}.xlsx`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (typeof showToast === 'function') showToast('File Excel laporan jersey berhasil diunduh.', 'success');
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message || 'Gagal export Excel.', 'error');
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = origText;
    }
  });

  loadAllData();
}

window.renderAdminJersey = renderAdminJersey;
