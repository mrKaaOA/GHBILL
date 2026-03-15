import Database from "better-sqlite3";
import fs from "fs";
import path from "path";

const dbPath = process.env.DATABASE_PATH ?? "./data/ghbill.db";

// Ensure the data directory exists
const dir = path.dirname(dbPath);
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

const db = new Database(dbPath);

// Enable WAL mode for better concurrent read performance
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Run schema migrations on startup
const schema = fs.readFileSync(
  path.join(__dirname, "schema.sql"),
  "utf-8"
);
db.exec(schema);

export default db;
