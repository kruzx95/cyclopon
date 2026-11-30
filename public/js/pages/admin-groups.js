/**
 * Race Control: Community & Group Registrations (/winata/groups)
 * Pulls registered community groups into an event and shares dual-QR access packages
 * (1: CycloPon Magic Link Login QR, 2: Traccar Client Auto-Setup QR).
 */

async function renderAdminGroups(params) {
  loadCss('/css/admin.css?v=96');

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

  const urlParams = new URLSearchParams(window.location.search);
  const preselectedEventId = Number(params?.query?.event || urlParams.get('event') || 0);

  const state = {
    loading: true,
    error: null,
    summary: { total_groups: 0, pending_groups: 0, imported_groups: 0, total_members: 0 },
    groups: [],
    events: [],
    search: '',
    statusFilter: 'all',
    importingGroupId: null
  };

  app.innerHTML = `
    <div class="admin-layout">
      ${adminSidebar('groups')}
      <main class="admin-content">
        <div class="page-header">
          <div class="page-header-title-col">
            <span class="page-header-tag">// RACE CONTROL · COMMUNITY &amp; GROUP INTAKE</span>
            <h1>Pendaftaran Grup &amp; Komunitas</h1>
            <p style="color:#4B5563;font-size:13px;margin:4px 0 0">
              Tarik data grup yang sudah mendaftar ke dalam event, lalu bagikan kartu QR login aplikasi dan settingan Traccar ke peserta.
            </p>
          </div>
          <div class="page-header-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <a href="/register?mode=grup" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Buka Form Grup Publik</a>
            <button type="button" id="btnGroupsRefresh" class="btn btn-primary">Muat Ulang</button>
          </div>
        </div>

        <div id="adminGroupsBody"></div>
      </main>
    </div>
  `;

  setupAdminDrawer();
  if (window.AdminSosMonitor) window.AdminSosMonitor.init();

  const bodyEl = document.getElementById('adminGroupsBody');

  function normalizeWaPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('0')) return '62' + d.slice(1);
    if (d.startsWith('8')) return '62' + d;
    return d;
  }

  function makeQrSvg(text, cellSize = 4, margin = 4) {
    if (typeof qrcode !== 'function') {
      return '<div style="padding:12px;font-size:11px;color:#64748B">Library QR belum siap</div>';
    }
    try {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag(cellSize, margin);
    } catch {
      return '<div style="padding:12px;font-size:11px;color:#B91C1C">Gagal render QR</div>';
    }
  }

  function buildMemberAccessData(member, group) {
    const eventId = member.rider_event_id || group.imported_event_id || '';
    const bib = member.rider_bib || member.imported_bib || '001';
    const bib3 = (/^\d+$/.test(String(bib)) && String(bib).length < 3)
      ? String(bib).padStart(3, '0')
      : String(bib);
    const pin = member.rider_pin || '1234';
    const token = member.rider_token || '';
    const magicUrl = token ? `${window.location.origin}/r/${token}` : `${window.location.origin}/rider`;
    const osmandUrl = member.traccar?.osmandUrl || `${window.location.origin}/api/osmand?event_id=${eventId}`;
    const deviceId = member.traccar?.deviceIdentifier || (eventId ? `${eventId}-${bib3}` : bib3);
    const traccarQrText = `url=${osmandUrl}&id=${deviceId}&interval=45&accuracy=highest&distance=0&angle=0&heartbeat=0&buffer=true&wakelock=false&stopDetection=false`;
    const roleMap = { rider: 'RIDER', sweeper: 'SWEEPER', marshall: 'MARSHALL', medic: 'MEDIS' };

    return {
      bib,
      pin,
      token,
      magicUrl,
      osmandUrl,
      deviceId,
      traccarQrText,
      roleLabel: roleMap[(member.role || 'rider').toLowerCase()] || 'RIDER'
    };
  }

  function buildSingleMemberMessage(member, group) {
    const acc = buildMemberAccessData(member, group);
    const eventName = group.imported_event_name || 'Event CycloPon';
    return [
      `Halo ${member.full_name},`,
      `Berikut akses CycloPon untuk event *${eventName}* (${group.community_name}):`,
      `- Nomor BIB: *#${acc.bib}*`,
      `- PIN Login: *${acc.pin}*`,
      `- Link Login 1-Klik: ${acc.magicUrl}`,
      ``,
      `Settingan Traccar Client:`,
      `- Server URL: ${acc.osmandUrl}`,
      `- Device Identifier: *${acc.deviceId}*`,
      `- Interval: 45 detik`,
      ``,
      `Buka link login di atas untuk scan QR atau setting Traccar otomatis.`
    ].join('\n');
  }

  function buildGroupPicSummaryMessage(group) {
    const eventName = group.imported_event_name || 'Event CycloPon';
    const lines = [
      `Halo ${group.pic_name} (${group.community_name}),`,
      `Data grup *${group.group_code}* sudah masuk ke event *${eventName}*.`,
      `Silakan bagikan tautan akses masing-masing peserta di bawah ini:`,
      ``
    ];
    for (const m of (group.members || [])) {
      const acc = buildMemberAccessData(m, group);
      lines.push(`• *#${acc.bib}* ${m.full_name} (PIN: ${acc.pin})`);
      lines.push(`  Login & Traccar: ${acc.magicUrl}`);
    }
    return lines.join('\n');
  }

  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => typeof showToast === 'function' && showToast(successMsg, 'success'))
        .catch(() => prompt('Salin teks berikut:', text));
    } else {
      prompt('Salin teks berikut:', text);
    }
  }

  function showGroupAccessModal(group) {
    const existingModal = document.getElementById('grpAccessModal');
    if (existingModal) existingModal.remove();

    const importedMembers = (group.members || []).filter(m => m.rider_id && m.rider_token);
    if (!importedMembers.length) {
      if (typeof showToast === 'function') {
        showToast('Belum ada peserta yang terhubung ke event. Tarik grup ke event terlebih dahulu.', 'error');
      }
      return;
    }

    const cardsHtml = importedMembers.map(m => {
      const acc = buildMemberAccessData(m, group);
      const loginQrSvg = makeQrSvg(acc.magicUrl, 4, 4);
      const traccarQrSvg = makeQrSvg(acc.traccarQrText, 4, 4);
      const waPhone = normalizeWaPhone(m.whatsapp);
      const waHref = waPhone
        ? `https://wa.me/${waPhone}?text=${encodeURIComponent(buildSingleMemberMessage(m, group))}`
        : '';

      return `
        <article class="grp-access-card">
          <div class="grp-access-card-head">
            <div>
              <span class="grp-access-bib">#${escapeHtml(acc.bib)}</span>
              <span class="grp-access-role">${escapeHtml(acc.roleLabel)}</span>
            </div>
            <div class="grp-access-event">${escapeHtml(group.imported_event_name || 'CycloPon')}</div>
          </div>
          <div class="grp-access-name">${escapeHtml(m.full_name)}</div>
          <div class="grp-access-sub">${escapeHtml(group.community_name)} (${escapeHtml(group.group_code)})</div>

          <div class="grp-dual-qr-grid">
            <div class="grp-qr-box">
              <div class="grp-qr-label">1. QR Login Aplikasi</div>
              <div class="grp-qr-svg">${loginQrSvg}</div>
              <div class="grp-qr-hint">Scan kamera HP untuk masuk ke CycloPon tanpa ketik BIB/PIN.</div>
            </div>
            <div class="grp-qr-box">
              <div class="grp-qr-label">2. QR Setting Traccar</div>
              <div class="grp-qr-svg">${traccarQrSvg}</div>
              <div class="grp-qr-hint">Scan dari Traccar Client (Settings > ikon QR).</div>
            </div>
          </div>

          <div class="grp-cred-grid">
            <div><span>PIN Login:</span> <strong>${escapeHtml(acc.pin)}</strong></div>
            <div><span>Device ID Traccar:</span> <strong>${escapeHtml(acc.deviceId)}</strong></div>
            <div class="grp-cred-url"><span>Server URL:</span> <code>${escapeHtml(acc.osmandUrl)}</code></div>
          </div>

          <div class="grp-access-actions no-print">
            ${waHref
              ? `<a href="${waHref}" target="_blank" rel="noopener noreferrer" class="btn btn-primary grp-action-btn">Kirim WA Peserta</a>`
              : ''}
            <button type="button" class="btn btn-outline grp-action-btn btn-copy-member-access" data-member-id="${m.id}">Salin Teks Akses</button>
          </div>
        </article>
      `;
    }).join('');

    const overlay = document.createElement('div');
    overlay.id = 'grpAccessModal';
    overlay.className = 'aau-modal-overlay grp-print-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'grpAccessModalTitle');

    const picWa = normalizeWaPhone(group.pic_whatsapp);
    const picWaHref = picWa
      ? `https://wa.me/${picWa}?text=${encodeURIComponent(buildGroupPicSummaryMessage(group))}`
      : '';

    overlay.innerHTML = `
      <div class="aau-modal-card grp-access-modal-card">
        <div class="aau-modal-head no-print">
          <div>
            <h3 id="grpAccessModalTitle" style="margin:0;font-size:15px;font-weight:900;color:#0D1117">
              Bagikan Akses &amp; Dual-QR Peserta (${escapeHtml(group.community_name)})
            </h3>
            <div style="font-size:12px;color:#475569;margin-top:2px">
              Event: <strong>${escapeHtml(group.imported_event_name || '')}</strong> (${importedMembers.length} Peserta)
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${picWaHref
              ? `<a href="${picWaHref}" target="_blank" rel="noopener noreferrer" class="btn btn-outline" style="min-height:44px;display:inline-flex;align-items:center">Kirim Rekap ke WA PIC</a>`
              : ''}
            <button type="button" id="btnCopyPicSummary" class="btn btn-outline" style="min-height:44px">Salin Rekap Grup</button>
            <button type="button" id="btnPrintGroupCards" class="btn btn-primary" style="min-height:44px">Cetak / Simpan PDF</button>
            <button type="button" id="btnCloseGrpAccessModal" class="btn btn-outline" style="min-height:44px" aria-label="Tutup modal">Tutup</button>
          </div>
        </div>
        <div class="aau-modal-body grp-access-modal-body" id="grpPrintableCardsArea">
          <div class="grp-access-cards-grid">
            ${cardsHtml}
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    document.body.classList.add('grp-printing-active');

    function close() {
      document.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('grp-printing-active');
      overlay.remove();
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') close();
    }
    document.addEventListener('keydown', onKeyDown);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    overlay.querySelector('#btnCloseGrpAccessModal')?.addEventListener('click', close);
    overlay.querySelector('#btnPrintGroupCards')?.addEventListener('click', () => window.print());
    overlay.querySelector('#btnCopyPicSummary')?.addEventListener('click', () => {
      copyText(buildGroupPicSummaryMessage(group), 'Rekap link akses seluruh grup disalin!');
    });

    overlay.querySelectorAll('.btn-copy-member-access').forEach(btn => {
      btn.addEventListener('click', () => {
        const memberId = Number(btn.dataset.memberId);
        const member = importedMembers.find(m => m.id === memberId);
        if (member) {
          copyText(buildSingleMemberMessage(member, group), `Data akses ${member.full_name} disalin!`);
        }
      });
    });

    overlay.querySelector('#btnCloseGrpAccessModal')?.focus();
  }

  async function loadData() {
    state.loading = true;
    state.error = null;
    renderBody();
    try {
      const [grpRes, evRes] = await Promise.all([
        fetch('/api/admin/community-groups', { credentials: 'include' }),
        fetch('/api/events', { credentials: 'include' })
      ]);
      if (grpRes.status === 401) {
        Router.navigate('/winata');
        return;
      }
      if (!grpRes.ok) throw new Error('Gagal memuat data pendaftaran grup.');
      const grpData = await grpRes.json();
      const evData = evRes.ok ? await evRes.json() : [];

      state.summary = grpData.summary || state.summary;
      state.groups = Array.isArray(grpData.groups) ? grpData.groups : [];
      state.events = Array.isArray(evData) ? evData : [];
      state.loading = false;
    } catch (err) {
      state.loading = false;
      state.error = err.message || 'Terjadi kesalahan saat memuat data.';
    }
    renderBody();
  }

  async function handleImportGroup(groupId) {
    const group = state.groups.find(g => g.id === groupId);
    if (!group) return;
    const selectEl = document.getElementById(`grpImportEvent_${groupId}`);
    const startBibEl = document.getElementById(`grpStartBib_${groupId}`);
    const eventId = Number(selectEl?.value || 0);
    const startingBib = startBibEl?.value.trim() || '';

    if (!eventId) {
      if (typeof showToast === 'function') showToast('Pilih event tujuan terlebih dahulu.', 'error');
      return;
    }

    state.importingGroupId = groupId;
    renderBody();

    try {
      const res = await fetch(`/api/admin/community-groups/${groupId}/import-to-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          event_id: eventId,
          starting_bib: startingBib || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal memasukkan grup ke event.');
      }

      const idx = state.groups.findIndex(g => g.id === groupId);
      if (idx >= 0 && data.group) state.groups[idx] = data.group;
      state.summary.pending_groups = state.groups.filter(g => g.status !== 'SUDAH_MASUK_EVENT').length;
      state.summary.imported_groups = state.groups.filter(g => g.status === 'SUDAH_MASUK_EVENT').length;
      state.importingGroupId = null;
      renderBody();

      if (typeof showToast === 'function') {
        showToast(`${data.imported_count} peserta grup masuk ke ${data.event.name}.`, 'success');
      }
      if (data.group) showGroupAccessModal(data.group);
    } catch (err) {
      state.importingGroupId = null;
      renderBody();
      if (typeof showToast === 'function') showToast(err.message, 'error');
    }
  }

  async function handleDeleteGroup(groupId) {
    const group = state.groups.find(g => g.id === groupId);
    if (!group) return;
    if (!confirm(`Hapus data pengajuan grup ${group.group_code} (${group.community_name})?`)) return;
    try {
      const res = await fetch(`/api/admin/community-groups/${groupId}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Gagal menghapus data grup.');
      state.groups = state.groups.filter(g => g.id !== groupId);
      state.summary.total_groups = state.groups.length;
      state.summary.pending_groups = state.groups.filter(g => g.status !== 'SUDAH_MASUK_EVENT').length;
      state.summary.imported_groups = state.groups.filter(g => g.status === 'SUDAH_MASUK_EVENT').length;
      state.summary.total_members = state.groups.reduce((s, g) => s + (g.member_count || 0), 0);
      renderBody();
      if (typeof showToast === 'function') showToast(`Grup ${group.group_code} dihapus.`, 'info');
    } catch (err) {
      if (typeof showToast === 'function') showToast(err.message, 'error');
    }
  }

  function getFilteredGroups() {
    const q = state.search.trim().toLowerCase();
    return state.groups.filter(g => {
      if (state.statusFilter !== 'all' && g.status !== state.statusFilter) return false;
      if (!q) return true;
      return [
        g.group_code,
        g.community_name,
        g.pic_name,
        g.pic_whatsapp,
        g.city,
        g.imported_event_name,
        g.target_event_name
      ].some(v => String(v || '').toLowerCase().includes(q));
    });
  }

  function renderBody() {
    if (!bodyEl) return;

    if (state.loading) {
      bodyEl.innerHTML = `<div class="card" style="padding:28px;text-align:center;color:#475569">Memuat data pendaftaran grup...</div>`;
      return;
    }

    if (state.error) {
      bodyEl.innerHTML = `
        <div class="card" style="padding:24px;border-color:#FCA5A5;background:#FEF2F2;color:#991B1B">
          <p style="margin:0 0 12px;font-weight:700">${escapeHtml(state.error)}</p>
          <button type="button" id="btnRetryAdminGroups" class="btn btn-outline">Muat Ulang</button>
        </div>
      `;
      document.getElementById('btnRetryAdminGroups')?.addEventListener('click', loadData);
      return;
    }

    const filtered = getFilteredGroups();
    const activeEvents = state.events.filter(e => Number(e.active) === 1);
    const eventOptionsBase = activeEvents.length ? activeEvents : state.events;

    bodyEl.innerHTML = `
      <div class="grp-admin-stats">
        <div class="grp-stat-box">
          <div class="grp-stat-lbl">Total Grup</div>
          <div class="grp-stat-val">${state.summary.total_groups}</div>
        </div>
        <div class="grp-stat-box">
          <div class="grp-stat-lbl">Belum Masuk Event</div>
          <div class="grp-stat-val" style="color:#92400E">${state.summary.pending_groups}</div>
        </div>
        <div class="grp-stat-box">
          <div class="grp-stat-lbl">Sudah Masuk Event</div>
          <div class="grp-stat-val" style="color:#166534">${state.summary.imported_groups}</div>
        </div>
        <div class="grp-stat-box">
          <div class="grp-stat-lbl">Total Peserta Grup</div>
          <div class="grp-stat-val">${state.summary.total_members}</div>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;padding:14px 16px">
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between">
          <div style="flex:1;min-width:220px">
            <label for="adminGrpSearch" class="sr-only">Cari grup</label>
            <input type="text" id="adminGrpSearch" class="input" value="${escapeHtml(state.search)}" placeholder="Cari nama komunitas, kode grup, PIC, atau nomor WA...">
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn ${state.statusFilter === 'all' ? 'btn-primary' : 'btn-outline'} btn-grp-status-filter" data-filter="all">Semua</button>
            <button type="button" class="btn ${state.statusFilter === 'BELUM_MASUK_EVENT' ? 'btn-primary' : 'btn-outline'} btn-grp-status-filter" data-filter="BELUM_MASUK_EVENT">Belum Masuk Event</button>
            <button type="button" class="btn ${state.statusFilter === 'SUDAH_MASUK_EVENT' ? 'btn-primary' : 'btn-outline'} btn-grp-status-filter" data-filter="SUDAH_MASUK_EVENT">Sudah Masuk Event</button>
          </div>
        </div>
      </div>

      ${!filtered.length ? `
        <div class="card" style="padding:28px;text-align:center;color:#475569">
          ${state.groups.length === 0
            ? 'Belum ada grup atau komunitas yang mendaftar.'
            : 'Tidak ada data grup yang sesuai dengan filter.'}
        </div>
      ` : filtered.map(g => {
        const isImported = g.status === 'SUDAH_MASUK_EVENT';
        const isImporting = state.importingGroupId === g.id;
        const defaultEvId = preselectedEventId || g.imported_event_id || g.target_event_id || (eventOptionsBase[0]?.id || '');
        const evSelectOptions = eventOptionsBase.map(ev => `
          <option value="${ev.id}" ${Number(ev.id) === Number(defaultEvId) ? 'selected' : ''}>
            ${escapeHtml(ev.name)} (${escapeHtml(ev.date || 'TBA')})
          </option>
        `).join('');

        return `
          <section class="card grp-admin-card" style="margin-bottom:16px">
            <div class="grp-admin-card-head">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                  <span class="grp-admin-code">${escapeHtml(g.group_code)}</span>
                  <span class="grp-admin-pill ${isImported ? 'is-imported' : 'is-pending'}">
                    ${isImported ? '✓ Sudah Dimasukkan ke Event' : '◷ Belum Dimasukkan ke Event'}
                  </span>
                  <span style="font-size:12px;color:#475569;font-weight:700">${g.member_count} Peserta</span>
                </div>
                <h2 style="margin:0;font-size:17px;font-weight:900;color:#0D1117">${escapeHtml(g.community_name)}</h2>
                <div style="font-size:12.5px;color:#475569;margin-top:4px">
                  PIC: <strong>${escapeHtml(g.pic_name)}</strong> (${escapeHtml(g.pic_whatsapp)})${g.city ? ` · ${escapeHtml(g.city)}` : ''}
                </div>
                ${g.notes ? `<div style="font-size:12px;color:#334155;margin-top:4px">Catatan: ${escapeHtml(g.notes)}</div>` : ''}
                ${isImported
                  ? `<div style="font-size:12.5px;color:#166534;font-weight:700;margin-top:6px">Masuk ke Event: ${escapeHtml(g.imported_event_name || '')} (<a href="/winata/events/${g.imported_event_id}" data-link>Buka Roster Event</a>)</div>`
                  : (g.target_event_name ? `<div style="font-size:12px;color:#475569;margin-top:4px">Minat awal: ${escapeHtml(g.target_event_name)}</div>` : '')}
              </div>

              <div class="grp-admin-actions-box">
                ${!isImported ? `
                  <div class="grp-import-controls">
                    <div style="min-width:190px;flex:1">
                      <label for="grpImportEvent_${g.id}" style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">Pilih Event Tujuan</label>
                      <select id="grpImportEvent_${g.id}" class="input" style="min-height:44px">
                        ${evSelectOptions || '<option value="">Belum ada event</option>'}
                      </select>
                    </div>
                    <div style="width:110px">
                      <label for="grpStartBib_${g.id}" style="display:block;font-size:11px;font-weight:700;color:#334155;margin-bottom:4px">Mulai BIB</label>
                      <input type="number" id="grpStartBib_${g.id}" class="input" placeholder="Auto" min="1" style="min-height:44px">
                    </div>
                    <button type="button" class="btn btn-primary btn-import-group" data-group-id="${g.id}" style="min-height:44px" ${isImporting || !eventOptionsBase.length ? 'disabled' : ''}>
                      ${isImporting ? 'Memproses...' : 'Masukkan ke Event'}
                    </button>
                  </div>
                ` : `
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <button type="button" class="btn btn-primary btn-share-group-access" data-group-id="${g.id}" style="min-height:44px">
                      Bagikan Data &amp; QR Peserta
                    </button>
                    <button type="button" class="btn btn-outline btn-delete-group" data-group-id="${g.id}" style="min-height:44px">Hapus</button>
                  </div>
                `}
                ${!isImported ? `
                  <div style="margin-top:8px;text-align:right">
                    <button type="button" class="btn btn-outline btn-delete-group" data-group-id="${g.id}" style="min-height:44px">Hapus Pengajuan</button>
                  </div>
                ` : ''}
              </div>
            </div>

            <div class="table-responsive-wrapper" style="margin-top:14px">
              <table class="rider-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Nama Peserta</th>
                    <th>WhatsApp</th>
                    <th>Kategori</th>
                    <th>BIB Event</th>
                    <th>PIN Login</th>
                  </tr>
                </thead>
                <tbody>
                  ${(g.members || []).map((m, i) => `
                    <tr>
                      <td>${i + 1}</td>
                      <td><strong>${escapeHtml(m.full_name)}</strong></td>
                      <td style="font-family:var(--font-mono)">${escapeHtml(m.whatsapp)}</td>
                      <td>${escapeHtml((m.role || 'rider').toUpperCase())}</td>
                      <td>${m.rider_bib || m.imported_bib ? `<span class="badge badge-rider">#${escapeHtml(m.rider_bib || m.imported_bib)}</span>` : '<span style="color:#64748B">Belum ada</span>'}</td>
                      <td style="font-family:var(--font-mono)">${m.rider_pin ? escapeHtml(m.rider_pin) : '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </section>
        `;
      }).join('')}
    `;

    document.getElementById('adminGrpSearch')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderBody();
      const input = document.getElementById('adminGrpSearch');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    document.querySelectorAll('.btn-grp-status-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        state.statusFilter = btn.dataset.filter || 'all';
        renderBody();
      });
    });

    document.querySelectorAll('.btn-import-group').forEach(btn => {
      btn.addEventListener('click', () => handleImportGroup(Number(btn.dataset.groupId)));
    });

    document.querySelectorAll('.btn-share-group-access').forEach(btn => {
      btn.addEventListener('click', () => {
        const g = state.groups.find(item => item.id === Number(btn.dataset.groupId));
        if (g) showGroupAccessModal(g);
      });
    });

    document.querySelectorAll('.btn-delete-group').forEach(btn => {
      btn.addEventListener('click', () => handleDeleteGroup(Number(btn.dataset.groupId)));
    });
  }

  document.getElementById('btnGroupsRefresh')?.addEventListener('click', loadData);
  loadData();
}

window.renderAdminGroups = renderAdminGroups;
