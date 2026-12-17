import { PrismaClient } from "@prisma/client";

/**
 * ==============================================================================
 * Database Client Singleton (Prisma)
 * ==============================================================================
 *
 * WHAT IS A SINGLETON AND WHY DO WE NEED IT HERE?
 * -----------------------------------------------
 * A database connection is an expensive network resource. Each time you instantiate
 * `new PrismaClient()`, Prisma opens a pool of connections to PostgreSQL.
 *
 * In a Node.js development server with hot-reloading (e.g. `tsx watch` or `next dev`),
 * whenever you save a file, modules are re-evaluated. If we simply wrote:
 *   `export const prisma = new PrismaClient();`
 * each file save would instantiate a NEW Prisma client and open a NEW connection pool,
 * quickly exhausting PostgreSQL's maximum connection limit (default ~100 connections).
 *
 * To prevent this, we attach the `PrismaClient` instance to the `globalThis` object
 * in development. If one already exists, we reuse it; otherwise, we create it once.
 * ==============================================================================
 */

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
