import { getDb } from "@/lib/db";
import type { Settings } from "@/lib/api-types";
import type { ExperienceLevel, SettingsInput } from "@/lib/validations/schemas";

type SettingsRow = {
  fullName: string | null;
  email: string | null;
  targetRole: string | null;
  experienceLevel: string;
  weeklyHours: number;
  emailUpdates: boolean;
  interviewReminders: boolean;
  updatedAt: Date;
};

function toSettings(row: SettingsRow): Settings {
  const level = ["entry", "mid", "senior"].includes(row.experienceLevel)
    ? (row.experienceLevel as ExperienceLevel)
    : "mid";
  return {
    fullName: row.fullName,
    email: row.email,
    targetRole: row.targetRole,
    experienceLevel: level,
    weeklyHours: row.weeklyHours,
    emailUpdates: row.emailUpdates,
    interviewReminders: row.interviewReminders,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Settings for one user. The settings row id is the user id. */
export async function getSettings(userId: string): Promise<Settings | null> {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");

  const row = await db.userSettings.findUnique({ where: { id: userId } });
  return row ? toSettings(row) : null;
}

export async function saveSettings(
  userId: string,
  input: SettingsInput,
): Promise<Settings> {
  const db = getDb();
  if (!db) throw new Error("Database is not configured.");

  const data = {
    fullName: input.fullName ?? null,
    email: input.email ?? null,
    targetRole: input.targetRole ?? null,
    experienceLevel: input.experienceLevel,
    weeklyHours: input.weeklyHours,
    emailUpdates: input.emailUpdates,
    interviewReminders: input.interviewReminders,
  };

  const row = await db.userSettings.upsert({
    where: { id: userId },
    create: { id: userId, ...data },
    update: data,
  });
  return toSettings(row);
}
