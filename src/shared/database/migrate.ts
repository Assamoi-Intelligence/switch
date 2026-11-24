import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";

const MIGRATION_LOCK_ID = 727001;

export async function runMigrations(pool: Pool, dir = join(process.cwd(), 'migrations')) {
    const client = await pool.connect();
    try {
        await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                name TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
        const { rows } = await client.query<{name: string}>("SELECT name FROM schema_migrations");
        const applied = new Set(rows.map(r => r.name));
        const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
        for (const file of files) {
            if (applied.has(file)) continue;
            await client.query('BEGIN');
            try {
                await client.query(readFileSync(join(dir, file), 'utf8'));
                await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            }
        }
    } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]);
        client.release();
    }
}