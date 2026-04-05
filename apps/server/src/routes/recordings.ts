import { Hono } from "hono";
import { db } from "@my-better-t-app/db";
import {
  recordings,
  recordingChunks,
  transcriptions,
} from "@my-better-t-app/db/schema";
import { eq, asc } from "drizzle-orm";
import { saveChunk } from "../services/storage";
import { transcribeRecording } from "../services/transcription";

const app = new Hono();

// ── POST /api/recordings — create a new recording ───────────────────────────

app.post("/", async (c) => {
  const [recording] = await db
    .insert(recordings)
    .values({ status: "recording" })
    .returning();

  return c.json({ id: recording.id, status: recording.status }, 201);
});

// ── POST /api/recordings/:id/chunks — upload a single chunk ─────────────────

app.post("/:id/chunks", async (c) => {
  const recordingId = c.req.param("id");

  // verify recording exists
  const [recording] = await db
    .select()
    .from(recordings)
    .where(eq(recordings.id, recordingId))
    .limit(1);

  if (!recording) {
    return c.json({ error: "Recording not found" }, 404);
  }

  const formData = await c.req.formData();
  const file = formData.get("chunk") as File | null;
  const chunkIndexStr = formData.get("chunkIndex") as string | null;
  const durationStr = formData.get("duration") as string | null;

  if (!file || chunkIndexStr === null || durationStr === null) {
    return c.json(
      { error: "Missing chunk, chunkIndex, or duration" },
      400,
    );
  }

  const chunkIndex = Number.parseInt(chunkIndexStr, 10);
  const duration = Number.parseFloat(durationStr);
  const arrayBuf = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);

  const filePath = await saveChunk(recordingId, chunkIndex, buffer);

  const [chunk] = await db
    .insert(recordingChunks)
    .values({
      recordingId,
      chunkIndex,
      filePath,
      duration,
      sizeBytes: buffer.length,
    })
    .returning();

  return c.json({ id: chunk.id, chunkIndex, status: "uploaded" }, 201);
});

// ── POST /api/recordings/:id/finalize — mark upload complete ────────────────

app.post("/:id/finalize", async (c) => {
  const recordingId = c.req.param("id");

  const chunks = await db
    .select()
    .from(recordingChunks)
    .where(eq(recordingChunks.recordingId, recordingId))
    .orderBy(asc(recordingChunks.chunkIndex));

  if (chunks.length === 0) {
    return c.json({ error: "No chunks found" }, 400);
  }

  const totalDuration = chunks.reduce((sum, ch) => sum + ch.duration, 0);

  const [updated] = await db
    .update(recordings)
    .set({
      status: "uploaded",
      totalChunks: chunks.length,
      totalDuration,
      updatedAt: new Date(),
    })
    .where(eq(recordings.id, recordingId))
    .returning();

  return c.json({
    id: updated.id,
    status: updated.status,
    totalChunks: updated.totalChunks,
    totalDuration: updated.totalDuration,
  });
});

// ── POST /api/recordings/:id/transcribe — start transcription ───────────────

app.post("/:id/transcribe", async (c) => {
  const recordingId = c.req.param("id");

  const [recording] = await db
    .select()
    .from(recordings)
    .where(eq(recordings.id, recordingId))
    .limit(1);

  if (!recording) {
    return c.json({ error: "Recording not found" }, 404);
  }

  if (recording.status !== "uploaded") {
    return c.json(
      { error: `Cannot transcribe recording with status: ${recording.status}` },
      400,
    );
  }

  // create transcription job
  const [job] = await db
    .insert(transcriptions)
    .values({ recordingId, status: "processing" })
    .returning();

  // update recording status
  await db
    .update(recordings)
    .set({ status: "transcribing", updatedAt: new Date() })
    .where(eq(recordings.id, recordingId));

  // run transcription in background (don't await in response)
  transcribeRecording(recordingId)
    .then(async (result) => {
      await db
        .update(transcriptions)
        .set({
          status: "completed",
          fullText: result.fullText,
          utterances: result.utterances,
        })
        .where(eq(transcriptions.id, job.id));

      await db
        .update(recordings)
        .set({ status: "completed", updatedAt: new Date() })
        .where(eq(recordings.id, recordingId));
    })
    .catch(async (err: Error) => {
      await db
        .update(transcriptions)
        .set({ status: "failed", error: err.message })
        .where(eq(transcriptions.id, job.id));

      await db
        .update(recordings)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(recordings.id, recordingId));
    });

  return c.json({ transcriptionId: job.id, status: "processing" }, 202);
});

// ── GET /api/recordings/:id — get recording status + transcript ─────────────

app.get("/:id", async (c) => {
  const recordingId = c.req.param("id");

  const [recording] = await db
    .select()
    .from(recordings)
    .where(eq(recordings.id, recordingId))
    .limit(1);

  if (!recording) {
    return c.json({ error: "Recording not found" }, 404);
  }

  // get latest transcription if any
  const [transcription] = await db
    .select()
    .from(transcriptions)
    .where(eq(transcriptions.recordingId, recordingId))
    .orderBy(asc(transcriptions.createdAt))
    .limit(1);

  return c.json({
    id: recording.id,
    status: recording.status,
    totalChunks: recording.totalChunks,
    totalDuration: recording.totalDuration,
    createdAt: recording.createdAt,
    transcription: transcription
      ? {
          id: transcription.id,
          status: transcription.status,
          fullText: transcription.fullText,
          utterances: transcription.utterances,
          error: transcription.error,
        }
      : null,
  });
});

export default app;
