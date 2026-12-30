function checkDatabase(db) {
  try {
    db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get();
    db.prepare('SELECT 1 FROM events LIMIT 1').get();
    return true;
  } catch {
    return false;
  }
}

module.exports = { checkDatabase };
