import { env } from "@my-better-t-app/env/server";
import { readAllChunks } from "./storage";

const ASSEMBLYAI_BASE = "https://api.assemblyai.com/v2";

const headers = {
  authorization: env.ASSEMBLYAI_API_KEY,
};

// ── WAV helpers ─────────────────────────────────────────────────────────────────

function getWavDataOffset(buf: Buffer): number {
  for (let i = 12; i < buf.length - 8; i++) {
    if (
      buf[i] === 0x64 &&
      buf[i + 1] === 0x61 &&
      buf[i + 2] === 0x74 &&
      buf[i + 3] === 0x61
    ) {
      return i + 8;
    }
  }
  return 44;
}

function extractPcmData(wavBuffer: Buffer): Buffer {
  const offset = getWavDataOffset(wavBuffer);
  return wavBuffer.subarray(offset);
}

function createWavHeader(pcmByteLength: number, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmByteLength, 40);
  return header;
}

function mergeAllChunks(buffers: Buffer[], sampleRate: number): Buffer {
  const pcmParts = buffers.map(extractPcmData);
  const totalPcmLength = pcmParts.reduce((sum, p) => sum + p.length, 0);
  const header = createWavHeader(totalPcmLength, sampleRate);
  return Buffer.concat([header, ...pcmParts]);
}

// ── AssemblyAI API ──────────────────────────────────────────────────────────────

async function uploadAudio(wavBuffer: Buffer): Promise<string> {
  const response = await fetch(`${ASSEMBLYAI_BASE}/upload`, {
    method: "POST",
    headers: {
      ...headers,
      "content-type": "application/octet-stream",
    },
    body: wavBuffer,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`AssemblyAI upload failed ${response.status}: ${text}`);
  }

  const data = (await response.json()) as { upload_url: string };
  return data.upload_url;
}

async function createTranscript(audioUrl: string): Promise<string> {
  const response = await fetch(`${ASSEMBLYAI_BASE}/transcript`, {
    method: "POST",
    headers: {
      ...headers,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      audio_url: audioUrl,
      speaker_labels: true,
      speech_models: ["universal-3-pro", "universal-2"],
      language_detection: true,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`AssemblyAI transcript creation failed ${response.status}: ${text}`);
  }

  const data = (await response.json()) as { id: string };
  return data.id;
}

export interface Utterance {
  speaker: string;
  text: string;
  start: number;
  end: number;
}

interface TranscriptResponse {
  id: string;
  status: "queued" | "processing" | "completed" | "error";
  text: string | null;
  utterances: Utterance[] | null;
  error: string | null;
}

async function pollTranscript(transcriptId: string): Promise<TranscriptResponse> {
  const pollInterval = 3000; // 3 seconds
  const maxAttempts = 600; // 30 minutes max

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(`${ASSEMBLYAI_BASE}/transcript/${transcriptId}`, {
      headers,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`AssemblyAI poll failed ${response.status}: ${text}`);
    }

    const data = (await response.json()) as TranscriptResponse;

    if (data.status === "completed") {
      return data;
    }

    if (data.status === "error") {
      throw new Error(`AssemblyAI transcription error: ${data.error}`);
    }

    // still processing — wait and retry
    await new Promise((resolve) => setTimeout(resolve, pollInterval));
  }

  throw new Error("AssemblyAI transcription timed out after 30 minutes");
}

// ── Public API ──────────────────────────────────────────────────────────────────

export interface TranscriptionResult {
  fullText: string;
  utterances: Utterance[];
}

export async function transcribeRecording(
  recordingId: string,
): Promise<TranscriptionResult> {
  const chunks = await readAllChunks(recordingId);
  if (chunks.length === 0) {
    throw new Error(`No chunks found for recording ${recordingId}`);
  }

  // merge all 5s chunks into one WAV file
  const mergedWav = mergeAllChunks(
    chunks.map((c) => c.buffer),
    16000,
  );

  // upload to AssemblyAI
  const uploadUrl = await uploadAudio(mergedWav);

  // create transcript with speaker diarization
  const transcriptId = await createTranscript(uploadUrl);

  // poll until done
  const result = await pollTranscript(transcriptId);

  return {
    fullText: result.text ?? "",
    utterances: (result.utterances ?? []).map((u) => ({
      speaker: u.speaker,
      text: u.text,
      start: u.start,
      end: u.end,
    })),
  };
}
