/**
 * Pure display helpers for the live map page.
 * Loaded before /js/pages/live-map.js; exposed via window.LiveMapHelpers.
 */
(function () {
  'use strict';

  function getGradeColor(gradePct) {
    // ── Earthy Sage Palette Gradient: sage → amber → rust ──
    if (gradePct >= 8) {
    return {
      stroke: '#B85C2B',          // Deep Rust - steep climb
      fill: 'rgba(184, 92, 43, 0.38)',
      badgeBg: 'rgba(184, 92, 43, 0.22)',
      badgeColor: '#C27438'
    };
    }
    if (gradePct >= 4) {
    return {
      stroke: '#C27438',          // Amber Sand - moderate
      fill: 'rgba(194, 116, 56, 0.32)',
      badgeBg: 'rgba(194, 116, 56, 0.22)',
      badgeColor: '#D1A980'
    };
    }
    return {
    stroke: '#2B4E30',            // Deep Sage - gentle / flat
    fill: 'rgba(43, 78, 48, 0.28)',
    badgeBg: 'rgba(43, 78, 48, 0.18)',
    badgeColor: '#748873'
    };
    }

  function findNearestPointByDist(pts, targetKm) {
    if (!pts || !pts.length) return null;
    let low = 0;
    let high = pts.length - 1;
    while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (pts[mid].distKm < targetKm) low = mid + 1;
    else high = mid - 1;
    }
    const idx = Math.min(pts.length - 1, Math.max(0, low));
    return pts[idx];
    }

  function cotDivIcon() {
    return L.divIcon({
    className: '',
    html: `<div style="width:34px;height:34px;border-radius:50%;background:#DC2626;border:2.5px solid #FFF;box-shadow:0 3px 12px rgba(220,38,38,0.5);display:flex;align-items:center;justify-content:center;font-family:ui-monospace,monospace;font-size:10px;font-weight:900;color:#FFF;letter-spacing:0.03em">COT</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
    });
    }

  function cotStatusLabel(status) {
    return { MOVING: 'BERGERAK', NOT_STARTED: 'BELUM MULAI', FINISHED: 'SELESAI', DISABLED: 'NONAKTIF' }[status] || status || '-';
    }

  function getRiderShortName(name) {
    if (!name) return '';
    const clean = String(name).trim();
    const parts = clean.split(/[\s-]+/);
    let chosen = parts[0] || clean;
    chosen = chosen.replace(/[^a-zA-Z0-9\.]/g, '');
    if (!chosen) chosen = clean.substring(0, 8);
    if (chosen.length > 9) {
    return chosen.substring(0, 9) + '…';
    }
    return chosen;
    }

  function computeMarkerGlideDuration(prevFixTimeMs, nextFixTimeMs) {
    if (!Number.isFinite(prevFixTimeMs) || !Number.isFinite(nextFixTimeMs)) return null;
    const dt = nextFixTimeMs - prevFixTimeMs;
    if (dt <= 0 || dt > 90000) return null;
    return Math.max(1000, Math.min(90000, dt));
  }

  function getRiderMarkerMeta(rider) {
    const role = (rider.role || 'rider').toLowerCase();
    const displayName = rider.name ? String(rider.name).trim() : '';

    if (role === 'sweeper') {
    const hasWord = displayName.toLowerCase().includes('sweep');
    const label = hasWord ? displayName : (displayName ? `Sweeper ${displayName}` : 'Sweeper');
    const color = rider.color || '#F97316';
    return { label, roleLabel: 'SWEEPER', nameLabel: displayName, color, isRole: true };
    }
    if (role === 'marshall') {
    const hasWord = displayName.toLowerCase().includes('marshal');
    const label = hasWord ? displayName : (displayName ? `Marshall ${displayName}` : 'Marshall');
    const color = rider.color || '#3B82F6';
    return { label, roleLabel: 'MARSHALL', nameLabel: displayName, color, isRole: true };
    }
    if (role === 'medic') {
    const hasWord = displayName.toLowerCase().includes('med');
    const label = hasWord ? displayName : (displayName ? `Medis ${displayName}` : 'Medis');
    const color = rider.color || '#EF4444';
    return { label, roleLabel: 'MEDIS', nameLabel: displayName, color, isRole: true };
    }
    if (role === 'media') {
    const hasWord = displayName.toLowerCase().includes('media');
    const label = hasWord ? displayName : (displayName ? `Media ${displayName}` : 'Media');
    const color = rider.color || '#0D9488';
    return { label, roleLabel: 'MEDIA', nameLabel: displayName, color, isRole: true };
    }

    // Default: Participant / Rider
    const bibStr = rider.bib ? `#${rider.bib}` : '';
    let label = bibStr;
    if (displayName) {
    label = bibStr ? `${bibStr} ${displayName}` : displayName;
    } else if (!label) {
    label = 'Rider';
    }
    const color = rider.color || '#FFE600';
    return { label, roleLabel: '', nameLabel: displayName, color, isRole: false };
    }

  function createRiderIcon(rider, isOffRoute, status = null, isCotDnf = false) {
    const meta = getRiderMarkerMeta(rider || {});
    const role = String((rider && rider.role) || 'rider').toLowerCase();
    const roleTintByRole = {
      sweeper: '#FDBA74',
      marshall: '#93C5FD',
      medic: '#FCA5A5',
      media: '#5EEAD4'
    };
    const roleTint = roleTintByRole[role] || '#F8FAFC';
    const hasRoleAndName = Boolean(meta.isRole && meta.roleLabel && meta.nameLabel);
    const statusTop = '-48px';
    const isOffline = status && (status.isSignalLost || status.text === 'Offline' || status.text === 'Blank Spot');
    const isIdle = status && (status.isStopped || status.text === 'Idle' || status.text === 'Diam' || status.text === 'Istirahat / Diam');

    // Riders overtaken by Virtual COT turn muted gray with a DNF badge until they catch back up
    const baseColor = isCotDnf ? '#64748B' : (isOffRoute ? '#EF4444' : (isOffline ? '#94A3B8' : meta.color));
    const markerOpacity = isCotDnf ? '0.88' : (isOffline ? '0.92' : (isIdle ? '0.95' : '1.0'));
    const markerFilter = isCotDnf ? 'grayscale(65%)' : (isOffline ? 'none' : 'none');

    let statusTag = '';
    if (isCotDnf) {
    statusTag = `<div style="
        position:absolute;top:${statusTop};left:50%;transform:translateX(-50%);
        background:#475569;color:#F8FAFC;font-size:8.5px;font-weight:900;
        padding:2px 7px;border-radius:100px;white-space:nowrap;
        border:1.5px solid #E2E8F0;
        box-shadow:0 2px 8px rgba(15,23,42,0.45);
        pointer-events:none;z-index:15;
        letter-spacing:0.04em;
      ">DNF</div>`;
    } else if (isOffRoute) {
    statusTag = `<div style="
        position:absolute;top:${statusTop};left:50%;transform:translateX(-50%);
        background:#B91C1C;color:#FFFFFF;font-size:10px;font-weight:900;
        padding:2px 7px;border-radius:100px;white-space:nowrap;
        border:1.5px solid rgba(255,255,255,0.35);
        box-shadow:0 2px 8px rgba(185,28,28,0.55);
        pointer-events:none;z-index:10;
      ">NYASAR</div>`;
    } else if (isOffline) {
    statusTag = `<div style="
        position:absolute;top:${statusTop};left:50%;transform:translateX(-50%);
        background:rgba(71,85,105,0.92);color:#F1F5F9;font-size:8px;font-weight:800;
        padding:1px 6px;border-radius:100px;white-space:nowrap;
        border:1px solid rgba(255,255,255,0.25);
        box-shadow:0 2px 6px rgba(0,0,0,0.3);
        pointer-events:none;z-index:10;
      ">${(status && status.badge) || 'BLANK SPOT'}</div>`;
    } else if (isIdle) {
    statusTag = `<div style="
        position:absolute;top:${statusTop};left:50%;transform:translateX(-50%);
        background:rgba(217,119,6,0.92);color:#FFFFFF;font-size:8px;font-weight:800;
        padding:1px 6px;border-radius:100px;white-space:nowrap;
        box-shadow:0 2px 6px rgba(217,119,6,0.4);
        pointer-events:none;z-index:10;
      ">${(status && status.badge) || 'DIAM'}</div>`;
    }

    const labelInnerHtml = hasRoleAndName
    ? `<div style="display:inline-flex;align-items:center;gap:5px;max-width:190px;white-space:nowrap;overflow:hidden"><span style="font-size:9px;font-weight:900;letter-spacing:0.05em;color:${roleTint};line-height:1.1;flex-shrink:0">${escapeHtml(meta.roleLabel)}</span><span style="color:#94A3B8;font-weight:700;flex-shrink:0">|</span><span style="font-size:11px;font-weight:800;line-height:1.2;color:#F8FAFC;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(meta.nameLabel)}</span></div>`
    : escapeHtml(meta.label);

    return L.divIcon({
    html: `
      <div class="rider-marker-glide" style="position:relative;width:20px;height:20px"${isCotDnf ? ' title="DNF · Tertinggal COT Virtual"' : ''}>
        <div style="width:20px;height:20px;opacity:${markerOpacity};filter:${markerFilter}">
          <div style="
            width:14px;height:14px;border-radius:50%;
            background:${baseColor};
            border:2.5px solid rgba(255,255,255,0.95);
            box-shadow:0 0 10px ${baseColor}80,0 2px 5px rgba(0,0,0,0.6);
            position:absolute;top:3px;left:3px;
          "></div>
          <div style="
            position:absolute;bottom:22px;left:50%;transform:translateX(-50%);
            background:rgba(13,17,23,0.94);
            color:#F8FAFC;font-size:10px;font-weight:800;
            padding:${hasRoleAndName ? '2px 8px' : '2px 7px'};border-radius:100px;white-space:nowrap;
            border:1px solid ${isOffRoute ? 'rgba(248,113,113,0.9)' : 'rgba(255,255,255,0.22)'};
            box-shadow:0 2px 8px rgba(0,0,0,0.4);
            letter-spacing:0.02em;
            text-align:center;
            pointer-events:none;
          ">${labelInnerHtml}</div>
        </div>
        ${statusTag}
      </div>
    `,
    className: 'rider-marker-pin', iconSize: [20, 20], iconAnchor: [10, 10]
    });
    }

    // ── Helper: Format Time Ago & Status ──
  function formatTimeAgo(timestamp) {
    if (!timestamp) return 'Belum ada data';
    const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000));
    if (elapsedSec < 15) return 'Baru saja';
    if (elapsedSec < 60) return `${elapsedSec} dtk lalu`;
    const min = Math.floor(elapsedSec / 60);
    if (min < 60) return `${min} mnt lalu`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} jam lalu`;
    const days = Math.floor(hr / 24);
    return `${days} hari lalu`;
    }

  function getRiderStatus(timestamp, isIdle = null) {
    if (typeof resolveRiderStatus === 'function') {
    return resolveRiderStatus(timestamp, isIdle);
    }
    if (!timestamp) return { key: 'offline', text: 'Offline', badge: 'OFFLINE', color: '#94A3B8', dot: '●', isMoving: false, isStopped: false, isSignalLost: true };
    const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000));
    const wasIdle = Number(isIdle) === 1;
    if (elapsedSec <= 90) return wasIdle
    ? { key: 'stopped', text: 'Diam', badge: 'DIAM', color: '#D97706', dot: '●', isMoving: false, isStopped: true, isSignalLost: false }
    : { key: 'online', text: 'Online', badge: '', color: '#10B981', dot: '●', isMoving: true, isStopped: false, isSignalLost: false };
    if (elapsedSec <= 300) return { key: 'stopped', text: 'Diam', badge: 'DIAM', color: '#D97706', dot: '●', isMoving: false, isStopped: true, isSignalLost: false };
    if (wasIdle && elapsedSec <= 1800) return { key: 'stopped', text: 'Istirahat / Diam', badge: 'DIAM', color: '#D97706', dot: '●', isMoving: false, isStopped: true, isSignalLost: false };
    return wasIdle
    ? { key: 'offline', text: 'Offline', badge: 'OFFLINE', color: '#94A3B8', dot: '●', isMoving: false, isStopped: false, isSignalLost: true }
    : { key: 'blank_spot', text: 'Blank Spot', badge: 'BLANK SPOT', color: '#94A3B8', dot: '●', isMoving: false, isStopped: false, isSignalLost: true };
    }

  window.LiveMapHelpers = {
    getRiderShortName,
    computeMarkerGlideDuration,
    getRiderMarkerMeta,
    createRiderIcon,
    formatTimeAgo,
    getRiderStatus,
    cotDivIcon,
    cotStatusLabel,
    getGradeColor,
    findNearestPointByDist
  };
  })();
