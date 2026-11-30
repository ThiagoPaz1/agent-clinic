import { pathToFileURL } from "node:url";
import type pg from "pg";
import { loadConfig } from "../config.ts";
import { closePool, DB_TIMEZONE, getPool } from "./client.ts";
import { applySchema } from "./schema.ts";
import { SEED_APPOINTMENTS, SEED_PATIENTS, SEED_PROFESSIONALS } from "./seed-data.ts";

/** Local calendar date (YYYY-MM-DD) of `now` in the clinic time zone, shifted by `dayOffset` days. */
export function localDate(now: Date, dayOffset: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: DB_TIMEZONE }).format(now);
  const [year, month, day] = today.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new Error(`Unexpected local date format: ${today}`);
  }
  return new Date(Date.UTC(year, month - 1, day + dayOffset)).toISOString().slice(0, 10);
}

/**
 * Rebuilds patients, professionals and appointments from the fixed seed data.
 * Deterministic: the result depends only on `now`. Never touches the chunks table.
 */
export async function seed(pool: pg.Pool, now: Date): Promise<void> {
  await applySchema(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE appointments, patients, professionals RESTART IDENTITY");

    for (const p of SEED_PROFESSIONALS) {
      await client.query("INSERT INTO professionals (id, name, specialty) VALUES ($1, $2, $3)", [
        p.id,
        p.name,
        p.specialty,
      ]);
    }
    for (const p of SEED_PATIENTS) {
      await client.query("INSERT INTO patients (id, name, insurance) VALUES ($1, $2, $3)", [
        p.id,
        p.name,
        p.insurance,
      ]);
    }
    for (const a of SEED_APPOINTMENTS) {
      // Local wall-clock time converted by Postgres in the clinic time zone (no hardcoded offset).
      const localStart = `${localDate(now, a.dayOffset)} ${a.time}:00`;
      await client.query(
        `INSERT INTO appointments (id, patient_id, professional_id, type, starts_at, status)
         VALUES ($1, $2, $3, $4, $5::timestamp AT TIME ZONE $6, $7)`,
        [a.id, a.patientId, a.professionalId, a.type, localStart, DB_TIMEZONE, a.status],
      );
    }

    // Explicit ids do not advance the identity sequences: move them past the seeded ids.
    for (const table of ["professionals", "patients", "appointments"]) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT max(id) FROM ${table}))`,
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const { FIXED_NOW } = loadConfig();
  if (!FIXED_NOW) {
    throw new Error("FIXED_NOW is required to seed (e.g. FIXED_NOW=2026-03-02T09:00:00-03:00 in .env)");
  }
  try {
    await seed(getPool(), FIXED_NOW);
    console.log(
      `Seeded ${SEED_PROFESSIONALS.length} professionals, ${SEED_PATIENTS.length} patients and ` +
        `${SEED_APPOINTMENTS.length} appointments relative to ${FIXED_NOW.toISOString()}.`,
    );
  } finally {
    await closePool();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
