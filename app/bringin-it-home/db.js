// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

"use strict";

const fs = require("fs");
const path = require("path");

function normalizeRow(row) {
  if (!row || typeof row !== "object") {
    return row;
  }
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Uint8Array && !Buffer.isBuffer(value)
      ? Buffer.from(value)
      : value;
  }
  return out;
}

function openWithNodeSqlite(dbPath) {
  // eslint-disable-next-line global-require
  const { DatabaseSync } = require("node:sqlite");
  const raw = new DatabaseSync(dbPath);
  let isOpen = true;
  let txDepth = 0;

  const adapter = {
    get open() {
      return isOpen;
    },
    pragma(statement) {
      raw.exec(`PRAGMA ${statement}`);
    },
    exec(sql) {
      return raw.exec(sql);
    },
    prepare(sql) {
      const stmt = raw.prepare(sql);
      return {
        get(...params) {
          return normalizeRow(stmt.get(...params));
        },
        all(...params) {
          return stmt.all(...params).map(normalizeRow);
        },
        run(...params) {
          const res = stmt.run(...params);
          return {
            changes: Number(res.changes),
            lastInsertRowid: Number(res.lastInsertRowid)
          };
        }
      };
    },
    transaction(fn) {
      const execute = (mode, args) => {
        const depth = txDepth;
        const savepoint = `sp_${depth}`;
        if (depth === 0) {
          raw.exec(mode ? `BEGIN ${mode}` : "BEGIN");
        } else {
          raw.exec(`SAVEPOINT ${savepoint}`);
        }
        txDepth += 1;
        try {
          const result = fn(...args);
          txDepth -= 1;
          if (depth === 0) {
            raw.exec("COMMIT");
          } else {
            raw.exec(`RELEASE SAVEPOINT ${savepoint}`);
          }
          return result;
        } catch (error) {
          txDepth -= 1;
          if (depth === 0) {
            raw.exec("ROLLBACK");
          } else {
            raw.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            raw.exec(`RELEASE SAVEPOINT ${savepoint}`);
          }
          throw error;
        }
      };
      const wrapped = (...args) => execute("", args);
      wrapped.deferred = (...args) => execute("DEFERRED", args);
      wrapped.immediate = (...args) => execute("IMMEDIATE", args);
      wrapped.exclusive = (...args) => execute("EXCLUSIVE", args);
      return wrapped;
    },
    close() {
      if (isOpen) {
        raw.close();
        isOpen = false;
      }
    }
  };

  return adapter;
}

function openSqliteDatabase(dbPath) {
  try {
    // eslint-disable-next-line global-require
    const BetterSqlite3 = require("better-sqlite3");
    return new BetterSqlite3(dbPath);
  } catch (error) {
    if (error && error.code === "MODULE_NOT_FOUND") {
      return openWithNodeSqlite(dbPath);
    }
    throw error;
  }
}

function ensureDirectory(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function createDatabase(dbPath = ":memory:") {
  if (dbPath !== ":memory:") {
    ensureDirectory(dbPath);
  }
  const db = openSqliteDatabase(dbPath);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      artist_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS listen_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      track_id INTEGER NOT NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      rewarded INTEGER NOT NULL DEFAULT 0,
      reward_idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS listen_heartbeats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listen_session_id INTEGER NOT NULL,
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (listen_session_id) REFERENCES listen_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      caption TEXT NOT NULL,
      image_hash TEXT NOT NULL UNIQUE,
      image_data BLOB NOT NULL,
      mime_type TEXT NOT NULL,
      metadata_stripped INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS image_hashes (
      image_hash TEXT PRIMARY KEY,
      post_id INTEGER NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS token_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      reason TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS partners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK(kind IN ('ai','api')),
      description TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','suspended')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS partner_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER NOT NULL,
      key_hash TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS partner_scopes (
      partner_id INTEGER NOT NULL,
      scope TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (partner_id, scope),
      FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS partner_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER,
      partner_key_id INTEGER,
      route TEXT NOT NULL,
      scope TEXT,
      outcome TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE SET NULL,
      FOREIGN KEY (partner_key_id) REFERENCES partner_keys(id) ON DELETE SET NULL
    );
  `);

  return db;
}

module.exports = { createDatabase };
