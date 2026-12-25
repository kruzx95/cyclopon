/**
 * Race Control: ALA-ALA ULTRA 2027 Registration Verification & Configuration
 * Implements Section D, E, and G workflows directly inside Race Control.
 */

async function renderAdminAlaUltra() {
  loadCss('/css/admin.css?v=92');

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

  const formatWibTimestamp = (value) => {
    if (!value) return '-';
    if (typeof formatSosTime === 'function') {
      const formatted = formatSosTime(value, true);
      if (formatted && formatted !== '-') return `${formatted} WIB`;
    }
    return String(value).slice(0, 16);
  };

  const state = {
    activeTab: 'registrations', // 'registrations' | 'settings'
    loading: true,
    error: null,
    config: null,
    events: [],
    registrations: [],
    summary: { total: 0, menunggu: 0, disetujui: 0, ditolak: 0, wa_terkirim: 0, sudah_grup: 0 },
    search: '',
    statusFilter: 'all',
    extraFilter: 'all',
    savingConfig: false,
    settingsDraft: null
  };

  app.innerHTML = `
    <div class="admin-layout">
      ${adminSidebar('ala-ultra')}
      <main class="admin-content">
        <div class="page-header">
          <div class="page-header-title-col">
            <span class="page-header-tag">// RACE CONTROL · EVENT REGISTRATION MANAGEMENT</span>
            <h1>ALA-ALA ULTRA 2027</h1>
            <p style="color:#4B5563;font-size:13px;margin:4px 0 0">
              Verifikasi data peserta, tautan Strava, bukti transfer, undangan grup WhatsApp, serta pengaturan formulir &amp; pembayaran.
            </p>
          </div>
          <div class="page-header-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <a href="/ala-ala-ultra" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Lihat Formulir Publik</a>
            <button type="button" id="btnAauQrShare" class="btn btn-outline" style="min-height:44px">QR Link Pendaftaran</button>
            <button type="button" id="btnAauRefresh" class="btn btn-outline">Muat Ulang</button>
            <button type="button" id="btnAauExportExcel" class="btn btn-primary" title="Unduh laporan pendaftaran dalam format Excel (.xlsx)">Export Excel</button>
          </div>
        </div>

        <div class="aau-admin-tabs" role="tablist" aria-label="Menu Race Control ALA-ALA ULTRA">
          <button type="button" class="aau-admin-tab active" role="tab" aria-selected="true" data-aau-tab="registrations">
            Verifikasi &amp; Daftar Peserta
          </button>
          <button type="button" class="aau-admin-tab" role="tab" aria-selected="false" data-aau-tab="settings">
            Pengaturan Form &amp; Pembayaran
          </button>
        </div>

        <div id="aauAdminBody"></div>
      </main>
    </div>
  `;

  setupAdminDrawer();
  AdminSosMonitor.init();

  const bodyEl = document.getElementById('aauAdminBody');

  function formatRupiah(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '-';
    return `Rp ${n.toLocaleString('id-ID')}`;
  }

  function normalizeWaPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('0')) return '62' + d.slice(1);
    if (d.startsWith('8')) return '62' + d;
    return d;
  }

  function renderSafeStravaLink(url, kind, label, inlineStyle = '', btnClass = 'btn btn-outline') {
    const check = typeof window.validateStravaUrl === 'function'
      ? window.validateStravaUrl(url, kind)
      : { valid: /^https:\/\//i.test(String(url || '').trim()) };
    if (check.valid) {
      const clsAttr = btnClass ? ` class="${btnClass}"` : '';
      const styleAttr = inlineStyle ? ` style="${inlineStyle}"` : '';
      return `<a href="${escapeHtml(check.url || url)}" target="_blank" rel="noopener noreferrer"${clsAttr}${styleAttr}>${escapeHtml(label)}</a>`;
    }
    return `<span class="aau-admin-pill is-bad" title="${escapeHtml(url || 'URL tidak valid')}">${escapeHtml(label)}: Tautan Bukan Strava</span>`;
  }

  function statusPillClass(status) {
    if (status === 'Disetujui' || status === 'Valid' || status === 'Terkirim' || status === 'Sudah Bergabung') {
      return 'is-valid';
    }
    if (status === 'Ditolak' || status === 'Tidak Valid') {
      return 'is-bad';
    }
    return 'is-warn';
  }

  function getFilteredRegistrations() {
    const q = state.search.trim().toLowerCase();
    return state.registrations.filter(r => {
      if (state.statusFilter !== 'all' && r.registration_status !== state.statusFilter) return false;
      if (state.extraFilter === 'pending_verify') {
        if (r.verify_data === 'Valid' && r.verify_strava === 'Valid' && r.verify_payment === 'Valid') return false;
      } else if (state.extraFilter === 'no_media') {
        if (r.media_consent !== 'Tidak bersedia') return false;
      } else if (state.extraFilter === 'partner_yes') {
        if (r.partner_data_consent !== 'Saya bersedia') return false;
      } else if (state.extraFilter === 'partner_no') {
        if (r.partner_data_consent === 'Saya bersedia') return false;
      } else if (state.extraFilter === 'wa_pending') {
        if (r.registration_status !== 'Disetujui' || r.wa_group_status === 'Sudah Bergabung') return false;
      }
      if (!q) return true;
      return [
        r.reg_code,
        r.full_name,
        r.whatsapp,
        r.email,
        r.city,
        r.community,
        r.payer_account_name
      ].some(val => String(val || '').toLowerCase().includes(q));
    });
  }

  async function patchRegistration(id, payload, quiet = false) {
    try {
      const res = await fetch(`/api/admin/ala-ultra/registrations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal memperbarui status.');

      const idx = state.registrations.findIndex(r => r.id === id);
      if (idx >= 0) state.registrations[idx] = data.registration;
      recomputeSummary();
      renderBody();
      if (!quiet && typeof showToast === 'function') {
        showToast(`Status ${data.registration.reg_code} diperbarui.`, 'success');
      }
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message, 'error');
    }
  }

  function recomputeSummary() {
    const rows = state.registrations;
    state.summary = {
      total: rows.length,
      menunggu: rows.filter(r => r.registration_status === 'Menunggu').length,
      disetujui: rows.filter(r => r.registration_status === 'Disetujui').length,
      ditolak: rows.filter(r => r.registration_status === 'Ditolak').length,
      wa_terkirim: rows.filter(r => r.wa_invite_status === 'Terkirim').length,
      sudah_grup: rows.filter(r => r.wa_group_status === 'Sudah Bergabung').length
    };
  }

  function openModal(title, contentHtml, onMount) {
    const existing = document.getElementById('aauAdminModal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'aauAdminModal';
    overlay.className = 'aau-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="aau-modal-card">
        <div class="aau-modal-head">
          <h2 style="font-size:15px;font-weight:900;margin:0;color:#0D1117">${escapeHtml(title)}</h2>
          <button type="button" id="btnCloseAauModal" class="btn btn-outline" style="padding:5px 12px;font-size:12px" aria-label="Tutup dialog">Tutup</button>
        </div>
        <div class="aau-modal-body">${contentHtml}</div>
      </div>
    `;
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';

    let cleanupEsc = () => {};
    function close() {
      cleanupEsc();
      overlay.remove();
      document.body.style.overflow = '';
    }

    const escHandler = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', escHandler);
    cleanupEsc = () => document.removeEventListener('keydown', escHandler);

    document.getElementById('btnCloseAauModal')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    if (typeof onMount === 'function') onMount(overlay, close);
  }

  async function openProofModal(reg) {
    openModal(`Bukti Transfer: ${reg.reg_code} (${reg.full_name})`, `
      <p style="margin:0 0 12px">Memuat berkas bukti transfer...</p>
    `, async (overlay) => {
      const body = overlay.querySelector('.aau-modal-body');
      try {
        const res = await fetch(`/api/admin/ala-ultra/registrations/${reg.id}/proof`, {
          credentials: 'include'
        });
        if (!res.ok) throw new Error('Berkas bukti transfer tidak ditemukan.');
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const isPdf = (reg.payment_proof_mime || '').includes('pdf') || (reg.payment_proof_path || '').toLowerCase().endsWith('.pdf');

        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
            <div>
              <strong>Pengirim:</strong> ${escapeHtml(reg.payer_account_name)}<br>
              <strong>Nominal:</strong> ${escapeHtml(formatRupiah(reg.payment_amount))} · <strong>Tanggal:</strong> ${escapeHtml(reg.payment_date)}
            </div>
            <a href="${blobUrl}" download="${escapeHtml(reg.payment_proof_original_name || reg.reg_code)}" class="btn btn-outline">Unduh Berkas</a>
          </div>
          ${isPdf
            ? `<iframe src="${blobUrl}" title="Pratinjau PDF Bukti Transfer" style="width:100%;height:460px;border:1px solid #CBD5E1;border-radius:8px"></iframe>`
            : `<img src="${blobUrl}" alt="Bukti transfer ${escapeHtml(reg.reg_code)}" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #CBD5E1;display:block;margin:0 auto">`}
        `;
      } catch (err) {
        body.innerHTML = `<p style="color:#991B1B;font-weight:700">${escapeHtml(err.message)}</p>`;
      }
    });
  }

  function openDetailModal(reg) {
    const items = [
      ['Nomor Registrasi', reg.reg_code],
      ['Waktu Daftar', formatWibTimestamp(reg.created_at)],
      ['Nama Lengkap (KTP)', reg.full_name],
      ['Tanggal Lahir', reg.birth_date],
      ['Jenis Kelamin', reg.gender],
      ['Nomor WhatsApp', reg.whatsapp],
      ['Alamat Email', reg.email],
      ['Kota/Kabupaten Domisili', reg.city],
      ['Akun Instagram', reg.instagram || '-'],
      ['Komunitas Sepeda', reg.community || '-'],
      ['Pekerjaan / Profesi', reg.occupation || '-'],
      ['Ukuran Jersey', reg.jersey_size || '-'],
      ['Nama Kontak Darurat', reg.emergency_name],
      ['Hubungan Kontak Darurat', reg.emergency_relation],
      ['WA Kontak Darurat', reg.emergency_whatsapp],
      ['Jenis Sepeda', reg.bike_type],
      ['Jarak Terjauh Pernah Ditempuh', `${reg.longest_distance_km} KM`],
      ['Pernah Event Jarak Jauh', reg.has_ultra_experience],
      ['Nama Event Sebelumnya', reg.past_events || '-'],
      ['Sepeda Layak Jalan', reg.bike_roadworthy],
      ['Helm & Perlengkapan', reg.has_helmet_gear],
      ['Kondisi Kesehatan / Cedera', reg.medical_conditions || '-'],
      ['Persetujuan Ketentuan', reg.terms_agreed],
      ['Persetujuan Dokumentasi', reg.media_consent],
      ['Persetujuan Data Mandiri Taspen', reg.partner_data_consent || 'Saya tidak bersedia'],
      ['Pemilik Rekening Pengirim', reg.payer_account_name],
      ['Nominal Pembayaran', formatRupiah(reg.payment_amount)],
      ['Tanggal Pembayaran', reg.payment_date]
    ];

    openModal(`Detail Pendaftar: ${reg.reg_code}`, `
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        ${renderSafeStravaLink(reg.strava_profile_url, 'profile', 'Buka Profil Strava')}
        ${renderSafeStravaLink(reg.strava_activity_url, 'activity', 'Buka Aktivitas Strava')}
        <button type="button" class="btn btn-primary" id="btnDetailOpenProof">Lihat Bukti Transfer</button>
      </div>
      <div class="aau-detail-grid">
        ${items.map(([lbl, val]) => `
          <div class="aau-detail-item">
            <div class="aau-detail-lbl">${escapeHtml(lbl)}</div>
            <div class="aau-detail-val">${escapeHtml(val)}</div>
          </div>
        `).join('')}
      </div>
      <div style="border-top:1px dashed #CBD5E1;padding-top:12px">
        <label for="aauModalPaymentAmount" style="display:block;font-weight:800;margin-bottom:6px">Koreksi Nominal Pembayaran (Rp)</label>
        <input id="aauModalPaymentAmount" type="number" min="1000" step="1" class="input" value="${escapeHtml(reg.payment_amount)}" style="margin-bottom:10px" placeholder="Contoh: 250000">
        <label for="aauModalAdminNotes" style="display:block;font-weight:800;margin-bottom:6px">Catatan Admin</label>
        <textarea id="aauModalAdminNotes" class="input" rows="2" placeholder="Catatan verifikasi atau tindak lanjut panitia...">${escapeHtml(reg.admin_notes || '')}</textarea>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">
          <button type="button" class="btn btn-primary" id="btnSaveDetailNotes">Simpan</button>
        </div>
      </div>
    `, (_overlay, close) => {
      document.getElementById('btnDetailOpenProof')?.addEventListener('click', () => {
        close();
        openProofModal(reg);
      });
      document.getElementById('btnSaveDetailNotes')?.addEventListener('click', async () => {
        const notes = document.getElementById('aauModalAdminNotes')?.value || '';
        const amountRaw = document.getElementById('aauModalPaymentAmount')?.value;
        const payload = { admin_notes: notes };
        if (amountRaw !== undefined && String(amountRaw).trim() !== '') {
          payload.payment_amount = Number(amountRaw);
        }
        await patchRegistration(reg.id, payload);
        close();
      });
    });
  }

  async function handleSendWaInvite(reg) {
    if (reg.registration_status !== 'Disetujui') {
      if (typeof showToast === 'function') {
        showToast('Ubah Status Pendaftaran menjadi Disetujui sebelum mengirim undangan grup WhatsApp.', 'error');
      }
      return;
    }
    const groupLink = state.config?.wa_group_link;
    if (!groupLink) {
      if (typeof showToast === 'function') {
        showToast('Isi terlebih dahulu Link Undangan Grup WhatsApp di tab Pengaturan Form & Pembayaran.', 'error');
      }
      return;
    }
    const waNum = normalizeWaPhone(reg.whatsapp);
    if (!waNum) {
      if (typeof showToast === 'function') showToast('Nomor WhatsApp peserta tidak valid.', 'error');
      return;
    }

    const eventLocation = state.config?.event_location || 'Tasikmalaya';
    const eventDateLabel = state.config?.event_date_label || 'Minggu, 17 Januari 2027';
    const msg = [
      `Halo ${reg.full_name},`,
      `Selamat, pendaftaran Anda untuk ALA-ALA ULTRA 2027 (Nomor Registrasi: ${reg.reg_code}) telah DISETUJUI oleh panitia SUDDENLY.CC.`,
      '',
      `Silakan bergabung ke grup WhatsApp resmi peserta melalui tautan berikut:`,
      groupLink,
      '',
      `Sampai bertemu di ${eventLocation} pada ${eventDateLabel}.`
    ].join('\n');

    window.open(`https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    await patchRegistration(reg.id, { wa_invite_status: 'Terkirim' }, true);
    if (typeof showToast === 'function') {
      showToast(`Undangan WhatsApp dibuka & ditandai Terkirim untuk ${reg.reg_code}.`, 'success');
    }
  }

  async function handleSyncRider(reg) {
    try {
      const res = await fetch(`/api/admin/ala-ultra/registrations/${reg.id}/sync-rider`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal sinkronisasi ke roster event.');

      if (data.registration) {
        const idx = state.registrations.findIndex(r => r.id === reg.id);
        if (idx >= 0) state.registrations[idx] = data.registration;
      }
      renderBody();
      if (typeof showToast === 'function') {
        showToast(
          data.already_synced
            ? `Peserta sudah terdaftar di roster event dengan BIB #${data.rider.bib}.`
            : `Peserta berhasil masuk ke roster event dengan BIB #${data.rider.bib}.`,
          'success'
        );
      }
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message, 'error');
    }
  }

  async function handleDeleteRegistration(reg) {
    if (!confirm(`Hapus permanen data pendaftaran ${reg.reg_code} (${reg.full_name})?`)) return;
    try {
      const res = await fetch(`/api/admin/ala-ultra/registrations/${reg.id}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menghapus data.');
      state.registrations = state.registrations.filter(r => r.id !== reg.id);
      recomputeSummary();
      renderBody();
      if (typeof showToast === 'function') showToast(`Data ${reg.reg_code} dihapus.`, 'info');
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message, 'error');
    }
  }

  function buildRegistrationsRowsHtml(filtered) {
    if (!filtered.length) {
      return `<tr><td colspan="9" style="text-align:center;padding:28px;color:#475569">
        ${state.registrations.length === 0
          ? 'Belum ada peserta yang mendaftar melalui formulir ALA-ALA ULTRA 2027.'
          : 'Tidak ada data pendaftar yang cocok dengan filter pencarian.'}
      </td></tr>`;
    }

    return filtered.map(r => {
      const isApproved = r.registration_status === 'Disetujui';
      const noMediaBadge = r.media_consent === 'Tidak bersedia'
        ? `<div style="margin-top:4px"><span class="aau-admin-pill is-bad">Dokumentasi: Tidak Bersedia</span></div>`
        : '';
      const partnerBadge = r.partner_data_consent === 'Saya bersedia'
        ? `<div style="margin-top:4px"><span class="aau-admin-pill is-valid">Mandiri Taspen: Bersedia</span></div>`
        : `<div style="margin-top:4px"><span class="aau-admin-pill is-warn">Mandiri Taspen: Tidak Bersedia</span></div>`;
      const syncedBadge = r.rider_id
        ? `<div style="margin-top:4px"><span class="aau-admin-pill is-valid">Sudah di Roster</span></div>`
        : '';

      return `
        <tr data-reg-id="${r.id}">
          <td class="aau-cell-reg">
            <strong style="font-family:var(--font-mono);font-size:12.5px;color:#0D1117">${escapeHtml(r.reg_code)}</strong>
            <div style="font-size:11px;color:#475569">${escapeHtml(formatWibTimestamp(r.created_at))}</div>
            ${syncedBadge}
          </td>
          <td class="aau-cell-participant">
            <div style="font-weight:800;color:#0D1117">${escapeHtml(r.full_name)}</div>
            <div style="font-size:12px;color:#334155;font-family:var(--font-mono)">${escapeHtml(r.whatsapp)}</div>
            <div style="font-size:11.5px;color:#475569">${escapeHtml(r.city)}${r.community ? ' · ' + escapeHtml(r.community) : ''}${r.occupation ? ' · ' + escapeHtml(r.occupation) : ''}${r.jersey_size ? ' · Jersey ' + escapeHtml(r.jersey_size) : ''}</div>
            ${noMediaBadge}
            ${partnerBadge}
          </td>
          <td class="aau-cell-bike">
            <div style="font-weight:700;color:#0D1117">${escapeHtml(r.bike_type)} · <span style="font-family:var(--font-mono)">${escapeHtml(r.longest_distance_km)} KM</span></div>
            <div class="aau-strava-links">
              ${renderSafeStravaLink(r.strava_profile_url, 'profile', 'Profil Strava', '', 'aau-strava-chip')}
              ${renderSafeStravaLink(r.strava_activity_url, 'activity', 'Aktivitas', '', 'aau-strava-chip')}
            </div>
          </td>
          <td class="aau-cell-payment">
            <div style="font-weight:800;font-family:var(--font-mono);color:#0D1117">${escapeHtml(formatRupiah(r.payment_amount))}</div>
            <div style="font-size:11.5px;color:#475569">${escapeHtml(r.payer_account_name)} (${escapeHtml(r.payment_date)})</div>
            <button type="button" class="btn btn-outline btn-aau-proof aau-btn-compact is-inline" data-id="${r.id}">Lihat Bukti</button>
          </td>
          <td>
            <div class="aau-verify-list">
              <label class="aau-verify-row">
                <span>Data</span>
                <select class="aau-admin-select-inline sel-verify-field" data-id="${r.id}" data-field="verify_data" aria-label="Verifikasi Data ${escapeHtml(r.reg_code)}">
                  ${['Pending', 'Valid'].map(v => `<option value="${v}" ${r.verify_data === v ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <label class="aau-verify-row">
                <span>Strava</span>
                <select class="aau-admin-select-inline sel-verify-field" data-id="${r.id}" data-field="verify_strava" aria-label="Verifikasi Strava ${escapeHtml(r.reg_code)}">
                  ${['Pending', 'Valid', 'Tidak Valid'].map(v => `<option value="${v}" ${r.verify_strava === v ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <label class="aau-verify-row">
                <span>Bayar</span>
                <select class="aau-admin-select-inline sel-verify-field" data-id="${r.id}" data-field="verify_payment" aria-label="Verifikasi Pembayaran ${escapeHtml(r.reg_code)}">
                  ${['Pending', 'Valid', 'Tidak Valid'].map(v => `<option value="${v}" ${r.verify_payment === v ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
            </div>
          </td>
          <td>
            <div class="aau-status-cell">
              <select class="aau-admin-select-inline sel-verify-field" data-id="${r.id}" data-field="registration_status" aria-label="Status Pendaftaran ${escapeHtml(r.reg_code)}">
                ${['Menunggu', 'Disetujui', 'Ditolak'].map(v => `<option value="${v}" ${r.registration_status === v ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
              <span class="aau-admin-pill ${statusPillClass(r.registration_status)}">${escapeHtml(r.registration_status)}</span>
            </div>
          </td>
          <td>
            <div class="aau-wa-cell">
              <label class="aau-verify-row is-wa">
                <span>Undangan</span>
                <select class="aau-admin-select-inline sel-verify-field" data-id="${r.id}" data-field="wa_invite_status" aria-label="Status Undangan WA ${escapeHtml(r.reg_code)}">
                  ${['Belum Dikirim', 'Terkirim'].map(v => `<option value="${v}" ${r.wa_invite_status === v ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <label class="aau-verify-row is-wa">
                <span>Grup</span>
                <select class="aau-admin-select-inline sel-verify-field" data-id="${r.id}" data-field="wa_group_status" aria-label="Status Grup WA ${escapeHtml(r.reg_code)}">
                  ${['Belum Bergabung', 'Sudah Bergabung'].map(v => `<option value="${v}" ${r.wa_group_status === v ? 'selected' : ''}>${v}</option>`).join('')}
                </select>
              </label>
              <button type="button" class="btn btn-outline btn-aau-wa aau-btn-compact aau-btn-wa-invite" data-id="${r.id}" ${isApproved ? '' : 'disabled title="Setujui status pendaftaran terlebih dahulu untuk mengirim undangan WA"'}>Kirim Undangan WA</button>
            </div>
          </td>
          <td class="aau-cell-notes">
            <div style="font-size:12px;color:${r.admin_notes ? '#0D1117' : '#64748B'}">${escapeHtml(r.admin_notes || '-')}</div>
          </td>
          <td>
            <div class="aau-actions-cell">
              <button type="button" class="btn btn-outline btn-aau-detail aau-btn-compact" data-id="${r.id}">Detail</button>
              ${(isApproved && state.config?.linked_event_id && !r.rider_id)
                ? `<button type="button" class="btn btn-primary btn-aau-sync aau-btn-compact" data-id="${r.id}">Sync Roster</button>`
                : ''}
              <button type="button" class="btn btn-outline btn-aau-delete aau-btn-compact is-danger" data-id="${r.id}">Hapus</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function wireRegistrationTableEvents(tbodyEl) {
    if (!tbodyEl) return;

    tbodyEl.querySelectorAll('.sel-verify-field').forEach(sel => {
      sel.addEventListener('change', () => {
        const id = Number(sel.dataset.id);
        const field = sel.dataset.field;
        patchRegistration(id, { [field]: sel.value });
      });
    });

    tbodyEl.querySelectorAll('.btn-aau-proof').forEach(btn => {
      btn.addEventListener('click', () => {
        const reg = state.registrations.find(r => r.id === Number(btn.dataset.id));
        if (reg) openProofModal(reg);
      });
    });

    tbodyEl.querySelectorAll('.btn-aau-detail').forEach(btn => {
      btn.addEventListener('click', () => {
        const reg = state.registrations.find(r => r.id === Number(btn.dataset.id));
        if (reg) openDetailModal(reg);
      });
    });

    tbodyEl.querySelectorAll('.btn-aau-wa').forEach(btn => {
      btn.addEventListener('click', () => {
        const reg = state.registrations.find(r => r.id === Number(btn.dataset.id));
        if (reg) handleSendWaInvite(reg);
      });
    });

    tbodyEl.querySelectorAll('.btn-aau-sync').forEach(btn => {
      btn.addEventListener('click', () => {
        const reg = state.registrations.find(r => r.id === Number(btn.dataset.id));
        if (reg) handleSyncRider(reg);
      });
    });

    tbodyEl.querySelectorAll('.btn-aau-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        const reg = state.registrations.find(r => r.id === Number(btn.dataset.id));
        if (reg) handleDeleteRegistration(reg);
      });
    });
  }

  function refreshRegistrationsTableOnly() {
    const filtered = getFilteredRegistrations();
    const tbodyEl = document.getElementById('aauRegistrationsTbody');
    const countEl = document.getElementById('aauFilterCount');
    if (countEl) {
      countEl.textContent = `Menampilkan ${filtered.length} dari ${state.registrations.length} pendaftar`;
    }
    if (tbodyEl) {
      tbodyEl.innerHTML = buildRegistrationsRowsHtml(filtered);
      wireRegistrationTableEvents(tbodyEl);
    }
  }

  function renderRegistrationsTab() {
    const filtered = getFilteredRegistrations();
    const s = state.summary;

    bodyEl.innerHTML = `
      <div class="aau-admin-stats">
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Total Pendaftar</div>
          <div class="aau-admin-stat-val">${s.total}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Menunggu</div>
          <div class="aau-admin-stat-val">${s.menunggu}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Disetujui</div>
          <div class="aau-admin-stat-val" style="color:#065F46">${s.disetujui}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Ditolak</div>
          <div class="aau-admin-stat-val" style="color:#991B1B">${s.ditolak}</div>
        </div>
        <div class="aau-admin-stat">
          <div class="aau-admin-stat-lbl">Sudah Grup WA</div>
          <div class="aau-admin-stat-val">${s.sudah_grup}</div>
        </div>
      </div>

      <div class="card">
        <div class="aau-admin-toolbar">
          <input type="text" id="aauAdminSearch" class="aau-admin-search" value="${escapeHtml(state.search)}" placeholder="Cari no. reg, nama, WA, email, komunitas..." aria-label="Cari peserta">
          <div class="aau-admin-filter-group">
            <select id="aauAdminStatusFilter" class="aau-admin-select-inline" aria-label="Filter status pendaftaran">
              <option value="all" ${state.statusFilter === 'all' ? 'selected' : ''}>Semua Status</option>
              <option value="Menunggu" ${state.statusFilter === 'Menunggu' ? 'selected' : ''}>Menunggu</option>
              <option value="Disetujui" ${state.statusFilter === 'Disetujui' ? 'selected' : ''}>Disetujui</option>
              <option value="Ditolak" ${state.statusFilter === 'Ditolak' ? 'selected' : ''}>Ditolak</option>
            </select>
            <select id="aauAdminExtraFilter" class="aau-admin-select-inline" aria-label="Filter verifikasi">
              <option value="all" ${state.extraFilter === 'all' ? 'selected' : ''}>Semua Kondisi</option>
              <option value="pending_verify" ${state.extraFilter === 'pending_verify' ? 'selected' : ''}>Belum Terverifikasi Penuh</option>
              <option value="wa_pending" ${state.extraFilter === 'wa_pending' ? 'selected' : ''}>Disetujui, Belum Masuk Grup WA</option>
              <option value="no_media" ${state.extraFilter === 'no_media' ? 'selected' : ''}>Dokumentasi: Tidak Bersedia</option>
              <option value="partner_yes" ${state.extraFilter === 'partner_yes' ? 'selected' : ''}>Data Mandiri Taspen: Bersedia</option>
              <option value="partner_no" ${state.extraFilter === 'partner_no' ? 'selected' : ''}>Data Mandiri Taspen: Tidak Bersedia</option>
            </select>
          </div>
          <span class="aau-admin-count" id="aauFilterCount">Menampilkan ${filtered.length} dari ${state.registrations.length} pendaftar</span>
        </div>

        <div class="table-responsive-wrapper">
          <table class="rider-table aau-admin-table">
            <thead>
              <tr>
                <th>No. Reg</th>
                <th>Peserta &amp; Kontak</th>
                <th>Sepeda &amp; Strava</th>
                <th>Pembayaran</th>
                <th>Verifikasi</th>
                <th>Status</th>
                <th>Grup WA</th>
                <th>Catatan</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody id="aauRegistrationsTbody">${buildRegistrationsRowsHtml(filtered)}</tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('aauAdminSearch')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      refreshRegistrationsTableOnly();
    });
    document.getElementById('aauAdminStatusFilter')?.addEventListener('change', (e) => {
      state.statusFilter = e.target.value;
      refreshRegistrationsTableOnly();
    });
    document.getElementById('aauAdminExtraFilter')?.addEventListener('change', (e) => {
      state.extraFilter = e.target.value;
      refreshRegistrationsTableOnly();
    });

    wireRegistrationTableEvents(document.getElementById('aauRegistrationsTbody'));
  }

  function readSettingsFormValues() {
    if (!document.getElementById('aauConfigForm')) return null;
    const gateMode = document.getElementById('cfgIsOpen').value;
    return {
      gate_mode: gateMode,
      is_open: gateMode !== 'closed',
      manual_open_override: gateMode === 'manual_open',
      linked_event_id: document.getElementById('cfgLinkedEvent').value || null,
      open_date: document.getElementById('cfgOpenDate').value,
      open_time: document.getElementById('cfgOpenTime').value || null,
      close_date: document.getElementById('cfgCloseDate').value || null,
      max_quota: document.getElementById('cfgMaxQuota').value || null,
      min_strava_km: document.getElementById('cfgMinStrava').value || null,
      event_date_label: document.getElementById('cfgEventDateLabel').value,
      event_distance: document.getElementById('cfgEventDistance').value,
      event_elevation: document.getElementById('cfgEventElevation').value,
      event_location: document.getElementById('cfgEventLocation').value,
      early_bid_price: document.getElementById('cfgEarlyBidPrice').value,
      early_bid_end_date: document.getElementById('cfgEarlyBidEndDate').value,
      early_bid_quota: document.getElementById('cfgEarlyBidQuota').value || null,
      early_bid_period_label: document.getElementById('cfgEarlyBidPeriodLabel').value,
      early_bid_benefit: document.getElementById('cfgEarlyBidBenefit').value,
      early_bid_jersey_enabled: document.getElementById('cfgEarlyBidJerseyEnabled').value === '1',
      early_bid_jersey_sizes: document.getElementById('cfgEarlyBidJerseySizes').value,
      regular_bid_price: document.getElementById('cfgRegularBidPrice').value,
      regular_bid_period_label: document.getElementById('cfgRegularBidPeriodLabel').value,
      regular_bid_benefit: document.getElementById('cfgRegularBidBenefit').value,
      fee_amount: document.getElementById('cfgFeeAmount').value,
      bank_name: document.getElementById('cfgBankName').value,
      account_holder: document.getElementById('cfgAccountHolder').value,
      account_number: document.getElementById('cfgAccountNumber').value,
      admin_whatsapp: document.getElementById('cfgAdminWa').value,
      wa_group_link: document.getElementById('cfgWaGroupLink').value,
      refund_policy: document.getElementById('cfgRefundPolicy').value,
      insurance_note: document.getElementById('cfgInsuranceNote').value
    };
  }

  function renderSettingsTab() {
    const saved = state.config || {};
    const cfg = state.settingsDraft ? { ...saved, ...state.settingsDraft } : saved;
    const isPaymentReady = Boolean(saved.fee_amount && saved.bank_name && saved.account_holder && saved.account_number);
    const updatedDisplay = saved.updated_at && typeof formatSosTime === 'function'
      ? formatSosTime(saved.updated_at, true)
      : (saved.updated_at || '-');

    const gateModeVal = cfg.gate_mode || (!cfg.is_open ? 'closed' : (cfg.manual_open_override ? 'manual_open' : 'auto'));

    bodyEl.innerHTML = `
      <form class="card" id="aauConfigForm">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid #E5E7EB;padding-bottom:12px;margin-bottom:18px">
          <div>
            <span style="font-family:var(--font-mono);font-size:10px;font-weight:800;color:#4B5563;letter-spacing:0.08em">// CHECKLIST &amp; KONFIGURASI PANITIA</span>
            <h2 style="font-size:16px;font-weight:900;color:#0D1117;margin:2px 0 0">Pengaturan Form &amp; Pembayaran ALA-ALA ULTRA 2027</h2>
            <p style="font-size:12px;color:#4B5563;margin:4px 0 0">Data yang sudah disimpan tetap terisi di kolom di bawah agar Anda dapat mengecek dan memperbarui perubahan kapan saja.</p>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
            <span class="aau-admin-pill ${isPaymentReady ? 'is-valid' : 'is-warn'}">
              ${isPaymentReady ? 'Info Pembayaran: Sudah Diisi' : 'Info Pembayaran: Belum Lengkap'}
            </span>
            <span style="font-family:var(--font-mono);font-size:10.5px;color:#4B5563">Terakhir disimpan: ${escapeHtml(updatedDisplay)}</span>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgIsOpen">Status Formulir Pendaftaran</label>
            <select class="input" id="cfgIsOpen">
              <option value="auto" ${gateModeVal === 'auto' ? 'selected' : ''}>Dibuka Sesuai Jadwal Otomatis (WIB)</option>
              <option value="manual_open" ${gateModeVal === 'manual_open' ? 'selected' : ''}>Buka Gate Manual Sekarang (Abaikan Jam Gate)</option>
              <option value="closed" ${gateModeVal === 'closed' ? 'selected' : ''}>Ditutup Sementara</option>
            </select>
            <div style="font-size:11px;color:#4B5563;margin-top:4px">Pilih <strong>Buka Gate Manual Sekarang</strong> sebagai antisipasi jika ingin membuka formulir sebelum jam jadwal otomatis WIB.</div>
          </div>

          <div class="form-group">
            <label for="cfgLinkedEvent">Hubungkan ke Event Live Tracking CycloPon</label>
            <select class="input" id="cfgLinkedEvent">
              <option value="">-- Tidak Dihubungkan --</option>
              ${state.events.map(ev => `
                <option value="${ev.id}" ${Number(cfg.linked_event_id) === Number(ev.id) ? 'selected' : ''}>
                  #${ev.id} · ${escapeHtml(ev.name)} (${escapeHtml(ev.date)})
                </option>
              `).join('')}
            </select>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgOpenDate">Tanggal Pendaftaran Dibuka</label>
            <input class="input" type="date" id="cfgOpenDate" value="${escapeHtml(cfg.open_date || '2026-12-03')}">
          </div>
          <div class="form-group">
            <label for="cfgOpenTime">Jam Buka Otomatis (WIB, Opsional)</label>
            <input class="input" type="time" id="cfgOpenTime" value="${escapeHtml(cfg.open_time || '')}">
            <div style="font-size:11px;color:#4B5563;margin-top:4px">Contoh: 17:00. Formulir otomatis terbuka tepat pada jam tersebut.</div>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgCloseDate">Tanggal Penutupan Pendaftaran (Opsional)</label>
            <input class="input" type="date" id="cfgCloseDate" value="${escapeHtml(cfg.close_date || '')}">
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label for="cfgMaxQuota">Kuota Maksimal Peserta (Opsional)</label>
            <input class="input" type="number" min="1" step="1" id="cfgMaxQuota" value="${cfg.max_quota ?? ''}" placeholder="Kosongkan jika tanpa batas">
          </div>
          <div class="form-group">
            <label for="cfgMinStrava">Syarat Minimal Jarak Strava (KM, Opsional)</label>
            <input class="input" type="number" min="0" step="0.5" id="cfgMinStrava" value="${cfg.min_strava_km ?? ''}" placeholder="Contoh: 100">
          </div>
        </div>

        <div style="border-top:1px dashed #CBD5E1;margin:18px 0;padding-top:16px">
          <h3 style="font-size:14px;font-weight:900;color:#0D1117;margin:0 0 12px">Informasi Event (Ditampilkan di Kartu Informasi Form Publik)</h3>
          <div class="form-row">
            <div class="form-group">
              <label for="cfgEventDateLabel">Hari / Tanggal Event</label>
              <input class="input" type="text" id="cfgEventDateLabel" maxlength="120" value="${escapeHtml(cfg.event_date_label || 'Minggu, 17 Januari 2027')}" placeholder="Contoh: Minggu, 17 Januari 2027">
            </div>
            <div class="form-group">
              <label for="cfgEventLocation">Lokasi Event</label>
              <input class="input" type="text" id="cfgEventLocation" maxlength="120" value="${escapeHtml(cfg.event_location || 'Tasikmalaya')}" placeholder="Contoh: Tasikmalaya">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="cfgEventDistance">Jarak</label>
              <input class="input" type="text" id="cfgEventDistance" maxlength="60" value="${escapeHtml(cfg.event_distance || '130 KM')}" placeholder="Contoh: 130 KM">
            </div>
            <div class="form-group">
              <label for="cfgEventElevation">Total Elevasi</label>
              <input class="input" type="text" id="cfgEventElevation" maxlength="60" value="${escapeHtml(cfg.event_elevation || '2.200 Meter')}" placeholder="Contoh: 2.200 Meter">
            </div>
          </div>
        </div>

        <div style="border-top:1px dashed #CBD5E1;margin:18px 0;padding-top:16px">
          <h3 style="font-size:14px;font-weight:900;color:#0D1117;margin:0 0 12px">Paket Harga, Periode &amp; Benefit (Early Bid / Regular Bid)</h3>
          <div class="form-row">
            <div class="form-group">
              <label for="cfgEarlyBidPrice">Harga Early Bid</label>
              <input class="input" type="text" id="cfgEarlyBidPrice" maxlength="60" value="${escapeHtml(cfg.early_bid_price || '250000')}" placeholder="Contoh: 250000">
            </div>
            <div class="form-group">
              <label for="cfgEarlyBidQuota">Kuota Bonus Jersey Early Bid (Pendaftar Pertama)</label>
              <input class="input" type="number" min="1" step="1" id="cfgEarlyBidQuota" value="${cfg.early_bid_quota ?? ''}" placeholder="Contoh: 20 (kosong = tanpa batas)">
              <div style="font-size:11px;color:#4B5563;margin-top:4px">Setelah kuota tercapai, keterangan FREE EVENT JERSEY &amp; pilihan ukuran hilang; harga Early Bid tetap berlaku sampai batas tanggal.</div>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="cfgEarlyBidEndDate">Batas Akhir Early Bid (Tanggal)</label>
              <input class="input" type="date" id="cfgEarlyBidEndDate" value="${escapeHtml(cfg.early_bid_end_date || '2026-12-19')}">
              <div style="font-size:11px;color:#4B5563;margin-top:4px">Menentukan batas tanggal Early Bid dan pilihan ukuran jersey di formulir publik.</div>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="cfgEarlyBidPeriodLabel">Teks Periode Early Bid</label>
              <input class="input" type="text" id="cfgEarlyBidPeriodLabel" maxlength="160" value="${escapeHtml(cfg.early_bid_period_label || 'Periode: Sampai 19 Desember 2026')}" placeholder="Periode: Sampai 19 Desember 2026">
            </div>
            <div class="form-group">
              <label for="cfgEarlyBidJerseyEnabled">Pilihan Ukuran Jersey Early Bid</label>
              <select class="input" id="cfgEarlyBidJerseyEnabled">
                <option value="1" ${cfg.early_bid_jersey_enabled !== false && Number(cfg.early_bid_jersey_enabled ?? 1) === 1 ? 'selected' : ''}>Aktif (Tampilkan Pilihan Jersey saat Early Bid)</option>
                <option value="0" ${cfg.early_bid_jersey_enabled === false || Number(cfg.early_bid_jersey_enabled ?? 1) === 0 ? 'selected' : ''}>Nonaktif (Sembunyikan Pilihan Jersey)</option>
              </select>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="cfgEarlyBidJerseySizes">Daftar Ukuran Jersey Tersedia (Pisahkan Koma)</label>
              <input class="input" type="text" id="cfgEarlyBidJerseySizes" maxlength="100" value="${escapeHtml(cfg.early_bid_jersey_sizes || 'L, XL')}" placeholder="Contoh: L, XL atau S, M, L, XL">
            </div>
            <div class="form-group">
              <label for="cfgEarlyBidBenefit">Keterangan Benefit Card Early Bid</label>
              <textarea class="input" id="cfgEarlyBidBenefit" rows="2" maxlength="500" placeholder="Contoh: FREE EVENT JERSEY - Untuk 20 pendaftar pertama yang menyelesaikan pembayaran.">${escapeHtml(cfg.early_bid_benefit || 'FREE EVENT JERSEY - Untuk 20 pendaftar pertama yang menyelesaikan pembayaran.')}</textarea>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="cfgRegularBidPrice">Harga Regular Bid</label>
              <input class="input" type="text" id="cfgRegularBidPrice" maxlength="60" value="${escapeHtml(cfg.regular_bid_price || '350000')}" placeholder="Contoh: 350000">
            </div>
            <div class="form-group">
              <label for="cfgRegularBidPeriodLabel">Teks Periode Regular Bid</label>
              <input class="input" type="text" id="cfgRegularBidPeriodLabel" maxlength="160" value="${escapeHtml(cfg.regular_bid_period_label || 'Periode: 20 Desember 2026 - 7 Januari 2027')}" placeholder="Periode: 20 Desember 2026 - 7 Januari 2027">
            </div>
          </div>

          <div class="form-group">
            <label for="cfgRegularBidBenefit">Keterangan Benefit Card Regular Bid (Opsional)</label>
            <textarea class="input" id="cfgRegularBidBenefit" rows="2" maxlength="500" placeholder="Contoh: FREE KAOS KAKI MILDNESS - Untuk 12 pendaftar Regular Bid pertama yang menyelesaikan pembayaran.">${escapeHtml(cfg.regular_bid_benefit ?? 'FREE KAOS KAKI MILDNESS - Untuk 12 pendaftar Regular Bid pertama yang menyelesaikan pembayaran.')}</textarea>
          </div>
        </div>

        <div style="border-top:1px dashed #CBD5E1;margin:18px 0;padding-top:16px">
          <h3 style="font-size:14px;font-weight:900;color:#0D1117;margin:0 0 12px">Informasi Pembayaran (Ditampilkan di Section 6)</h3>
          <div class="form-row">
            <div class="form-group">
              <label for="cfgFeeAmount">Biaya Pendaftaran</label>
              <input class="input" type="text" id="cfgFeeAmount" value="${escapeHtml(cfg.fee_amount || '')}" placeholder="Contoh: 250000 (kosong = [DIISI PANITIA])">
            </div>
            <div class="form-group">
              <label for="cfgBankName">Bank / Metode Pembayaran</label>
              <input class="input" type="text" id="cfgBankName" value="${escapeHtml(cfg.bank_name || '')}" placeholder="Contoh: BCA / Mandiri / QRIS">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="cfgAccountHolder">Atas Nama Rekening</label>
              <input class="input" type="text" id="cfgAccountHolder" value="${escapeHtml(cfg.account_holder || '')}" placeholder="Nama pemilik rekening panitia">
            </div>
            <div class="form-group">
              <label for="cfgAccountNumber">Nomor Rekening</label>
              <input class="input" type="text" id="cfgAccountNumber" value="${escapeHtml(cfg.account_number || '')}" placeholder="Nomor rekening panitia">
            </div>
          </div>
        </div>

        <div style="border-top:1px dashed #CBD5E1;margin:18px 0;padding-top:16px">
          <h3 style="font-size:14px;font-weight:900;color:#0D1117;margin:0 0 12px">WhatsApp &amp; Kebijakan Tambahan</h3>
          <div class="form-row">
            <div class="form-group">
              <label for="cfgAdminWa">Nomor WhatsApp Resmi Panitia</label>
              <input class="input" type="tel" id="cfgAdminWa" value="${escapeHtml(cfg.admin_whatsapp || '')}" placeholder="08xxxxxxxxxx">
            </div>
            <div class="form-group">
              <label for="cfgWaGroupLink">Tautan Grup WhatsApp Resmi Peserta</label>
              <input class="input" type="url" id="cfgWaGroupLink" value="${escapeHtml(cfg.wa_group_link || '')}" placeholder="https://chat.whatsapp.com/...">
              <div style="font-size:11px;color:#4B5563;margin-top:4px">Dipakai untuk tombol Kirim Undangan WA kepada peserta yang sudah lolos verifikasi (tidak ditampilkan di halaman publik setelah mendaftar).</div>
            </div>
          </div>

          <div class="form-group">
            <label for="cfgRefundPolicy">Kebijakan Pembatalan &amp; Verifikasi Strava (Opsional)</label>
            <textarea class="input" id="cfgRefundPolicy" rows="2" placeholder="Contoh: Jika tautan Strava belum memenuhi syarat, panitia memberi waktu 2x24 jam untuk mengirim aktivitas pengganti.">${escapeHtml(cfg.refund_policy || '')}</textarea>
          </div>

          <div class="form-group">
            <label for="cfgInsuranceNote">Catatan Asuransi Pribadi di Section 4 (Opsional)</label>
            <textarea class="input" id="cfgInsuranceNote" rows="2" placeholder="Isi hanya jika kebijakan asuransi sudah final ditetapkan panitia.">${escapeHtml(cfg.insurance_note || '')}</textarea>
          </div>
        </div>

        <div id="aauConfigFeedback" style="margin-top:12px">
          ${state.settingsDraft ? `<div class="aau-admin-pill is-warn" style="display:block;padding:9px 12px;font-size:12px">Ada perubahan yang belum disimpan. Klik <strong>Update Perubahan</strong> untuk menerapkan ke formulir publik.</div>` : ''}
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px">
          <button type="submit" class="btn btn-primary" id="btnSaveAauConfig">
            Update Perubahan
          </button>
        </div>
      </form>
    `;

    document.getElementById('aauConfigForm')?.addEventListener('input', () => {
      state.settingsDraft = readSettingsFormValues();
    });
    document.getElementById('aauConfigForm')?.addEventListener('change', () => {
      state.settingsDraft = readSettingsFormValues();
    });

    document.getElementById('aauConfigForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.savingConfig) return;

      // Capture all typed values BEFORE disabling UI or re-rendering
      const payload = readSettingsFormValues();
      if (!payload) return;

      const saveBtn = document.getElementById('btnSaveAauConfig');
      const feedbackEl = document.getElementById('aauConfigFeedback');
      state.savingConfig = true;
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Menyimpan perubahan...';
      }
      if (feedbackEl) feedbackEl.innerHTML = '';

      try {
        const res = await fetch('/api/admin/ala-ultra/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menyimpan perubahan.');
        state.config = data.config;
        state.settingsDraft = null;
        state.savingConfig = false;
        renderSettingsTab();
        const savedFeedback = document.getElementById('aauConfigFeedback');
        if (savedFeedback) {
          savedFeedback.innerHTML = `<div class="aau-admin-pill is-valid" style="display:block;padding:10px 12px;font-size:12.5px">Perubahan tersimpan. Data di atas tetap dipertahankan dan sudah aktif di halaman formulir publik (/ala-ala-ultra).</div>`;
        }
        if (typeof showToast === 'function') showToast('Perubahan pengaturan ALA-ALA ULTRA 2027 disimpan.', 'success');
      } catch (err) {
        state.savingConfig = false;
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Update Perubahan';
        }
        if (feedbackEl) {
          feedbackEl.innerHTML = `<div class="aau-admin-pill is-bad" role="alert" style="display:block;padding:10px 12px;font-size:12.5px">${escapeHtml(err.message)}</div>`;
        }
        if (typeof showToast === 'function') showToast(err.message, 'error');
      }
    });
  }

  function renderBody() {
    if (!bodyEl) return;

    if (state.loading) {
      bodyEl.innerHTML = `
        <div class="card" role="status" style="text-align:center;padding:36px">
          <strong>Memuat data pendaftaran ALA-ALA ULTRA 2027...</strong>
        </div>
      `;
      return;
    }

    if (state.error) {
      bodyEl.innerHTML = `
        <div class="card" role="alert" style="border-color:#FCA5A5;background:#FEF2F2">
          <p style="color:#991B1B;font-weight:800;margin:0 0 10px">${escapeHtml(state.error)}</p>
          <button type="button" class="btn btn-primary" id="btnRetryAauAdmin">Coba Lagi</button>
        </div>
      `;
      document.getElementById('btnRetryAauAdmin')?.addEventListener('click', loadAllData);
      return;
    }

    if (state.activeTab === 'settings') {
      renderSettingsTab();
    } else {
      renderRegistrationsTab();
    }
  }

  async function loadAllData() {
    state.loading = true;
    state.error = null;
    renderBody();
    try {
      const [cfgRes, regRes] = await Promise.all([
        fetch('/api/admin/ala-ultra/config', { credentials: 'include' }),
        fetch('/api/admin/ala-ultra/registrations', { credentials: 'include' })
      ]);
      if (!cfgRes.ok || !regRes.ok) {
        throw new Error('Gagal mengambil data ALA-ALA ULTRA dari server.');
      }
      const cfgData = await cfgRes.json();
      const regData = await regRes.json();
      state.config = cfgData.config;
      state.events = cfgData.events || [];
      state.registrations = regData.registrations || [];
      state.summary = regData.summary || state.summary;
    } catch (err) {
      state.error = err.message || 'Koneksi ke server bermasalah.';
    } finally {
      state.loading = false;
      renderBody();
    }
  }

  document.querySelectorAll('[data-aau-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (state.activeTab === 'settings') {
        const currentDraft = readSettingsFormValues();
        if (currentDraft) state.settingsDraft = currentDraft;
      }
      state.activeTab = btn.dataset.aauTab;
      document.querySelectorAll('[data-aau-tab]').forEach(b => {
        const active = b.dataset.aauTab === state.activeTab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderBody();
    });
  });

  function createAauQrCanvas(targetUrl, cellSize = 24, margin = 64) {
    if (typeof qrcode !== 'function') {
      throw new Error('Library generator QR belum siap. Muat ulang halaman lalu coba lagi.');
    }
    const qr = qrcode(0, 'M');
    qr.addData(targetUrl);
    qr.make();
    const canvas = document.createElement('canvas');
    qr.renderToCanvas(canvas, cellSize, margin);
    return canvas;
  }

  function triggerPngDownload(canvas, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function buildAauPosterCanvas(qrSourceCanvas, shareUrl, cfg) {
    const poster = document.createElement('canvas');
    poster.width = 760;
    poster.height = 960;
    const ctx = poster.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, poster.width, poster.height);

    ctx.strokeStyle = '#111815';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, poster.width - 48, poster.height - 48);

    ctx.fillStyle = '#111815';
    ctx.fillRect(24, 24, poster.width - 48, 108);

    ctx.fillStyle = '#E5E0D8';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('CYCLOPON · PENDAFTARAN PESERTA', 52, 62);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('ALA-ALA ULTRA 2027', 52, 104);

    const dateLabel = String(cfg?.event_date_label || 'Minggu, 17 Januari 2027').trim();
    const distLabel = String(cfg?.event_distance || '130 KM').trim();
    const locLabel = String(cfg?.event_location || 'Tasikmalaya').trim();
    const metaLine = `${dateLabel}  |  ${distLabel}  |  ${locLabel}`.slice(0, 56);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#2B4E30';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(metaLine, poster.width / 2, 182);

    const qrBoxSize = 460;
    const qrX = (poster.width - qrBoxSize) / 2;
    const qrY = 222;
    ctx.strokeStyle = '#111815';
    ctx.lineWidth = 3;
    ctx.strokeRect(qrX - 16, qrY - 16, qrBoxSize + 32, qrBoxSize + 32);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrSourceCanvas, qrX, qrY, qrBoxSize, qrBoxSize);
    ctx.imageSmoothingEnabled = true;

    ctx.fillStyle = '#111815';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('SCAN QR UNTUK DAFTAR', poster.width / 2, 756);

    ctx.fillStyle = '#334338';
    ctx.font = '600 17px sans-serif';
    ctx.fillText('Arahkan kamera HP untuk membuka formulir resmi peserta', poster.width / 2, 794);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(64, 830, poster.width - 128, 62);
    ctx.strokeStyle = '#D1D5DB';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(64, 830, poster.width - 128, 62);

    ctx.fillStyle = '#0D1117';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(shareUrl, poster.width / 2, 868);

    return poster;
  }

  function openAauShareQrModal() {
    const existingModal = document.getElementById('aauQrModal');
    if (existingModal) existingModal.remove();

    const triggerBtn = document.getElementById('btnAauQrShare');
    const shareUrl = `${window.location.origin}/ala-ala-ultra`;
    const cfg = state.config || {};
    const dateLabel = String(cfg.event_date_label || 'Minggu, 17 Januari 2027').trim();
    const distLabel = String(cfg.event_distance || '130 KM').trim();
    const locLabel = String(cfg.event_location || 'Tasikmalaya').trim();

    const modal = document.createElement('div');
    modal.id = 'aauQrModal';
    modal.className = 'qr-modal-overlay';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'aauQrModalTitle');
    modal.innerHTML = `
      <div class="qr-modal-card" style="max-height:calc(100vh - 32px);overflow-y:auto">
        <div class="qr-modal-header">
          <h3 class="qr-modal-title" id="aauQrModalTitle">QR CODE LINK PENDAFTARAN</h3>
          <button type="button" class="qr-modal-close" id="btnCloseAauQrModal" style="width:44px;height:44px" aria-label="Tutup dialog QR link pendaftaran">✕</button>
        </div>

        <div class="qr-pass-container">
          <div class="qr-bib-card">
            <div class="qr-bib-top">
              <div>
                <div class="qr-bib-event-title">CYCLOPON · REGISTRATION SHARE</div>
                <div style="font-size:10.5px;color:#4B5563;font-family:var(--font-mono);font-weight:700">PUBLIC FORM LINK</div>
              </div>
              <span style="font-family:var(--font-mono);font-weight:900;background:#111815;color:#FFFFFF;padding:4px 10px;border-radius:6px;font-size:11.5px">ALA-ALA ULTRA</span>
            </div>

            <div class="qr-bib-rider-name" style="font-size:19px;margin-bottom:4px">ALA-ALA ULTRA 2027</div>
            <div style="font-family:var(--font-mono);font-size:11.5px;font-weight:800;color:#2B4E30;margin-bottom:14px">
              ${escapeHtml(dateLabel)} · ${escapeHtml(distLabel)} · ${escapeHtml(locLabel)}
            </div>

            <div class="qr-image-wrapper" id="aauQrPreviewContainer"></div>

            <p style="font-size:12.5px;color:#334338;margin:0 0 12px 0;line-height:1.45">
              Scan QR Code ini dengan kamera HP untuk langsung membuka halaman pendaftaran peserta.
            </p>

            <div class="qr-credentials-strip" style="flex-direction:column;gap:4px">
              <span class="qr-cred-label">TAUTAN YANG DISANDIKAN</span>
              <span class="qr-cred-value" id="aauQrUrlText" style="font-size:12px;word-break:break-all">${escapeHtml(shareUrl)}</span>
            </div>
          </div>
        </div>

        <div class="qr-modal-actions" style="flex-wrap:wrap">
          <button type="button" class="btn btn-primary" id="btnDownloadAauQrPoster" style="flex:1;min-width:155px;font-size:12px;padding:10px 12px;min-height:44px">
            Unduh Poster QR (PNG)
          </button>
          <button type="button" class="btn btn-outline" id="btnDownloadAauQrPlain" style="flex:1;min-width:155px;font-size:12px;padding:10px 12px;min-height:44px">
            Unduh QR Polos (PNG)
          </button>
          <button type="button" class="btn btn-outline" id="btnCopyAauShareUrl" style="width:100%;font-size:12px;padding:10px 12px;min-height:44px">
            Salin Link Pendaftaran
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const previewContainer = modal.querySelector('#aauQrPreviewContainer');
    const btnPoster = modal.querySelector('#btnDownloadAauQrPoster');
    const btnPlain = modal.querySelector('#btnDownloadAauQrPlain');
    const btnCopy = modal.querySelector('#btnCopyAauShareUrl');
    const btnClose = modal.querySelector('#btnCloseAauQrModal');

    let highResQrCanvas = null;
    try {
      highResQrCanvas = createAauQrCanvas(shareUrl, 24, 64);
      const previewCanvas = createAauQrCanvas(shareUrl, 6, 8);
      previewCanvas.style.maxWidth = '184px';
      previewCanvas.style.maxHeight = '184px';
      previewCanvas.style.width = '100%';
      previewCanvas.style.height = 'auto';
      previewCanvas.setAttribute('aria-label', `QR Code untuk ${shareUrl}`);
      previewContainer.appendChild(previewCanvas);
    } catch (err) {
      previewContainer.innerHTML = `<div style="padding:16px;font-size:12.5px;color:#B91C1C;font-weight:700">${escapeHtml(err.message || 'Gagal membuat QR Code.')}</div>`;
      btnPoster.disabled = true;
      btnPlain.disabled = true;
    }

    const onEsc = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    const closeModal = () => {
      document.removeEventListener('keydown', onEsc);
      modal.remove();
      if (triggerBtn && typeof triggerBtn.focus === 'function') triggerBtn.focus();
    };
    document.addEventListener('keydown', onEsc);
    btnClose.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    btnClose.focus();

    btnPlain.addEventListener('click', () => {
      if (!highResQrCanvas) return;
      try {
        triggerPngDownload(highResQrCanvas, 'QR-Polos-ALA-ALA-ULTRA-2027.png');
        if (typeof showToast === 'function') showToast('QR polos (PNG) berhasil diunduh.', 'success');
      } catch {
        if (typeof showToast === 'function') showToast('Gagal mengunduh QR polos.', 'error');
      }
    });

    btnPoster.addEventListener('click', () => {
      if (!highResQrCanvas) return;
      try {
        const posterCanvas = buildAauPosterCanvas(highResQrCanvas, shareUrl, cfg);
        triggerPngDownload(posterCanvas, 'Poster-QR-ALA-ALA-ULTRA-2027.png');
        if (typeof showToast === 'function') showToast('Poster QR pendaftaran (PNG) berhasil diunduh.', 'success');
      } catch {
        if (typeof showToast === 'function') showToast('Gagal mengunduh poster QR.', 'error');
      }
    });

    btnCopy.addEventListener('click', () => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(shareUrl).then(() => {
          if (typeof showToast === 'function') showToast('Link pendaftaran disalin.', 'success');
        }).catch(() => prompt('Salin link pendaftaran:', shareUrl));
      } else {
        prompt('Salin link pendaftaran:', shareUrl);
      }
    });
  }

  document.getElementById('btnAauQrShare')?.addEventListener('click', openAauShareQrModal);
  document.getElementById('btnAauRefresh')?.addEventListener('click', loadAllData);

  const exportBtn = document.getElementById('btnAauExportExcel');
  exportBtn?.addEventListener('click', async () => {
    const origText = exportBtn.textContent;
    exportBtn.disabled = true;
    exportBtn.textContent = 'Menyiapkan Excel...';
    try {
      const res = await fetch('/api/admin/ala-ultra/export.xlsx', { credentials: 'include' });
      if (!res.ok) throw new Error('Gagal menyiapkan file Excel.');
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
      const todayFallback = new Date().toISOString().slice(0, 10);
      const filename = filenameMatch?.[1] || `ala-ala-ultra-2027-registrations-${todayFallback}.xlsx`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 150);
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message, 'error');
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = origText;
    }
  });

  loadAllData();
}

window.renderAdminAlaUltra = renderAdminAlaUltra;
