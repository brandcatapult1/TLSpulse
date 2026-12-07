import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Neon suspends the database when idle and takes a few seconds to wake, longer than Prisma's
 * 5-second default; the first request after a quiet spell then failed with "Can't reach database
 * server". Allow more time unless the connection string already sets it.
 */
export function withWakeTimeouts(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const u = new URL(url);
    if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", "30");
    if (!u.searchParams.has("pool_timeout")) u.searchParams.set("pool_timeout", "30");
    return u.toString();
  } catch {
    return url;
  }
}

/** "Can't reach database server" and similar: worth trying again while the database wakes. */
export function isUnreachable(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  return e instanceof Prisma.PrismaClientKnownRequestError && ["P1001", "P1002", "P1017"].includes(e.code);
}

const RETRY_DELAYS_MS = [2000, 4000, 6000];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function createClient() {
  const url = withWakeTimeouts(process.env.DATABASE_URL);
  const base = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
  // Retry a query that couldn't reach the database (about 12 seconds in all), instead of failing the page.
  return base.$extends({
    query: {
      async $allOperations({ args, query }) {
        for (let attempt = 0; ; attempt++) {
          try {
            return await query(args);
          } catch (e) {
            if (attempt >= RETRY_DELAYS_MS.length || !isUnreachable(e)) throw e;
            console.warn(JSON.stringify({ event: "db_retry", attempt: attempt + 1 }));
            // A failed first connection leaves the client stuck; drop it so the next try reconnects.
            await base.$disconnect().catch(() => {});
            await wait(RETRY_DELAYS_MS[attempt]);
          }
        }
      },
    },
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };

export const db = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
