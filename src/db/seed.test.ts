import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, DB_TIMEZONE, getPool } from "./client.ts";
import { localDate, seed } from "./seed.ts";
import { PATIENT_IDS, PROFESSIONAL_IDS } from "./seed-data.ts";

// Integration test against the real database: requires `docker compose up -d`.
// It rewrites patients, professionals and appointments; it ends with the canonical seed applied.

const FIXED_NOW = new Date("2026-03-02T09:00:00-03:00"); // a Monday
const DAY_MS = 24 * 60 * 60 * 1000;

interface Snapshot {
  professionals: unknown[];
  patients: unknown[];
  appointments: { id: number; starts_at: string }[];
}

async function snapshot(): Promise<Snapshot> {
  const pool = getPool();
  const professionals = await pool.query(
    "SELECT id, name, specialty FROM professionals ORDER BY id",
  );
  const patients = await pool.query("SELECT id, name, insurance FROM patients ORDER BY id");
  const appointments = await pool.query<{ id: number; starts_at: Date }>(
    `SELECT id, patient_id, professional_id, type, starts_at, status
     FROM appointments ORDER BY id`,
  );
  return {
    professionals: professionals.rows,
    patients: patients.rows,
    appointments: appointments.rows.map((row) => ({
      ...row,
      starts_at: row.starts_at.toISOString(),
    })),
  };
}

describe("localDate", () => {
  it("uses the clinic time zone, not UTC", () => {
    // 01:00 UTC on March 3 is still March 2 in São Paulo.
    expect(localDate(new Date("2026-03-03T01:00:00Z"), 0)).toBe("2026-03-02");
  });

  it("shifts across month boundaries", () => {
    expect(localDate(FIXED_NOW, -14)).toBe("2026-02-16");
    expect(localDate(FIXED_NOW, 30)).toBe("2026-04-01");
  });
});

describe("db seed", () => {
  const pool = getPool();

  beforeAll(async () => {
    await seed(pool, FIXED_NOW);
  });

  afterAll(async () => {
    await seed(pool, FIXED_NOW);
    await closePool();
  });

  it("produces exactly the same state when run twice", async () => {
    await seed(pool, FIXED_NOW);
    const first = await snapshot();
    await seed(pool, FIXED_NOW);
    expect(await snapshot()).toEqual(first);
  });

  it("depends only on now: a later now shifts every appointment by the same amount", async () => {
    await seed(pool, FIXED_NOW);
    const base = await snapshot();
    await seed(pool, new Date(FIXED_NOW.getTime() + 7 * DAY_MS));
    const shifted = await snapshot();
    await seed(pool, FIXED_NOW);

    expect(shifted.patients).toEqual(base.patients);
    expect(shifted.professionals).toEqual(base.professionals);
    expect(shifted.appointments).toHaveLength(base.appointments.length);
    shifted.appointments.forEach((row, i) => {
      const before = base.appointments[i];
      expect(row.id).toBe(before?.id);
      expect(Date.parse(row.starts_at) - Date.parse(before?.starts_at ?? "")).toBe(7 * DAY_MS);
    });
  });

  it("creates 3 professionals and 4 patients with fixed ids and varied insurance", async () => {
    const { professionals, patients } = await snapshot();
    expect(professionals).toEqual([
      { id: 1, name: "Dra. Helena", specialty: "Clínica geral" },
      { id: 2, name: "Dr. Marcos", specialty: "Ortodontia" },
      { id: 3, name: "Dra. Beatriz", specialty: "Estética" },
    ]);
    expect(patients).toEqual([
      { id: 1, name: "Ana Souza", insurance: "OdontoPlus" },
      { id: 2, name: "Bruno Lima", insurance: "SaúdeMais" },
      { id: 3, name: "Carla Mendes", insurance: null },
      { id: 4, name: "Daniel Rocha", insurance: "OdontoPlus" },
    ]);
  });

  it("stores appointment times in the clinic time zone", async () => {
    const { rows } = await pool.query<{ starts_at: Date }>(
      "SELECT starts_at FROM appointments WHERE id = 1",
    );
    expect(rows[0]?.starts_at.toISOString()).toBe("2026-02-16T13:00:00.000Z"); // 10:00 -03:00
  });

  it("marks past appointments as completed and future ones as scheduled", async () => {
    const { rows } = await pool.query<{ starts_at: Date; status: string }>(
      "SELECT starts_at, status FROM appointments",
    );
    for (const row of rows) {
      expect(row.status).toBe(row.starts_at < FIXED_NOW ? "completed" : "scheduled");
    }
    expect(rows.filter((row) => row.starts_at > FIXED_NOW).length).toBeGreaterThanOrEqual(5);
  });

  it("places every appointment within business hours with the right professional", async () => {
    const professionalByType: Record<string, number> = {
      evaluation: PROFESSIONAL_IDS.helena,
      cleaning: PROFESSIONAL_IDS.helena,
      orthodontic_maintenance: PROFESSIONAL_IDS.marcos,
      whitening: PROFESSIONAL_IDS.beatriz,
    };
    const { rows } = await pool.query<{
      type: string;
      professional_id: number;
      dow: number;
      local_time: string;
    }>(
      `SELECT type, professional_id,
              extract(isodow FROM starts_at AT TIME ZONE $1)::int AS dow,
              to_char(starts_at AT TIME ZONE $1, 'HH24:MI') AS local_time
       FROM appointments`,
      [DB_TIMEZONE],
    );
    for (const row of rows) {
      expect(row.professional_id).toBe(professionalByType[row.type]);
      expect(row.dow).toBeLessThanOrEqual(6); // no Sunday
      const lastStart = row.dow === 6 ? "11:30" : "17:30";
      expect(row.local_time >= "08:00" && row.local_time <= lastStart).toBe(true);
      expect(row.local_time.endsWith(":00") || row.local_time.endsWith(":30")).toBe(true);
    }
  });

  it("has occupied Saturday morning slots for conflict cases", async () => {
    const { rows } = await pool.query<{ local_time: string }>(
      `SELECT to_char(starts_at AT TIME ZONE $1, 'HH24:MI') AS local_time
       FROM appointments
       WHERE professional_id = $2 AND (starts_at AT TIME ZONE $1)::date = '2026-03-07'
       ORDER BY starts_at`,
      [DB_TIMEZONE, PROFESSIONAL_IDS.helena],
    );
    expect(rows.map((row) => row.local_time)).toEqual(["08:00", "08:30"]);
  });

  it("covers the whitening rule: one patient evaluated, one never evaluated", async () => {
    const evaluations = await pool.query<{ patient_id: number; status: string }>(
      "SELECT patient_id, status FROM appointments WHERE type = 'evaluation' ORDER BY id",
    );
    expect(evaluations.rows).toContainEqual({ patient_id: PATIENT_IDS.ana, status: "completed" });
    expect(evaluations.rows.map((row) => row.patient_id)).not.toContain(PATIENT_IDS.bruno);
  });

  it("keeps identity sequences past the seeded ids", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: number }>(
        "INSERT INTO patients (name) VALUES ('Extra') RETURNING id",
      );
      expect(rows[0]?.id).toBe(5);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("does not touch the chunks table", async () => {
    const embedding = `[${Array.from({ length: 384 }, () => 0.1).join(",")}]`;
    await pool.query(
      `INSERT INTO chunks (doc_id, title, section, content, source, embedding)
       VALUES ('seed-test', 'Title', 'Section', 'Content', 'clinic', $1)`,
      [embedding],
    );
    try {
      await seed(pool, FIXED_NOW);
      const { rows } = await pool.query("SELECT id FROM chunks WHERE doc_id = 'seed-test'");
      expect(rows).toHaveLength(1);
    } finally {
      await pool.query("DELETE FROM chunks WHERE doc_id = 'seed-test'");
    }
  });
});
