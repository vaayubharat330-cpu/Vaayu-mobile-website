'use strict';

// Converts the VAAYU database to UTF8 when it was created with another encoding (for example WIN1252
// on a Windows laptop). A non-UTF8 database cannot store ₹, Telugu, Hindi or emoji, and one rejected
// save blocks every later save. The old database is kept, renamed, as a backup; if any step fails the
// new database is dropped and the old one gets its name back.
//
// Run with the VAAYU server stopped:  npm run db:utf8
// Needs DATABASE_ADMIN_URL (or a DATABASE_URL for a role that can create databases).
require('dotenv').config();
const { Client } = require('pg');

const CHUNK = 1000;
const ident = (name) => `"${String(name).replace(/"/g, '""')}"`;

function urlFor(base, dbName) {
  const url = new URL(base);
  url.pathname = `/${dbName}`;
  return url.toString();
}

async function connect(connectionString) {
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

async function aclGrants(client, sql) {
  const { rows } = await client.query(sql);
  return rows.filter((r) => r.grantee !== r.owner);
}

async function convert({ log = console.log } = {}) {
  const base = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_ADMIN_URL or DATABASE_URL must be set.');
  const target = decodeURIComponent(new URL(base).pathname.replace(/^\//, ''));
  if (!/^[A-Za-z0-9_]+$/.test(target)) throw new Error(`Unexpected database name: ${target}`);

  const admin = await connect(urlFor(base, 'postgres'));
  try {
    const { rows: [db] } = await admin.query(
      "SELECT pg_encoding_to_char(encoding) AS enc, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1", [target]);
    if (!db) throw new Error(`Database ${target} does not exist.`);
    if (db.enc === 'UTF8') { log(`[utf8] ${target} is already UTF8. Nothing to do.`); return { converted: false }; }
    log(`[utf8] ${target} uses ${db.enc}; converting to UTF8.`);

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    let backup = `${target}_${db.enc.toLowerCase()}_backup_${stamp}`;
    const taken = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [backup]);
    if (taken.rowCount) backup = `${backup}_${Date.now()}`;

    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [target]);
    await admin.query(`ALTER DATABASE ${ident(target)} RENAME TO ${ident(backup)}`);
    await admin.query(`CREATE DATABASE ${ident(target)} WITH ENCODING 'UTF8' TEMPLATE template0 OWNER ${ident(db.owner)}`);
    log(`[utf8] Old database kept as ${backup}; created a new UTF8 ${target}.`);

    try {
      await copyAll({ base, from: backup, to: target, owner: db.owner, log });
    } catch (error) {
      log(`[utf8] Conversion failed (${error.message}); restoring the old database.`);
      await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [target]);
      await admin.query(`DROP DATABASE IF EXISTS ${ident(target)}`);
      await admin.query(`ALTER DATABASE ${ident(backup)} RENAME TO ${ident(target)}`);
      throw error;
    }
    log(`[utf8] Done. ${target} is UTF8. The old copy ${backup} can be dropped once you are happy.`);
    return { converted: true, backup };
  } finally {
    await admin.end();
  }
}

async function copyAll({ base, from, to, owner, log }) {
  // 1. Same schema as a fresh install: the record table plus every ledger migration.
  const { PgRecordStore } = require('./pgRecordStore');
  const store = new PgRecordStore(urlFor(base, to));
  await store.init();
  await store.close();
  const { runMigrations } = require('./runLedgerMigrations');
  await runMigrations();

  const src = await connect(urlFor(base, from));
  const dst = await connect(urlFor(base, to));
  try {
    const listTables = "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename";
    const oldTables = (await src.query(listTables)).rows.map((r) => r.tablename);
    const newTables = new Set((await dst.query(listTables)).rows.map((r) => r.tablename));
    const missing = oldTables.filter((t) => !newTables.has(t));
    if (missing.length) throw new Error(`Tables not created by the schema scripts: ${missing.join(', ')}`);

    // 2. Data. Foreign keys and triggers are off for this session so tables can load in any order.
    await dst.query('BEGIN');
    await dst.query('SET LOCAL session_replication_role = replica');
    if (newTables.size) await dst.query(`TRUNCATE ${[...newTables].map(ident).join(', ')}`);
    for (const table of oldTables) {
      const { rows: [{ n }] } = await src.query(`SELECT count(*)::int AS n FROM ${ident(table)}`);
      for (let offset = 0; offset < n; offset += CHUNK) {
        const { rows: [{ batch }] } = await src.query(
          `SELECT coalesce(json_agg(t), '[]'::json) AS batch FROM (SELECT * FROM ${ident(table)} ORDER BY 1 OFFSET $1 LIMIT $2) t`, [offset, CHUNK]);
        const oldCols = Object.keys(batch[0] || {});
        if (!oldCols.length) continue;
        const cols = oldCols.map(ident).join(', ');
        await dst.query(
          `INSERT INTO ${ident(table)} (${cols}) OVERRIDING SYSTEM VALUE SELECT ${cols} FROM json_populate_recordset(NULL::${ident(table)}, $1::json)`,
          [JSON.stringify(batch)]);
      }
      const { rows: [{ m }] } = await dst.query(`SELECT count(*)::int AS m FROM ${ident(table)}`);
      if (m !== n) throw new Error(`${table}: copied ${m} of ${n} rows`);
      log(`[utf8]   ${table}: ${n} rows`);
    }

    // 3. Sequences continue where they were.
    const seqs = (await src.query("SELECT sequencename, last_value FROM pg_sequences WHERE schemaname = 'public'")).rows;
    for (const s of seqs) {
      if (s.last_value === null) continue;
      await dst.query('SELECT setval($1::regclass, $2, true)', [ident(s.sequencename), s.last_value]);
    }
    await dst.query('COMMIT');

    // 4. Same owners and privileges as before (for example the limited app role).
    const tableOwners = (await src.query("SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public'")).rows;
    for (const t of tableOwners) {
      if (t.tableowner !== owner) await dst.query(`ALTER TABLE ${ident(t.tablename)} OWNER TO ${ident(t.tableowner)}`);
    }
    const relGrants = await aclGrants(src, `
      SELECT c.relname, c.relkind, pg_get_userbyid(c.relowner) AS owner,
             CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type
      FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'S', 'v', 'p')`);
    for (const g of relGrants) {
      const kind = g.relkind === 'S' ? 'SEQUENCE' : 'TABLE';
      const who = g.grantee === 'PUBLIC' ? 'PUBLIC' : ident(g.grantee);
      await dst.query(`GRANT ${g.privilege_type} ON ${kind} ${ident(g.relname)} TO ${who}`);
    }
    const nsGrants = await aclGrants(src, `
      SELECT pg_get_userbyid(n.nspowner) AS owner,
             CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type
      FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a WHERE n.nspname = 'public'`);
    for (const g of nsGrants) {
      await dst.query(`GRANT ${g.privilege_type} ON SCHEMA public TO ${g.grantee === 'PUBLIC' ? 'PUBLIC' : ident(g.grantee)}`);
    }
    const dbGrants = await aclGrants(src, `
      SELECT pg_get_userbyid(d.datdba) AS owner,
             CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type
      FROM pg_database d CROSS JOIN LATERAL aclexplode(d.datacl) a WHERE d.datname = current_database()`);
    for (const g of dbGrants) {
      await dst.query(`GRANT ${g.privilege_type} ON DATABASE ${ident(to)} TO ${g.grantee === 'PUBLIC' ? 'PUBLIC' : ident(g.grantee)}`);
    }
    log(`[utf8] Copied ${oldTables.length} tables, ${seqs.length} sequences and ${relGrants.length + nsGrants.length + dbGrants.length} grants.`);
  } catch (error) {
    await dst.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await src.end();
    await dst.end();
  }
}

if (require.main === module) {
  convert().then(() => process.exit(0)).catch((error) => { console.error('[utf8] Failed:', error.message); process.exit(1); });
}

module.exports = { convert };
