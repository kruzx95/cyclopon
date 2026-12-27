/**
 * CycloPon Official Event Results & Digital Brevet Certificate Page (/events/:id/results)
 * Athletic Minimalist Pro Aesthetic (Rapha / Pas Normal Studios / Strava PRO)
 */

function formatSplitArrivalWib(val) {
  if (!val) return '--:--';
  const raw = String(val).trim();
  if (!raw.includes('T') && !raw.includes('-')) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  try {
    return d.toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }) + ' WIB';
  } catch {
    return raw;
  }
}

async function renderEventResults(params) {
  const eventId = params.id || params.eventId;
  const app = document.getElementById('app');

  app.innerHTML = `
    <div class="results-container">
      <div role="status" aria-live="polite" style="text-align:center;padding:70px 20px;color:var(--text-secondary)">
        <div class="results-loading-spinner" aria-hidden="true"></div>
        <div style="font-weight:700;font-size:15px;letter-spacing:0.02em;color:var(--text-primary)">
          Memuat Rekapitulasi Hasil Resmi Event...
        </div>
      </div>
    </div>
  `;

  let accessPin = sessionStorage.getItem('event_pin_' + eventId) || '';
  let eventInfo = null;

  function requestEventPin() {
    return new Promise((resolve, reject) => {
      if (typeof promptEventAccess !== 'function') {
        reject(new Error('Event ini memerlukan PIN akses.'));
        return;
      }
      promptEventAccess(eventInfo, (pin) => {
        accessPin = pin || '';
        resolve();
      }, {
        targetName: eventInfo && eventInfo.name,
        onCancel: () => reject(new Error('Akses event dibatalkan.'))
      });
    });
  }

  async function fetchResults() {
    const detailRes = await fetch(`/api/events/${eventId}`);
    if (!detailRes.ok) throw new Error('Event tidak ditemukan');
    eventInfo = await detailRes.json();

    if (eventInfo.access_pin_required && !accessPin) {
      await requestEventPin();
    }

    const requestResults = () => fetch(`/api/events/${eventId}/results`, {
      headers: accessPin ? { 'x-event-pin': accessPin } : {}
    });

    let res = await requestResults();

    if (res.status === 403 || res.status === 429) {
      const err = await res.clone().json().catch(() => ({}));
      if (res.status === 429) {
        throw new Error(err.error || 'Terlalu banyak percobaan PIN akses. Coba lagi beberapa menit lagi.');
      }
      // Saved PIN may be stale; ask again before giving up.
      sessionStorage.removeItem('event_pin_' + eventId);
      accessPin = '';
      await requestEventPin();
      res = await requestResults();
    }

    if (!res.ok) throw new Error('Event tidak ditemukan');
    return res.json();
  }

  try {
    const data = await fetchResults();
    const { event, results, summary } = data;

    const finisherRate = summary.total_riders > 0
      ? Math.round((summary.finishers / summary.total_riders) * 100)
      : 0;

    let currentFilter = 'ALL';
    let searchQuery = '';
    const expandedRiderIds = new Set();

    function renderView() {
      // Filter & search logic
      const filtered = results.filter(r => {
        const matchesFilter =
          currentFilter === 'ALL' ? true :
          currentFilter === 'FINISHER' ? r.status === 'FINISHER' :
          currentFilter === 'OVER_COT' ? r.status === 'OVER_COT' :
          currentFilter === 'IN_PROGRESS' ? r.status === 'IN_PROGRESS' :
          currentFilter === 'DNF' ? r.status === 'DNF' : true;

        const q = searchQuery.toLowerCase().trim();
        const matchesSearch = !q || r.name.toLowerCase().includes(q) || String(r.bib).toLowerCase().includes(q);

        return matchesFilter && matchesSearch;
      });

      app.innerHTML = `
        <div class="results-page-wrapper">
        <div class="results-container">

          <!-- Header -->
          <div class="results-header">
            <div class="results-title-group">
              <a href="/" data-link class="results-back-btn" aria-label="Kembali ke Beranda" title="Kembali ke Beranda">
                ←
              </a>
              <div>
                <h1 class="results-title">
                  <span>Hasil Resmi: ${escapeHtml(event.name)}</span>
                </h1>
                <div class="results-event-subtitle">
                  <span class="results-sub-pill">${escapeHtml(event.date)}</span>
                  <span class="results-sub-pill">Starter: <strong>${summary.total_riders}</strong></span>
                  <span class="results-sub-pill success">Finisher: <strong>${summary.finishers}</strong> (${finisherRate}%)</span>
                </div>
              </div>
            </div>

            <div class="results-actions">
              <a href="/share?event=${event.id}" data-link class="btn btn-outline" style="display:none;font-size:13px;padding:9px 16px" title="Buat Ride Card Peserta" aria-hidden="true" tabindex="-1">
                Ride Card
              </a>
              <button type="button" id="btnDownloadCsv" class="btn btn-outline" style="font-size:13px;padding:9px 16px" title="Ekspor Data Hasil Klasifikasi ke File CSV">
                Unduh CSV
              </button>
              <a href="/watch/${event.id}" data-link class="btn btn-primary" style="font-size:13px;padding:9px 18px" title="Buka Pantauan Live Map">
                Live Map
              </a>
            </div>
          </div>

          <!-- Summary Metric Cards (5 Cards) -->
          <div class="results-summary-grid">
            <div class="results-stat-card">
              <div class="results-stat-lbl">Total Starter</div>
              <div class="results-stat-num">${summary.total_riders}</div>
              <div class="results-stat-sub">${(summary.in_progress || 0) > 0 ? `${summary.in_progress} dalam perjalanan` : 'Peserta Berangkat'}</div>
            </div>

            <div class="results-stat-card finishers">
              <div class="results-stat-lbl" style="color:var(--color-green)">Official Finisher</div>
              <div class="results-stat-num" style="color:var(--color-green)">${summary.finishers}</div>
              <div class="results-stat-sub">Lolos Seluruh Pos COT</div>
            </div>

            <div class="results-stat-card over-cot">
              <div class="results-stat-lbl" style="color:var(--color-orange)">Over COT</div>
              <div class="results-stat-num" style="color:var(--color-orange)">${summary.over_cot}</div>
              <div class="results-stat-sub">Melebihi Batas Waktu Pos</div>
            </div>

            <div class="results-stat-card dnf">
              <div class="results-stat-lbl" style="color:var(--color-red)">Did Not Finish (DNF)</div>
              <div class="results-stat-num" style="color:var(--color-red)">${summary.dnf}</div>
              <div class="results-stat-sub">
                ${summary.virtual_dnf > 0 ? `${summary.virtual_dnf} tertinggal COT Virtual` : 'Evakuasi / Berhenti'}
              </div>
            </div>

            <div class="results-stat-card rate">
              <div class="results-stat-lbl">Finisher Rate</div>
              <div class="results-stat-num">${finisherRate}%</div>
              <div class="results-stat-sub">Tingkat Keberhasilan</div>
            </div>
          </div>

          <!-- Filter & Search Toolbar -->
          <div class="results-toolbar">
            <div class="results-search-box">
              <input type="text" id="resultsSearchInput" class="results-search-input"
                     placeholder="Cari nama rider atau nomor BIB..." value="${searchQuery}">
              ${searchQuery ? `<button id="btnClearSearch" class="results-search-clear" title="Hapus Pencarian">✕</button>` : ''}
            </div>

            <div class="results-filter-pills">
              <button class="results-pill ${currentFilter === 'ALL' ? 'active' : ''}" data-filter="ALL">
                <span>SEMUA</span>
                <span class="pill-count">${results.length}</span>
              </button>
              <button class="results-pill ${currentFilter === 'FINISHER' ? 'active' : ''}" data-filter="FINISHER">
                <span>FINISHER</span>
                <span class="pill-count">${summary.finishers}</span>
              </button>
              <button class="results-pill ${currentFilter === 'OVER_COT' ? 'active' : ''}" data-filter="OVER_COT">
                <span>OVER COT</span>
                <span class="pill-count">${summary.over_cot}</span>
              </button>
              ${(summary.in_progress || 0) > 0 ? `
                <button class="results-pill ${currentFilter === 'IN_PROGRESS' ? 'active' : ''}" data-filter="IN_PROGRESS">
                  <span>DALAM PERJALANAN</span>
                  <span class="pill-count">${summary.in_progress}</span>
                </button>
              ` : ''}
              <button class="results-pill ${currentFilter === 'DNF' ? 'active' : ''}" data-filter="DNF">
                <span>DNF</span>
                <span class="pill-count">${summary.dnf}</span>
              </button>
            </div>
          </div>

          <!-- Leaderboard Table -->
          <div class="results-table-card">
            <table class="results-table">
              <thead>
                <tr>
                  <th style="width:70px">RANK</th>
                  <th style="width:90px">BIB</th>
                  <th>PESEPEDA</th>
                  <th style="width:130px">STATUS</th>
                  <th style="width:120px">WAKTU TEMPUH</th>
                  <th style="width:95px">JARAK</th>
                  <th style="width:140px">CHECKPOINT</th>
                  <th style="width:130px;text-align:right">SERTIFIKAT</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0 ? `
                  <tr>
                    <td colspan="8" style="text-align:center;padding:50px 20px;color:var(--text-secondary)">
                      <div style="font-weight:700;color:var(--text-primary)">Tidak ada hasil yang sesuai dengan kriteria pencarian</div>
                      <div style="font-size:12px;margin-top:4px">Coba sesuaikan kata kunci nama atau filter status di atas.</div>
                    </td>
                  </tr>
                ` : filtered.map(r => {
                  const isExpanded = expandedRiderIds.has(r.rider_id);
                  const hasSplits = r.splits && r.splits.length > 0;
                  return `
                    <tr class="results-row ${isExpanded ? 'expanded' : ''}" data-rider-id="${r.rider_id}">
                      <td>
                        <span class="rank-badge ${r.rank === 1 ? 'rank-1' : r.rank === 2 ? 'rank-2' : r.rank === 3 ? 'rank-3' : 'rank-other'}">
                          ${r.rank === 1 ? '01' : r.rank === 2 ? '02' : r.rank === 3 ? '03' : String(r.rank).padStart(2, '0')}
                        </span>
                      </td>
                      <td>
                        <span class="bib-chip">#${escapeHtml(r.bib)}</span>
                      </td>
                      <td>
                        <div class="rider-name-cell">
                          <span class="rider-color-dot" style="background:${r.color || '#0D1117'}"></span>
                          <span class="rider-name-text">${escapeHtml(r.name)}</span>
                        </div>
                      </td>
                      <td>
                        <span class="badge-status ${r.status === 'FINISHER' ? 'badge-finisher' : r.status === 'OVER_COT' ? 'badge-over-cot' : r.status === 'IN_PROGRESS' ? 'badge-in-progress' : 'badge-dnf'}">
                          ${r.status === 'FINISHER' ? '● FINISHER' : r.status === 'OVER_COT' ? '▲ OVER COT' : r.status === 'IN_PROGRESS' ? '● DALAM PERJALANAN' : '✕ DNF'}
                        </span>
                        ${(r.status_source === 'MANUAL' && r.manual_status_note) ? `
                          <div class="status-manual-note">
                            ${escapeHtml(r.manual_status_note)}
                          </div>
                        ` : (r.dnf_reason === 'VIRTUAL_COT' ? `
                          <div style="font-size:10.5px;font-weight:800;color:var(--color-red);margin-top:4px;max-width:170px;line-height:1.35">
                            DNF · Tertinggal COT Virtual
                            ${r.virtual_cot ? `<br><span style="font-weight:600;color:var(--text-secondary,#6B7280)">km ${Number(r.virtual_cot.rider_km ?? 0).toFixed(1)} vs COT km ${Number(r.virtual_cot.cot_km ?? 0).toFixed(1)}</span>` : ''}
                          </div>
                        ` : '')}
                      </td>
                      <td>
                        <span class="mono-stat time-val">
                          ${escapeHtml(r.elapsed_time)}
                        </span>
                        ${r.moving_seconds != null ? `
                          <div style="font-family:var(--font-mono);font-size:10.5px;font-weight:700;color:var(--text-secondary,#6B7280);margin-top:3px;line-height:1.35;white-space:nowrap">
                            Gowes ${escapeHtml(r.moving_time)} · Idle ${escapeHtml(r.idle_time || r.stop_time)}
                          </div>
                        ` : ''}
                      </td>
                      <td>
                        <span class="mono-stat secondary">
                          ${r.distance_km} km
                        </span>
                      </td>
                      <td>
                        <button class="btn-toggle-split" data-rider-id="${r.rider_id}" title="Klik untuk melihat rincian split waktu checkpoint">
                          <span class="cp-count ${r.checkpoints_cleared >= r.total_checkpoints && r.total_checkpoints > 0 ? 'cleared' : ''}">
                            ${r.checkpoints_cleared} / ${r.total_checkpoints} CP
                          </span>
                          <span class="split-arrow ${isExpanded ? 'open' : ''}">▾</span>
                        </button>
                      </td>
                      <td style="text-align:right">
                        <button class="btn-cert btn-open-cert" data-rider-id="${r.rider_id}">
                          <span>Sertifikat</span>
                        </button>
                      </td>
                    </tr>
                    ${isExpanded ? `
                      <tr class="split-details-row">
                        <td colspan="8">
                          <div class="split-details-card">
                            <div class="split-details-header">
                              <span class="split-details-title">// RINCIAN SPLIT CHECKPOINT & CUT-OFF TIME (COT) · #${escapeHtml(r.bib)} ${escapeHtml(r.name)}</span>
                              <span class="split-details-meta">${r.checkpoints_cleared} dari ${r.total_checkpoints} Pos Selesai</span>
                            </div>
                            ${!hasSplits ? `
                              <div class="split-empty-msg">
                                Belum ada rekaman waktu pos kontrol untuk peserta ini.
                              </div>
                            ` : `
                              <div class="split-timeline-grid">
                                ${r.splits.map((s, sIdx) => `
                                  <div class="split-item ${s.status === 'OVER_COT' ? 'over-cot' : 'cleared'}">
                                    <div class="split-item-badge">${escapeHtml(formatCheckpointCode(r.splits, sIdx, { padded: false }))}</div>
                                    <div class="split-item-name">${escapeHtml(s.checkpoint_name || 'Pos Kontrol')}</div>
                                    <div class="split-item-km">${s.checkpoint_km ? s.checkpoint_km + ' KM' : '-- KM'}</div>
                                    <div class="split-item-time">
                                      <span class="lbl">Tiba:</span>
                                      <span class="val">${escapeHtml(formatSplitArrivalWib(s.arrival_time))}${s.source === 'qr_scan' ? ' (QR)' : ''}</span>
                                    </div>
                                    <div class="split-item-cot">
                                      <span class="lbl">Batas COT:</span>
                                      <span class="val">${escapeHtml(s.checkpoint_cot || '--:--')}</span>
                                    </div>
                                    <div class="split-item-status">
                                      ${s.verification_status === 'PENDING_VERIFY'
                                        ? 'MENUNGGU VERIFIKASI'
                                        : (s.status === 'OVER_COT' ? 'MELEBIHI COT' : '✓ LOLOS COT')}
                                    </div>
                                  </div>
                                `).join('')}
                              </div>
                            `}
                          </div>
                        </td>
                      </tr>
                    ` : ''}
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

        </div>

        <!-- ── Pro Editorial Footer ── -->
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
                <span class="footer-author">CREATED BY <a href="https://www.instagram.com/kruzamidiwinata/" target="_blank" rel="noopener noreferrer" class="footer-author-link" title="Instagram @kruzamidiwinata">@KRUZAMIDIWINATA</a></span>
              </div>
              <div class="footer-copy">© 2026 CYCLOPON TELEMETRY · ALL RIGHTS RESERVED</div>
            </div>
          </div>
        </footer>

        <!-- Certificate Modal Container -->
        <div id="certModalOverlay" class="certificate-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="certModalTitle" style="display:none">
          <div class="certificate-modal-container">
            <div class="certificate-actions-bar">
              <div class="certificate-actions-title">
                <span class="cert-bar-tag">// DIGITAL HOMOLOGATION PASS</span>
                <span class="cert-bar-name" id="certModalTitle">Pratinjau Sertifikat Resmi</span>
              </div>
              <div class="certificate-actions-buttons">
                <button type="button" id="btnSaveCertImg" class="btn btn-primary" style="font-size:12.5px;padding:8px 16px">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                  <span>Simpan Gambar (PNG)</span>
                </button>
                <button type="button" id="btnShareCert" class="btn btn-outline" style="font-size:12.5px;padding:8px 16px">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                  <span>Bagikan (Medsos)</span>
                </button>
                <button type="button" id="btnPrintCert" class="btn btn-outline" style="font-size:12.5px;padding:8px 16px">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
                  <span>Cetak / PDF</span>
                </button>
                <button type="button" id="btnCloseCertModal" class="btn btn-outline" style="font-size:12.5px;padding:8px 16px" aria-label="Tutup pratinjau sertifikat">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                  <span>Tutup</span>
                </button>
              </div>
            </div>

            <!-- Printable Certificate Body -->
            <div id="certificateBody" class="brevet-certificate">
              <!-- Dynamically populated -->
            </div>
          </div>
        </div>
        </div>
      `;

      // ── Search handler ──
      const searchInput = document.getElementById('resultsSearchInput');
      if (searchInput) {
        searchInput.addEventListener('input', e => {
          searchQuery = e.target.value;
          renderView();
          const newEl = document.getElementById('resultsSearchInput');
          if (newEl) {
            newEl.focus();
            newEl.setSelectionRange(searchQuery.length, searchQuery.length);
          }
        });
      }

      const btnClearSearch = document.getElementById('btnClearSearch');
      if (btnClearSearch) {
        btnClearSearch.addEventListener('click', () => {
          searchQuery = '';
          renderView();
          const newEl = document.getElementById('resultsSearchInput');
          if (newEl) newEl.focus();
        });
      }

      // ── Protected downloads (PIN travels in a header, not the URL) ──
      async function downloadProtected(url, fallbackName) {
        const res = await fetch(url, {
          headers: accessPin ? { 'x-event-pin': accessPin } : {}
        });
        if (!res.ok) {
          const err = await res.clone().json().catch(() => ({}));
          throw new Error(err.error || `Gagal mengunduh berkas (HTTP ${res.status}).`);
        }

        const disposition = res.headers.get('content-disposition') || '';
        const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
        const fileName = match ? decodeURIComponent(match[1]) : fallbackName;
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      }


      const btnDownloadCsv = document.getElementById('btnDownloadCsv');
      if (btnDownloadCsv) {
        btnDownloadCsv.addEventListener('click', async () => {
          try {
            await downloadProtected(`/api/events/${event.id}/export/csv`, `cyclopon-event-${event.id}-results.csv`);
            if (typeof showToast === 'function') showToast('File CSV berhasil diunduh!', 'success');
          } catch (err) {
            if (typeof showToast === 'function') showToast(err.message, 'error');
          }
        });
      }

      // ── Filter pills handler ──
      document.querySelectorAll('.results-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          currentFilter = btn.dataset.filter;
          renderView();
        });
      });

      // ── Checkpoint Split Accordion Toggle ──
      document.querySelectorAll('.btn-toggle-split').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const rId = Number(btn.dataset.riderId);
          if (expandedRiderIds.has(rId)) {
            expandedRiderIds.delete(rId);
          } else {
            expandedRiderIds.add(rId);
          }
          renderView();
        });
      });

      // ── Certificate Modal Logic ──
      const modal = document.getElementById('certModalOverlay');
      const certBody = document.getElementById('certificateBody');
      const btnClose = document.getElementById('btnCloseCertModal');
      const btnPrint = document.getElementById('btnPrintCert');

      let currentRiderForCert = null;

      document.querySelectorAll('.btn-open-cert').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const rId = Number(btn.dataset.riderId);
          const r = results.find(item => item.rider_id === rId);
          if (!r) return;
          currentRiderForCert = r;

          const isFinisher = r.status === 'FINISHER';
          const isInProgress = r.status === 'IN_PROGRESS';
          const certBadgeText = isFinisher ? 'AUDITED FINISHER' : (isInProgress ? 'SEDANG BERJALAN' : 'PARTICIPANT');
          const certHeaderTitle = isFinisher ? 'OFFICIAL BREVET CERTIFICATE' : (isInProgress ? 'PROGRESS TELEMETRY PASS' : 'CERTIFICATE OF PARTICIPATION');
          const certSubtitle = isFinisher
            ? 'Sertifikat resmi tanda kelulusan dan keberhasilan menyelesaikan seluruh rute event bersepeda jarak jauh (Brevet / Audax / Gran Fondo) sesuai regulasi Cut-Off Time resmi.'
            : (isInProgress
              ? 'Catatan progres sementara peserta yang sedang berada di lintasan event bersepeda jarak jauh CycloPon.'
              : 'Sertifikat resmi tanda keikutsertaan dan ketangguhan dalam menyelesaikan tantangan rute event bersepeda jarak jauh CycloPon.');
          const homologationNum = `BRM-${String(event.id).padStart(2, '0')}-${String(r.bib).padStart(3, '0')}`;
          const sealAccent = isFinisher ? '#1C3E24' : '#0D1117';
          const cycloponMarkSvg = `
            <svg width="26" height="26" viewBox="0 0 128 128" fill="none" aria-hidden="true" style="display:block;flex-shrink:0">
              <path d="M81.2 22.4 A45 45 0 0 0 22.4 81.2" stroke="#0D1117" stroke-width="14.5" stroke-linecap="round"></path>
              <path d="M46.8 105.6 A45 45 0 0 0 105.6 46.8" stroke="#0D1117" stroke-width="14.5" stroke-linecap="round"></path>
              <circle cx="64" cy="64" r="14" fill="#1C3E24"></circle>
            </svg>
          `;
          const officialSealSvg = `
            <svg width="86" height="86" viewBox="0 0 100 100" fill="none" aria-hidden="true" style="display:block;margin:0 auto">
              <circle cx="50" cy="50" r="46" stroke="${sealAccent}" stroke-width="2"></circle>
              <circle cx="50" cy="50" r="41" stroke="${sealAccent}" stroke-width="0.9" stroke-dasharray="2.5 2.5"></circle>
              <circle cx="50" cy="50" r="24" stroke="${sealAccent}" stroke-width="1.2"></circle>
              <path d="M56.5 34.4 A17 17 0 0 0 34.4 56.5" stroke="${sealAccent}" stroke-width="3.6" stroke-linecap="round"></path>
              <path d="M43.5 65.6 A17 17 0 0 0 65.6 43.5" stroke="${sealAccent}" stroke-width="3.6" stroke-linecap="round"></path>
              <circle cx="50" cy="50" r="4.8" fill="${sealAccent}"></circle>
              <text x="50" y="18" text-anchor="middle" fill="${sealAccent}" font-family="IBM Plex Mono, monospace" font-size="6.4" font-weight="800" letter-spacing="1.1">CYCLOPON AUDITED</text>
              <text x="50" y="87" text-anchor="middle" fill="${sealAccent}" font-family="IBM Plex Mono, monospace" font-size="6.1" font-weight="800" letter-spacing="0.9">HOMOLOGATION</text>
            </svg>
          `;

          certBody.innerHTML = `
            <!-- Drafting Corner Brackets -->
            <div class="cert-corner-bracket top-left" aria-hidden="true"></div>
            <div class="cert-corner-bracket top-right" aria-hidden="true"></div>
            <div class="cert-corner-bracket bottom-left" aria-hidden="true"></div>
            <div class="cert-corner-bracket bottom-right" aria-hidden="true"></div>

            <div class="cert-inner-border">
              <!-- Top Brand & Homologation Ledger -->
              <div class="cert-top-bar">
                <div class="cert-brand-lockup">
                  ${cycloponMarkSvg}
                  <span class="cert-brand-wordmark">CYCLOPON</span>
                </div>
                <div class="cert-top-meta">
                  <span class="cert-homologation-num">HOMOLOGATION N° <strong>${homologationNum}</strong></span>
                  <span class="cert-seal-badge ${isFinisher ? 'is-finisher' : ''}">
                    <span class="cert-seal-badge-text">${isFinisher ? '&#10003; ' : ''}${certBadgeText}</span>
                  </span>
                </div>
              </div>

              <!-- Document Classification & Event Title -->
              <div class="cert-header-title">
                ${certHeaderTitle}
              </div>

              <h2 class="cert-main-title">${escapeHtml(event.name)}</h2>
              <p class="cert-subtitle">
                ${certSubtitle}
              </p>

              <!-- Recipient Banner -->
              <div class="cert-recipient-section">
                <div class="cert-recipient-label">DIANUGERAHKAN KEPADA PESEPEDA</div>
                <div class="cert-rider-name">${escapeHtml(r.name)}</div>
                <div class="cert-bib-tag">
                  <span class="cert-bib-k">NOMOR BIB:</span>
                  <strong class="cert-bib-v">#${escapeHtml(r.bib)}</strong>
                </div>
              </div>

              <!-- Unified Telemetry Timing Ledger -->
              <div class="cert-metrics-row">
                <div class="cert-metric-box cert-metric-primary">
                  <div class="cert-metric-lbl">Waktu Tempuh Resmi</div>
                  <div class="cert-metric-val">${escapeHtml(r.elapsed_time)}</div>
                  <div class="cert-metric-sub">Official Elapsed Time</div>
                </div>
                <div class="cert-metric-box">
                  <div class="cert-metric-lbl">Waktu Gowes / Idle</div>
                  <div class="cert-metric-val">${r.moving_seconds != null ? escapeHtml(r.moving_time) : '--:--:--'}</div>
                  <div class="cert-metric-sub">${r.idle_seconds != null ? `Idle ${escapeHtml(r.idle_time)} · ${escapeHtml(String(r.idle_pct))}%` : 'Telemetri waktu gerak'}</div>
                </div>
                <div class="cert-metric-box">
                  <div class="cert-metric-lbl">Jarak Tempuh Rute</div>
                  <div class="cert-metric-val">${r.distance_km} km</div>
                  <div class="cert-metric-sub">Jarak Terverifikasi</div>
                </div>
                <div class="cert-metric-box">
                  <div class="cert-metric-lbl">Peringkat Klasifikasi</div>
                  <div class="cert-metric-val rank-val">Rank #${r.rank}</div>
                  <div class="cert-metric-sub">${isFinisher ? 'Status: Finisher' : escapeHtml(certBadgeText)}</div>
                </div>
              </div>

              <!-- Checkpoint Verification Stamps -->
              ${r.splits && r.splits.length > 0 ? `
                <div class="cert-stamps-group">
                  <div class="cert-stamps-title">// VERIFIKASI CAP POS &amp; CHECKPOINT RESMI</div>
                  <div class="cert-stamps-list">
                    ${r.splits.map((s, sIdx) => {
                      const cpCode = typeof formatCheckpointCode === 'function'
                        ? formatCheckpointCode(r.splits, sIdx, { padded: false })
                        : `CP ${sIdx + 1}`;
                      const cpName = String(s.checkpoint_name || 'Pos Kontrol').trim();
                      const stampLabel = cpCode.toLowerCase() === cpName.toLowerCase()
                        ? cpName
                        : `${cpCode} · ${cpName}`;
                      return `
                        <div class="cert-stamp-badge ${s.status === 'OVER_COT' ? 'over-cot' : ''}">
                          <div class="stamp-check">${s.status === 'OVER_COT' ? '!' : '&#10003;'}</div>
                          <div class="stamp-info">
                            <div class="stamp-name">${escapeHtml(stampLabel)}</div>
                            <div class="stamp-time">${escapeHtml(s.checkpoint_km ? s.checkpoint_km + ' KM · ' : '')}${escapeHtml(formatSplitArrivalWib(s.arrival_time))}</div>
                          </div>
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              ` : ''}

              <!-- Signatures & Official Circular Homologation Seal -->
              <div class="cert-footer-row">
                <div class="cert-signature-box">
                  <div class="cert-sign-title">TANGGAL PELAKSANAAN</div>
                  <div class="cert-sign-name">${escapeHtml(event.date)}</div>
                  <div class="cert-sign-sub">Official Timekeeping Ledger</div>
                </div>

                <div class="cert-verification-seal">
                  ${officialSealSvg}
                </div>

                <div class="cert-signature-box cert-signature-right">
                  <div class="cert-sign-title">RACE DIRECTOR &amp; HOMOLOGATION</div>
                  <div class="cert-sign-name">Komisioner Event Resmi</div>
                  <div class="cert-sign-sub">CycloPon Brevet Verification</div>
                </div>
              </div>

            </div>
          `;

          modal.style.display = 'flex';
        });
      });

      // ── Helper to render certificate to image Blob ──
      async function generateCertificateBlob() {
        await loadScript('/js/libs/html2canvas.min.js');
        if (typeof window.html2canvas !== 'function') {
          throw new Error('Modul html2canvas belum dimuat.');
        }
        if (document.fonts && document.fonts.ready) {
          try { await document.fonts.ready; } catch {}
        }

        const canvas = await window.html2canvas(certBody, {
          scale: 2,
          useCORS: true,
          allowTaint: true,
          backgroundColor: '#FAF9F6',
          scrollX: 0,
          scrollY: 0,
          windowWidth: 960,
          logging: false,
          onclone: (clonedDoc) => {
            const clonedCert = clonedDoc.getElementById('certificateBody');
            if (clonedCert) {
              clonedCert.style.width = '820px';
              clonedCert.style.maxWidth = 'none';
              clonedCert.style.margin = '0';
              clonedCert.style.boxShadow = 'none';
            }
          }
        });

        return new Promise((resolve, reject) => {
          canvas.toBlob(blob => {
            if (blob) resolve(blob);
            else reject(new Error('Gagal menghasilkan file gambar'));
          }, 'image/png', 1.0);
        });
      }

      // ── Simpan Gambar (PNG) Button ──
      const btnSaveImg = document.getElementById('btnSaveCertImg');
      if (btnSaveImg) {
        btnSaveImg.addEventListener('click', async () => {
          if (!currentRiderForCert) return;
          const origHtml = btnSaveImg.innerHTML;
          btnSaveImg.disabled = true;
          btnSaveImg.innerHTML = 'Menyiapkan PNG...';

          try {
            const blob = await generateCertificateBlob();
            const safeRiderName = (currentRiderForCert.name || 'Rider').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
            const safeEventName = (event.name || 'Event').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
            const fileName = `Sertifikat_${safeEventName}_BIB${currentRiderForCert.bib}_${safeRiderName}.png`;

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);

            showToast('✓ Sertifikat berhasil disimpan sebagai gambar PNG!', 'success');
          } catch (err) {
            console.error('Save certificate error:', err);
            showToast('Gagal menyimpan gambar: ' + err.message, 'error');
          } finally {
            btnSaveImg.disabled = false;
            btnSaveImg.innerHTML = origHtml;
          }
        });
      }

      // ── Bagikan (Medsos) Button ──
      const btnShare = document.getElementById('btnShareCert');
      if (btnShare) {
        btnShare.addEventListener('click', async () => {
          if (!currentRiderForCert) return;
          const origHtml = btnShare.innerHTML;
          btnShare.disabled = true;
          btnShare.innerHTML = 'Menyiapkan...';

          try {
            const blob = await generateCertificateBlob();
            const safeRiderName = (currentRiderForCert.name || 'Rider').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
            const safeEventName = (event.name || 'Event').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
            const fileName = `Sertifikat_${safeEventName}_BIB${currentRiderForCert.bib}_${safeRiderName}.png`;
            const file = new File([blob], fileName, { type: 'image/png' });

            const isFinisher = currentRiderForCert.status === 'FINISHER';
            const shareText = isFinisher
              ? `Resmi menyelesaikan ${event.name} (${currentRiderForCert.distance_km} km) dengan catatan waktu ${currentRiderForCert.elapsed_time}!\n#CycloPon #Finisher #BIB${currentRiderForCert.bib}`
              : `Menyelesaikan rute ${event.name} (${currentRiderForCert.distance_km} km)!\n#CycloPon #BIB${currentRiderForCert.bib}`;

            const shareData = {
              title: `Sertifikat Resmi: ${event.name}`,
              text: shareText
            };

            if (navigator.canShare && navigator.canShare({ files: [file] })) {
              await navigator.share({
                ...shareData,
                files: [file]
              });
              showToast('Berhasil membuka menu berbagi medsos!', 'success');
            } else if (navigator.share) {
              await navigator.share({
                ...shareData,
                url: window.location.href
              });
              showToast('Tautan berhasil dibagikan!', 'success');
            } else {
              // Direct download fallback
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = fileName;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              setTimeout(() => URL.revokeObjectURL(url), 1000);

              if (navigator.clipboard) {
                await navigator.clipboard.writeText(`${shareData.text}\n${window.location.href}`);
                showToast('Gambar diunduh & teks ucapan disalin ke clipboard!', 'success');
              } else {
                showToast('Gambar sertifikat berhasil diunduh!', 'success');
              }
            }
          } catch (err) {
            if (err.name !== 'AbortError') {
              console.error('Share certificate error:', err);
              showToast('Gagal membagikan: ' + err.message, 'error');
            }
          } finally {
            btnShare.disabled = false;
            btnShare.innerHTML = origHtml;
          }
        });
      }

      if (btnClose) {
        btnClose.addEventListener('click', () => {
          modal.style.display = 'none';
        });
      }

      // Close modal on click outside
      modal.addEventListener('click', e => {
        if (e.target === modal) modal.style.display = 'none';
      });

      if (btnPrint) {
        btnPrint.addEventListener('click', () => {
          window.print();
        });
      }
    }

    // Escape closes the certificate modal. Register once (not per render) and
    // clean up when the route unmounts.
    function handleResultsKeydown(e) {
      if (e.key !== 'Escape') return;
      const modal = document.getElementById('certModalOverlay');
      if (modal && modal.style.display === 'flex') modal.style.display = 'none';
    }
    document.addEventListener('keydown', handleResultsKeydown);
    if (typeof Router !== 'undefined' && typeof Router.onUnmount === 'function') {
      Router.onUnmount(() => document.removeEventListener('keydown', handleResultsKeydown));
    }

    renderView();

  } catch (err) {
    app.innerHTML = `
      <div class="results-container" style="text-align:center;padding:80px 20px">
        <h2 style="font-size:20px;font-weight:900;letter-spacing:-0.02em;margin-bottom:8px">Gagal Memuat Hasil Event</h2>
        <p style="color:var(--text-secondary);margin-bottom:24px">${err.message}</p>
        <a href="/" data-link class="btn btn-outline">← Kembali ke Beranda</a>
      </div>
    `;
  }
}
