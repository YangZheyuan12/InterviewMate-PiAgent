import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../../generated/prisma/client.js";

const PRISMA_DIRECTORY = fileURLToPath(
  new URL("../../../../../prisma/", import.meta.url),
);
const SERVER_DIRECTORY = fileURLToPath(
  new URL("../../../", import.meta.url),
);

export const DEFAULT_DATABASE_URL = resolve(PRISMA_DIRECTORY, "dev.db");

export function resolveDatabasePath(urlOrPath: string): string {
  if (urlOrPath.startsWith("file://")) {
    return fileURLToPath(urlOrPath);
  }

  if (urlOrPath.startsWith("file:")) {
    const filePath = urlOrPath.slice("file:".length);
    return isAbsolute(filePath)
      ? filePath
      : resolve(SERVER_DIRECTORY, filePath);
  }

  return urlOrPath;
}

export interface CreateDatabaseClientOptions {
  url?: string;
}

export function createDatabaseClient(
  options: CreateDatabaseClientOptions = {},
): PrismaClient {
  const configuredUrl =
    options.url ?? process.env["DATABASE_URL"] ?? DEFAULT_DATABASE_URL;
  const adapter = new PrismaBetterSqlite3({
    url: resolveDatabasePath(configuredUrl),
  });
  return new PrismaClient({ adapter });
}

let sharedClient: PrismaClient | undefined;

export function getDatabaseClient(): PrismaClient {
  sharedClient ??= createDatabaseClient();
  return sharedClient;
}

export async function disconnectDatabase(): Promise<void> {
  if (!sharedClient) {
    return;
  }

  await sharedClient.$disconnect();
  sharedClient = undefined;
}

export type { PrismaClient } from "../../generated/prisma/client.js";
