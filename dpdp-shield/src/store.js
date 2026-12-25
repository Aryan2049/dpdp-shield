'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const os = require('os');

// On Vercel the project folder is read-only. Use the temp folder there.
const DEFAULT_DB_PATH =
  process.env.DB_PATH ||
  (process.env.VERCEL
    ? path.join(os.tmpdir(), 'dpdp.db')
    : path.join(__dirname, '..', 'data', 'dpdp.db'));

function createStore(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS consent_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      consent INTEGER NOT NULL,
      purpose TEXT NOT NULL,
      pii_types TEXT NOT NULL,
      blocked INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Plain in-memory object for per-user / per-request token mappings.
  // userId -> Array of mapping objects (kept so erasure can wipe them).
  const memoryMappings = {};

  function saveMapping(userId, mapping) {
    if (!userId) return;
    if (!memoryMappings[userId]) memoryMappings[userId] = [];
    memoryMappings[userId].push(mapping);
  }

  function getMappings(userId) {
    return memoryMappings[userId] || [];
  }

  function logConsent({ userId, consent, purpose, piiTypes = [], blocked = false, timestamp }) {
    const createdAt = timestamp || new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO consent_logs (user_id, consent, purpose, pii_types, blocked, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
      String(userId),
      consent ? 1 : 0,
      String(purpose || 'unspecified'),
      JSON.stringify(piiTypes),
      blocked ? 1 : 0,
      createdAt
    );
    return {
      id: Number(result.lastInsertRowid),
      userId: String(userId),
      consent: Boolean(consent),
      purpose: String(purpose || 'unspecified'),
      piiTypes,
      blocked: Boolean(blocked),
      createdAt,
    };
  }

  function listLogs({ userId, limit = 100 } = {}) {
    let rows;
    if (userId) {
      rows = db
        .prepare('SELECT * FROM consent_logs WHERE user_id = ? ORDER BY id DESC LIMIT ?')
        .all(String(userId), limit);
    } else {
      rows = db
        .prepare('SELECT * FROM consent_logs ORDER BY id DESC LIMIT ?')
        .all(limit);
    }
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      consent: Boolean(r.consent),
      purpose: r.purpose,
      piiTypes: JSON.parse(r.pii_types),
      blocked: Boolean(r.blocked),
      createdAt: r.created_at,
    }));
  }

  function eraseUser(userId) {
    const uid = String(userId);
    const info = db.prepare('DELETE FROM consent_logs WHERE user_id = ?').run(uid);
    const mappingsCleared = memoryMappings[uid] ? memoryMappings[uid].length : 0;
    delete memoryMappings[uid];
    return {
      userId: uid,
      deletedLogs: Number(info.changes),
      clearedMappings: mappingsCleared,
    };
  }

  function close() {
    db.close();
  }

  return {
    logConsent,
    listLogs,
    saveMapping,
    getMappings,
    eraseUser,
    close,
  };
}

module.exports = { createStore };
