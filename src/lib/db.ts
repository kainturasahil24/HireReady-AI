import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getDatabaseUrl } from "@/lib/env";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

/**
 * Returns a Prisma client when DATABASE_URL is set, otherwise null.
 * Callers must handle the null case with a clear, non-fake response.
 */
export function getDb(): PrismaClient | null {
  const connectionString = getDatabaseUrl();
  if (!connectionString) return null;

  if (!globalForPrisma.prisma) {
    const adapter = new PrismaPg({ connectionString });
    globalForPrisma.prisma = new PrismaClient({ adapter });
  }
  return globalForPrisma.prisma;
}
