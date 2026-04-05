import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { existsSync } from "node:fs";

const UPLOADS_DIR = join(process.cwd(), "uploads");

function chunkDir(recordingId: string): string {
  return join(UPLOADS_DIR, recordingId);
}

export async function saveChunk(
  recordingId: string,
  chunkIndex: number,
  buffer: Buffer,
): Promise<string> {
  const dir = chunkDir(recordingId);
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${String(chunkIndex).padStart(5, "0")}.wav`);
  await writeFile(filePath, buffer);
  return filePath;
}

export async function readChunk(filePath: string): Promise<Buffer> {
  return readFile(filePath);
}

export async function readAllChunks(
  recordingId: string,
): Promise<{ index: number; buffer: Buffer; path: string }[]> {
  const dir = chunkDir(recordingId);
  if (!existsSync(dir)) return [];

  const files = await readdir(dir);
  const wavFiles = files.filter((f) => f.endsWith(".wav")).sort();

  const results = [];
  for (const file of wavFiles) {
    const filePath = join(dir, file);
    const buffer = await readFile(filePath);
    const index = Number.parseInt(file.replace(".wav", ""), 10);
    results.push({ index, buffer, path: filePath });
  }
  return results;
}
