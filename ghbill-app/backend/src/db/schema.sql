CREATE TABLE IF NOT EXISTS users (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  email                 TEXT    UNIQUE NOT NULL,
  password_hash         TEXT    NOT NULL,
  eth_address           TEXT    UNIQUE NOT NULL,
  encrypted_private_key TEXT    NOT NULL,
  kyc_tier              INTEGER DEFAULT 0,   -- 0=unverified, 1=basic, 2=enhanced
  is_admin              INTEGER DEFAULT 0,
  created_at            TEXT    DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id),
  type         TEXT    NOT NULL,   -- 'buy' | 'redeem' | 'early_redeem' | 'settle'
  contract     TEXT    NOT NULL,   -- 'GHBILL-91' | 'GHBILL-182' | 'GHBILL-364'
  issuance_id  INTEGER,
  amount_units TEXT    NOT NULL,   -- bigint as string (Lamport units)
  tx_hash      TEXT,
  status       TEXT    DEFAULT 'pending',
  created_at   TEXT    DEFAULT (datetime('now'))
);
