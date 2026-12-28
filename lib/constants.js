/**
 * CycloPon Application Constants & Enums
 */

const RIDER_COLORS = [
  '#00E5FF', '#FF6B35', '#3FB950', '#F78166', '#D2A8FF',
  '#FFA657', '#79C0FF', '#56D364', '#FF7B72', '#E3B341',
  '#58A6FF', '#BC8CFF', '#FFB86C', '#50FA7B', '#FF79C6'
];

const ROLE_COLORS = {
  sweeper:  '#F97316', // Vibrant Sweeper Orange
  marshall: '#3B82F6', // Marshall Blue
  medic:    '#EF4444', // Emergency Medic Red
  media:    '#0D9488'  // Media / Documentation Teal
};

function determineColorForRole(role, existingCount = 0) {
  const cleanRole = String(role || '').toLowerCase();
  if (ROLE_COLORS[cleanRole]) {
    return ROLE_COLORS[cleanRole];
  }
  return RIDER_COLORS[existingCount % RIDER_COLORS.length];
}

/**
 * Build public Traccar Client / OsmAnd configuration for a rider.
 * Uses composite deviceIdentifier `{eventId}-{bib3Digit}` to prevent cross-event collisions.
 */
function getPublicTraccarConfig(req, rider) {
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(':')[0];
  const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const publicHost = process.env.TRACCAR_PUBLIC_HOST || process.env.DOMAIN || hostHeader;

  const rawBib = rider.traccar_device_id ? String(rider.traccar_device_id) : String(rider.bib || '001');
  const bib3Digit = (/^\d+$/.test(rawBib) && rawBib.length < 3) ? rawBib.padStart(3, '0') : rawBib;
  const compositeId = rider.traccar_device_id ? String(rider.traccar_device_id) : `${rider.event_id}-${bib3Digit}`;

  return {
    serverUrl:        `${proto}://${publicHost}`,
    osmandUrl:        `${proto}://${publicHost}/api/osmand?event_id=${rider.event_id}`,
    osmandPort:       Number(process.env.TRACCAR_OSMAND_PORT || 5055),
    deviceIdentifier: compositeId,
    interval:         45,
  };
}

module.exports = {
  RIDER_COLORS,
  ROLE_COLORS,
  determineColorForRole,
  getPublicTraccarConfig
};

