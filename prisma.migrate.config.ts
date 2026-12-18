import "dotenv/config";
import { defineConfig } from "prisma/config";

const migrationUrl = process.env["MIGRATION_DATABASE_URL"];
const runtimeUrl = process.env["DATABASE_URL"];

if (process.env.NODE_ENV === "production" && !migrationUrl) {
  throw new Error(
    "MIGRATION_DATABASE_URL is required when NODE_ENV is production.",
  );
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
