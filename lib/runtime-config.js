const { isWeakSessionSecret } = require('./admin-auth');

const ADMIN_PASSWORD_PLACEHOLDER = 'ganti_dengan_password_admin_yang_sangat_kuat';

function validateProductionConfig(env = process.env) {
  const errors = [];
  const warnings = [];

  const sessionSecret = env.SESSION_SECRET == null ? '' : String(env.SESSION_SECRET).trim();
  if (sessionSecret.length < 32 || isWeakSessionSecret(sessionSecret)) {
    errors.push('SESSION_SECRET wajib diisi dengan nilai acak kuat (min 32 karakter) di production.');
  }
  const adminPassword = env.ADMIN_PASSWORD == null ? '' : String(env.ADMIN_PASSWORD).trim();
  if (!adminPassword || adminPassword === ADMIN_PASSWORD_PLACEHOLDER) {
    errors.push('ADMIN_PASSWORD wajib diisi dan bukan placeholder di production.');
  }
  const traccarPass = env.TRACCAR_PASS == null ? '' : String(env.TRACCAR_PASS).trim();
  if (!traccarPass || traccarPass === 'admin' || traccarPass === 'changeme') {
    warnings.push('TRACCAR_PASS masih kosong/default; ganti kredensial Traccar sebelum event.');
  }

  return { errors, warnings };
}

module.exports = { validateProductionConfig };
