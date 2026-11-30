// Fixed seed data (PLAN.md sections 3 and 5). IDs are stable so evals can reference them.
// Appointment dates are relative to the local (America/Sao_Paulo) day of "now".
// The offsets assume "now" is a Monday (canonical FIXED_NOW: 2026-03-02T09:00:00-03:00).

export type AppointmentType = "evaluation" | "cleaning" | "orthodontic_maintenance" | "whitening";
export type AppointmentStatus = "scheduled" | "completed";

export interface SeedProfessional {
  id: number;
  name: string;
  specialty: string;
}

export interface SeedPatient {
  id: number;
  name: string;
  insurance: string | null;
}

export interface SeedAppointment {
  id: number;
  patientId: number;
  professionalId: number;
  type: AppointmentType;
  /** Days after the local day of "now" (negative = past). */
  dayOffset: number;
  /** Local start time, "HH:MM". */
  time: string;
  status: AppointmentStatus;
}

export const PROFESSIONAL_IDS = { helena: 1, marcos: 2, beatriz: 3 } as const;

export const PATIENT_IDS = {
  /** OdontoPlus. Completed evaluation in the past: can book whitening. */
  ana: 1,
  /** SaúdeMais. No evaluation at all: cannot book whitening. */
  bruno: 2,
  /** No insurance. Orthodontic patient. */
  carla: 3,
  /** OdontoPlus. Evaluation scheduled on Thursday: whitening only after it. */
  daniel: 4,
} as const;

export const SEED_PROFESSIONALS: readonly SeedProfessional[] = [
  { id: PROFESSIONAL_IDS.helena, name: "Dra. Helena", specialty: "Clínica geral" },
  { id: PROFESSIONAL_IDS.marcos, name: "Dr. Marcos", specialty: "Ortodontia" },
  { id: PROFESSIONAL_IDS.beatriz, name: "Dra. Beatriz", specialty: "Estética" },
];

export const SEED_PATIENTS: readonly SeedPatient[] = [
  { id: PATIENT_IDS.ana, name: "Ana Souza", insurance: "OdontoPlus" },
  { id: PATIENT_IDS.bruno, name: "Bruno Lima", insurance: "SaúdeMais" },
  { id: PATIENT_IDS.carla, name: "Carla Mendes", insurance: null },
  { id: PATIENT_IDS.daniel, name: "Daniel Rocha", insurance: "OdontoPlus" },
];

const { helena, marcos, beatriz } = PROFESSIONAL_IDS;
const { ana, carla, daniel } = PATIENT_IDS;

export const SEED_APPOINTMENTS: readonly SeedAppointment[] = [
  // Past (completed).
  { id: 1, patientId: ana, professionalId: helena, type: "evaluation", dayOffset: -14, time: "10:00", status: "completed" },
  { id: 2, patientId: carla, professionalId: marcos, type: "orthodontic_maintenance", dayOffset: -28, time: "14:00", status: "completed" },
  // Future (scheduled).
  { id: 3, patientId: carla, professionalId: helena, type: "cleaning", dayOffset: 0, time: "10:00", status: "scheduled" },
  { id: 4, patientId: carla, professionalId: marcos, type: "orthodontic_maintenance", dayOffset: 1, time: "14:00", status: "scheduled" },
  { id: 5, patientId: ana, professionalId: helena, type: "cleaning", dayOffset: 2, time: "09:00", status: "scheduled" },
  { id: 6, patientId: daniel, professionalId: helena, type: "evaluation", dayOffset: 3, time: "10:00", status: "scheduled" },
  { id: 7, patientId: ana, professionalId: beatriz, type: "whitening", dayOffset: 4, time: "15:00", status: "scheduled" },
  // Saturday morning: occupied slots used by conflict cases.
  { id: 8, patientId: ana, professionalId: helena, type: "cleaning", dayOffset: 5, time: "08:00", status: "scheduled" },
  { id: 9, patientId: daniel, professionalId: helena, type: "cleaning", dayOffset: 5, time: "08:30", status: "scheduled" },
];
