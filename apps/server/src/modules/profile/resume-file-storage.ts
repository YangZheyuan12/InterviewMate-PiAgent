import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_RESUME_UPLOAD_ROOT = fileURLToPath(
  new URL("../../../../../data/uploads/resumes/", import.meta.url),
);

export interface StoredResumeFile {
  absolutePath: string;
  storagePath: string;
}

export class ResumeFileStorage {
  readonly rootDirectory: string;

  constructor(rootDirectory = DEFAULT_RESUME_UPLOAD_ROOT) {
    this.rootDirectory = resolve(rootDirectory);
  }

  async save(userId: string, buffer: Buffer): Promise<StoredResumeFile> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
      throw new Error("Resume storage user ID is invalid");
    }
    const userDirectory = resolve(this.rootDirectory, userId);
    const absolutePath = resolve(userDirectory, `${randomUUID()}.pdf`);
    await mkdir(userDirectory, { recursive: true });
    await writeFile(absolutePath, buffer, { flag: "wx" });
    return {
      absolutePath,
      storagePath: relative(this.rootDirectory, absolutePath).replaceAll("\\", "/"),
    };
  }

  async remove(absolutePath: string): Promise<void> {
    const target = resolve(absolutePath);
    if (!target.startsWith(`${this.rootDirectory}${sep}`)) {
      throw new Error("Refusing to remove a file outside the resume upload root");
    }
    await rm(target, { force: true });
  }
}
