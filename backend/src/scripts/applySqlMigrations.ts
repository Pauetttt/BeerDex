import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { env } from '../config/env';
import { generateInviteCode } from '../utils/inviteCodes';

async function runNeonHttpQuery<T = Record<string, unknown>>(
  connectionString: string,
  query: string,
  params: unknown[] = []
): Promise<{ rows: T[] }> {
  const host = new URL(connectionString).hostname;
  const res = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': connectionString,
    },
    body: JSON.stringify({ query, params }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Neon HTTPS /sql HTTP ${res.status}: ${errText || res.statusText}`);
  }

  const data = (await res.json()) as { rows?: T[] };
  return { rows: Array.isArray(data.rows) ? data.rows : [] };
}

function splitSqlStatements(sqlContent: string): string[] {
  return sqlContent
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--'));
}

async function main(): Promise<void> {
  const url = env.databaseUrl;
  if (!url) {
    throw new Error('Falta DATABASE_URL para aplicar migraciones SQL.');
  }

  const parsedHost = new URL(url).hostname;
  const isNeonHost = parsedHost.endsWith('.neon.tech');

  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 4000,
    ssl:
      url.includes('localhost') || url.includes('127.0.0.1')
        ? undefined
        : { rejectUnauthorized: false },
  });

  let useHttpFallback = false;
  let probeTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_, reject) => {
        probeTimer = setTimeout(() => reject(new Error('PG_TCP_TIMEOUT')), 3000);
      }),
    ]);
  } catch (err) {
    if (!isNeonHost) {
      throw err;
    }
    useHttpFallback = true;
    console.log(
      '[DB Migrate] TCP :5432 no accesible, usando Neon Serverless HTTPS /sql (puerto 443).'
    );
  } finally {
    if (probeTimer) clearTimeout(probeTimer);
  }

  const queryDb = async <T = Record<string, unknown>>(
    query: string,
    params: unknown[] = []
  ): Promise<{ rows: T[] }> => {
    if (useHttpFallback) {
      return runNeonHttpQuery<T>(url, query, params);
    }
    const res = await pool.query(query, params);
    return { rows: res.rows as T[] };
  };

  try {
    const migrationsDir = path.resolve(__dirname, '../../drizzle');
    const sqlFiles = [
      '0008_fase4_expansions.sql',
      '0009_anticheat_hardening.sql',
      '0010_email_verification.sql',
      '0011_legal_and_feed.sql',
      '0012_social_feed_interactions.sql',
    ].filter((f) => fs.existsSync(path.join(migrationsDir, f)));

    for (const file of sqlFiles) {
      const content = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const statements = splitSqlStatements(content);
      for (const stmt of statements) {
        await queryDb(stmt);
      }
      console.log(
        `[DB Migrate] Aplicada migración ${file} (${statements.length} sentencias)`
      );
    }

    // Backfill de códigos de invitación únicos para usuarios y tabernas existentes
    const usersWithoutCode = await queryDb<{ id: string }>(
      `SELECT id FROM users WHERE friend_invite_code IS NULL`
    );
    for (const u of usersWithoutCode.rows) {
      let updated = false;
      for (let attempt = 0; attempt < 5 && !updated; attempt += 1) {
        try {
          const code = generateInviteCode(8);
          await queryDb(`UPDATE users SET friend_invite_code = $1 WHERE id = $2`, [code, u.id]);
          updated = true;
        } catch {
          // reintentar si colisiona
        }
      }
    }

    const tabernasWithoutCode = await queryDb<{ id: string }>(
      `SELECT id FROM tabernas WHERE invite_code IS NULL`
    );
    for (const t of tabernasWithoutCode.rows) {
      let updated = false;
      for (let attempt = 0; attempt < 5 && !updated; attempt += 1) {
        try {
          const code = generateInviteCode(8);
          await queryDb(`UPDATE tabernas SET invite_code = $1 WHERE id = $2`, [code, t.id]);
          updated = true;
        } catch {
          // reintentar si colisiona
        }
      }
    }

    // Asegurar admin inicial para Pauett si existe
    await queryDb(
      `UPDATE users SET is_admin = true WHERE lower(username) = 'pauett' AND is_admin = false`
    );

    console.log(
      `[DB Migrate] Backfill completo: ${usersWithoutCode.rows.length} usuarios, ${tabernasWithoutCode.rows.length} tabernas.`
    );
  } finally {
    if (useHttpFallback) {
      void pool.end().catch(() => {});
    } else {
      await pool.end().catch(() => {});
    }
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('[DB Migrate] Error:', err);
    process.exit(1);
  });
