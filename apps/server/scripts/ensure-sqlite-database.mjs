import { mkdir, open } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";

const databaseUrl = process.env.DATABASE_URL ?? "file:../../prisma/dev.db";

if (databaseUrl.startsWith("file:")) {
  const configuredPath = decodeURIComponent(
    databaseUrl.slice("file:".length).split("?", 1)[0] ?? "",
  );
  if (!configuredPath) {
    throw new Error("DATABASE_URL must include a SQLite database path");
  }

  const databasePath = isAbsolute(configuredPath)
    ? configuredPath
    : resolve(process.cwd(), configuredPath);
  await mkdir(dirname(databasePath), { recursive: true });
  const database = await open(databasePath, "a");
  await database.close();
}
