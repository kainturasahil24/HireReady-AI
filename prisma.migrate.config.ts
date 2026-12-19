import "dotenv/config";
import { defineConfig } from "prisma/config";

const migrationUrl = process.env["MIGRATION_DATABASE_URL"];
const runtimeUrl = process.env["DATABASE_URL"];

function isPostgresUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "postgres:" || parsed.protocol === "postgresql:";
  } catch {
    return false;
  }
}

if (process.env.NODE_ENV === "production" && !migrationUrl) {
  throw new Error(
    "MIGRATION_DATABASE_URL is required when NODE_ENV is production.",
  );
}

if (migrationUrl && !isPostgresUrl(migrationUrl)) {
  throw new Error("MIGRATION_DATABASE_URL must be a postgres:// or postgresql:// URL.");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: migrationUrl ?? runtimeUrl,
  },
});
