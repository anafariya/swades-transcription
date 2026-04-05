import { useCallback, useRef, useState } from "react";
import { env } from "@my-better-t-app/env/web";
import type { WavChunk } from "./use-recorder";

const API = env.NEXT_PUBLIC_SERVER_URL;

export type ChunkUploadStatus = "pending" | "uploading" | "done" | "failed";

export interface ChunkProgress {
  chunkId: string;
  index: number;
  status: ChunkUploadStatus;
}

export type RecordingPhase =
  | "idle"
  | "recording"
  | "uploading"
  | "uploaded"
  | "transcribing"
  | "completed"
  | "failed";

export interface Utterance {
  speaker: string;
  text: string;
  start: number;
  end: number;
}

interface TranscriptionResult {
  id: string;
  status: string;
  fullText: string | null;
  utterances: Utterance[] | null;
  error: string | null;
}

interface RecordingState {
  id: string | null;
  status: string;
  transcription: TranscriptionResult | null;
}

export function useUpload() {
  const [phase, setPhase] = useState<RecordingPhase>("idle");
  const [chunkProgress, setChunkProgress] = useState<ChunkProgress[]>([]);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [utterances, setUtterances] = useState<Utterance[]>([]);
  const [error, setError] = useState<string | null>(null);

  const recordingIdRef = useRef<string | null>(null);
  const uploadQueueRef = useRef<{ chunk: WavChunk; index: number }[]>([]);
  const isUploadingRef = useRef(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Create recording on server ──────────────────────────────────────────

  const createRecording = useCallback(async () => {
    const res = await fetch(`${API}/api/recordings`, { method: "POST" });
    const data = (await res.json()) as { id: string };
    recordingIdRef.current = data.id;
    setPhase("recording");
    setChunkProgress([]);
    setTranscript(null);
    setUtterances([]);
    setError(null);
    return data.id;
  }, []);

  // ── Upload a single chunk ──────────────────────────────────────────────

  const uploadOneChunk = useCallback(
    async (chunk: WavChunk, index: number) => {
      const recordingId = recordingIdRef.current;
      if (!recordingId) return;

      setChunkProgress((prev) =>
        prev.map((cp) =>
          cp.chunkId === chunk.id ? { ...cp, status: "uploading" } : cp,
        ),
      );

      const formData = new FormData();
      formData.append("chunk", chunk.blob, `chunk-${index}.wav`);
      formData.append("chunkIndex", String(index));
      formData.append("duration", String(chunk.duration));

      const res = await fetch(
        `${API}/api/recordings/${recordingId}/chunks`,
        { method: "POST", body: formData },
      );

      if (!res.ok) {
        setChunkProgress((prev) =>
          prev.map((cp) =>
            cp.chunkId === chunk.id ? { ...cp, status: "failed" } : cp,
          ),
        );
        return;
      }

      setChunkProgress((prev) =>
        prev.map((cp) =>
          cp.chunkId === chunk.id ? { ...cp, status: "done" } : cp,
        ),
      );
    },
    [],
  );

  // ── Process upload queue ───────────────────────────────────────────────

  const processQueue = useCallback(async () => {
    if (isUploadingRef.current) return;
    isUploadingRef.current = true;

    while (uploadQueueRef.current.length > 0) {
      const item = uploadQueueRef.current.shift();
      if (item) {
        await uploadOneChunk(item.chunk, item.index);
      }
    }

    isUploadingRef.current = false;
  }, [uploadOneChunk]);

  // ── Enqueue a chunk for upload ─────────────────────────────────────────

  const enqueueChunk = useCallback(
    (chunk: WavChunk, index: number) => {
      setChunkProgress((prev) => [
        ...prev,
        { chunkId: chunk.id, index, status: "pending" },
      ]);
      uploadQueueRef.current.push({ chunk, index });
      processQueue();
    },
    [processQueue],
  );

  // ── Finalize recording ────────────────────────────────────────────────

  const finalize = useCallback(async () => {
    const recordingId = recordingIdRef.current;
    if (!recordingId) return;

    // wait for queue to drain
    while (isUploadingRef.current || uploadQueueRef.current.length > 0) {
      await new Promise((r) => setTimeout(r, 200));
    }

    setPhase("uploading");

    const res = await fetch(
      `${API}/api/recordings/${recordingId}/finalize`,
      { method: "POST" },
    );

    if (res.ok) {
      setPhase("uploaded");
    } else {
      setPhase("failed");
      setError("Failed to finalize recording");
    }
  }, []);

  // ── Start transcription ───────────────────────────────────────────────

  const startTranscription = useCallback(async () => {
    const recordingId = recordingIdRef.current;
    if (!recordingId) return;

    setPhase("transcribing");
    setError(null);

    const res = await fetch(
      `${API}/api/recordings/${recordingId}/transcribe`,
      { method: "POST" },
    );

    if (!res.ok) {
      setPhase("failed");
      setError("Failed to start transcription");
      return;
    }

    // poll for completion
    pollRef.current = setInterval(async () => {
      const pollRes = await fetch(
        `${API}/api/recordings/${recordingId}`,
      );
      if (!pollRes.ok) return;

      const data = (await pollRes.json()) as RecordingState;

      if (data.transcription?.status === "completed") {
        clearInterval(pollRef.current!);
        pollRef.current = null;
        setTranscript(data.transcription.fullText);
        setUtterances((data.transcription.utterances as Utterance[]) ?? []);
        setPhase("completed");
      } else if (
        data.transcription?.status === "failed" ||
        data.status === "failed"
      ) {
        clearInterval(pollRef.current!);
        pollRef.current = null;
        setError(data.transcription?.error ?? "Transcription failed");
        setPhase("failed");
      }
    }, 3000);
  }, []);

  // ── Reset ─────────────────────────────────────────────────────────────

  const reset = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    recordingIdRef.current = null;
    uploadQueueRef.current = [];
    isUploadingRef.current = false;
    setPhase("idle");
    setChunkProgress([]);
    setTranscript(null);
    setUtterances([]);
    setError(null);
  }, []);

  return {
    phase,
    chunkProgress,
    transcript,
    utterances,
    error,
    createRecording,
    enqueueChunk,
    finalize,
    startTranscription,
    reset,
  };
}
