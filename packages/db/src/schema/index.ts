import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  real,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

// ── Recordings ──────────────────────────────────────────────────────────────────

export const recordings = pgTable("recordings", {
  id: uuid("id").defaultRandom().primaryKey(),
  status: varchar("status", { length: 32 })
    .notNull()
    .default("recording"),
  // recording | uploaded | transcribing | completed | failed
  totalDuration: real("total_duration"), // seconds, set on finalize
  totalChunks: integer("total_chunks"), // set on finalize
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const recordingsRelations = relations(recordings, ({ many }) => ({
  chunks: many(recordingChunks),
  transcriptions: many(transcriptions),
}));

// ── Recording Chunks ────────────────────────────────────────────────────────────

export const recordingChunks = pgTable("recording_chunks", {
  id: uuid("id").defaultRandom().primaryKey(),
  recordingId: uuid("recording_id")
    .notNull()
    .references(() => recordings.id, { onDelete: "cascade" }),
  chunkIndex: integer("chunk_index").notNull(),
  filePath: varchar("file_path", { length: 512 }).notNull(),
  duration: real("duration").notNull(), // seconds
  sizeBytes: integer("size_bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const recordingChunksRelations = relations(recordingChunks, ({ one }) => ({
  recording: one(recordings, {
    fields: [recordingChunks.recordingId],
    references: [recordings.id],
  }),
}));

// ── Transcriptions ──────────────────────────────────────────────────────────────

export const transcriptions = pgTable("transcriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  recordingId: uuid("recording_id")
    .notNull()
    .references(() => recordings.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 32 })
    .notNull()
    .default("processing"),
  // processing | completed | failed
  fullText: text("full_text"),
  utterances: jsonb("utterances"), // [{speaker: "A", text: "...", start: 0, end: 1500}, ...]
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const transcriptionsRelations = relations(transcriptions, ({ one }) => ({
  recording: one(recordings, {
    fields: [transcriptions.recordingId],
    references: [recordings.id],
  }),
}));
