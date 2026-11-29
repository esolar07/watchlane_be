import { execSync } from "node:child_process";
import { TEST_DATABASE_URL } from "./test-database-url";

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

function assertLocalTestDatabase(databaseUrl: string): string {
  const { hostname } = new URL(databaseUrl);
  if (!LOCAL_HOSTS.includes(hostname)) throw new Error(`Refusing to run tests against non-local database host "${hostname}"`);
  return databaseUrl;
}

export async function setup(): Promise<void> {
  const databaseUrl = assertLocalTestDatabase(TEST_DATABASE_URL);
  const env = { ...process.env, DATABASE_URL: databaseUrl, DIRECT_DATABASE_URL: databaseUrl };
  execSync("npx prisma migrate deploy", { env, stdio: "inherit" });
  execSync("npx ts-node src/jobs/seed-plans.ts", { env, stdio: "inherit" });
}
