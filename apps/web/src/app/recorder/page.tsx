"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  Check,
  ChevronDown,
  Download,
  FileText,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react"

import { Button } from "@my-better-t-app/ui/components/button"
import { LiveWaveform } from "@/components/ui/live-waveform"
import { useRecorder, type WavChunk } from "@/hooks/use-recorder"
import {
  useUpload,
  type ChunkProgress,
  type RecordingPhase,
  type Utterance,
} from "@/hooks/use-upload"

// ── Speaker colors ──────────────────────────────────────────────────────────────

const SPEAKER_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  A: { bg: "bg-violet-100 dark:bg-violet-500/15", text: "text-violet-700 dark:text-violet-300", border: "border-violet-200 dark:border-violet-500/25" },
  B: { bg: "bg-sky-100 dark:bg-sky-500/15", text: "text-sky-700 dark:text-sky-300", border: "border-sky-200 dark:border-sky-500/25" },
  C: { bg: "bg-amber-100 dark:bg-amber-500/15", text: "text-amber-700 dark:text-amber-300", border: "border-amber-200 dark:border-amber-500/25" },
  D: { bg: "bg-emerald-100 dark:bg-emerald-500/15", text: "text-emerald-700 dark:text-emerald-300", border: "border-emerald-200 dark:border-emerald-500/25" },
  E: { bg: "bg-rose-100 dark:bg-rose-500/15", text: "text-rose-700 dark:text-rose-300", border: "border-rose-200 dark:border-rose-500/25" },
}

function getSpeakerColor(speaker: string) {
  return SPEAKER_COLORS[speaker] ?? SPEAKER_COLORS.A
}

// ── Helpers ─────────────────────────────────────────────────────────────────────

function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  const ms = Math.floor((seconds % 1) * 10)
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${ms}`
}

function formatDuration(seconds: number) {
  return `${seconds.toFixed(1)}s`
}

function formatMs(ms: number) {
  const totalSec = Math.floor(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

// ── Gradient border wrapper ─────────────────────────────────────────────────────

function GradientCard({
  children,
  className = "",
  gradient = "from-violet-200 via-sky-200 to-pink-200 dark:from-violet-500/30 dark:via-sky-500/30 dark:to-pink-500/30",
}: {
  children: React.ReactNode
  className?: string
  gradient?: string
}) {
  return (
    <div className={`relative p-[1px] ${className}`}>
      <div className={`absolute inset-0 bg-gradient-to-r ${gradient}`} />
      <div className="relative bg-card">
        {children}
      </div>
    </div>
  )
}

// ── Upload status icon ──────────────────────────────────────────────────────────

function UploadStatusIcon({ status }: { status: ChunkProgress["status"] }) {
  switch (status) {
    case "pending":
      return <Upload className="size-3 text-muted-foreground/50" />
    case "uploading":
      return <Loader2 className="size-3 animate-spin text-sky-500" />
    case "done":
      return <Check className="size-3 text-emerald-500" />
    case "failed":
      return <X className="size-3 text-rose-500" />
  }
}

// ── Chunk row ───────────────────────────────────────────────────────────────────

function ChunkRow({
  chunk,
  index,
  uploadStatus,
}: {
  chunk: WavChunk
  index: number
  uploadStatus?: ChunkProgress["status"]
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)

  const toggle = () => {
    const el = audioRef.current
    if (!el) return
    if (playing) {
      el.pause()
      el.currentTime = 0
      setPlaying(false)
    } else {
      el.play()
      setPlaying(true)
    }
  }

  const download = () => {
    const a = document.createElement("a")
    a.href = chunk.url
    a.download = `chunk-${index + 1}.wav`
    a.click()
  }

  return (
    <div className="group flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/40">
      <audio
        ref={audioRef}
        src={chunk.url}
        onEnded={() => setPlaying(false)}
        preload="none"
      />

      {/* index */}
      <span className="w-6 text-right text-[10px] font-medium text-muted-foreground/60 tabular-nums">
        {index + 1}
      </span>

      {/* duration bar */}
      <div className="flex items-center gap-2">
        <div className="h-1 w-12 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-gradient-to-r from-violet-400 to-sky-400"
            style={{ width: `${Math.min((chunk.duration / 5) * 100, 100)}%` }}
          />
        </div>
        <span className="text-[10px] tabular-nums text-muted-foreground">
          {formatDuration(chunk.duration)}
        </span>
      </div>

      {/* upload status */}
      {uploadStatus && (
        <span className="flex items-center">
          <UploadStatusIcon status={uploadStatus} />
        </span>
      )}

      {/* actions */}
      <div className="ml-auto flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        <Button variant="ghost" size="icon-xs" onClick={toggle}>
          {playing ? <Square className="size-2.5" /> : <Play className="size-2.5" />}
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={download}>
          <Download className="size-2.5" />
        </Button>
      </div>
    </div>
  )
}

// ── Phase indicator ─────────────────────────────────────────────────────────────

function PhaseLabel({ phase }: { phase: RecordingPhase }) {
  const config: Record<RecordingPhase, { label: string; color: string } | null> = {
    idle: null,
    recording: { label: "Recording", color: "text-rose-500" },
    uploading: { label: "Finalizing upload", color: "text-sky-500" },
    uploaded: { label: "Ready to transcribe", color: "text-emerald-500" },
    transcribing: { label: "Transcribing", color: "text-violet-500" },
    completed: { label: "Transcription complete", color: "text-emerald-500" },
    failed: { label: "Something went wrong", color: "text-rose-500" },
  }

  const c = config[phase]
  if (!c) return null

  return (
    <div className={`flex items-center gap-2 text-xs font-medium ${c.color}`}>
      {(phase === "uploading" || phase === "transcribing") && (
        <Loader2 className="size-3 animate-spin" />
      )}
      {phase === "recording" && (
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" />
          <span className="relative inline-flex size-2 rounded-full bg-rose-500" />
        </span>
      )}
      {c.label}
    </div>
  )
}

// ── Utterance row ───────────────────────────────────────────────────────────────

function UtteranceRow({ utterance }: { utterance: Utterance }) {
  const color = getSpeakerColor(utterance.speaker)

  return (
    <div className="flex gap-3 py-2">
      <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
        <span
          className={`inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${color.bg} ${color.text} ${color.border}`}
        >
          {utterance.speaker}
        </span>
        <span className="text-[9px] tabular-nums text-muted-foreground/50">
          {formatMs(utterance.start)}
        </span>
      </div>
      <p className="text-sm leading-relaxed text-foreground/90">
        {utterance.text}
      </p>
    </div>
  )
}

// ── Main page ───────────────────────────────────────────────────────────────────

export default function RecorderPage() {
  const [deviceId] = useState<string | undefined>()
  const [chunksOpen, setChunksOpen] = useState(false)
  const { status, start, stop, pause, resume, chunks, elapsed, stream, clearChunks } =
    useRecorder({ chunkDuration: 5, deviceId })

  const {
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
  } = useUpload()

  const isRecording = status === "recording"
  const isPaused = status === "paused"
  const isActive = isRecording || isPaused

  const enqueuedCountRef = useRef(0)

  useEffect(() => {
    if (phase !== "recording") return
    while (enqueuedCountRef.current < chunks.length) {
      const idx = enqueuedCountRef.current
      enqueueChunk(chunks[idx], idx)
      enqueuedCountRef.current++
    }
  }, [chunks, phase, enqueueChunk])

  const handlePrimary = useCallback(async () => {
    if (isActive) {
      stop()
      await finalize()
    } else {
      enqueuedCountRef.current = 0
      await createRecording()
      start()
    }
  }, [isActive, stop, start, createRecording, finalize])

  const handleReset = useCallback(() => {
    clearChunks()
    reset()
    enqueuedCountRef.current = 0
    setChunksOpen(false)
  }, [clearChunks, reset])

  const uploadedCount = chunkProgress.filter((c) => c.status === "done").length
  const speakerCount = new Set(utterances.map((u) => u.speaker)).size

  return (
    <div className="container mx-auto flex max-w-xl flex-col items-center gap-5 px-4 py-10">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex w-full flex-col items-center gap-1">
        <h1 className="text-lg font-semibold tracking-tight">Audio Recorder</h1>
        <p className="text-xs text-muted-foreground">
          16 kHz / 16-bit PCM WAV &middot; auto-chunked every 5s
        </p>
      </div>

      {/* ── Main recorder card ─────────────────────────────────────────────── */}
      <GradientCard className="w-full">
        <div className="flex flex-col gap-6 p-5">

          {/* Waveform */}
          <div className="overflow-hidden bg-muted/30">
            <LiveWaveform
              active={isRecording}
              processing={isPaused}
              stream={stream}
              height={72}
              barWidth={2}
              barGap={1}
              barRadius={1}
              sensitivity={1.8}
              smoothingTimeConstant={0.85}
              fadeEdges
              fadeWidth={32}
              mode="static"
            />
          </div>

          {/* Timer + status */}
          <div className="flex flex-col items-center gap-2">
            <div className="text-center font-mono text-4xl font-light tabular-nums tracking-tighter text-foreground">
              {formatTime(elapsed)}
            </div>
            <PhaseLabel phase={phase} />
          </div>

          {/* Controls */}
          <div className="flex items-center justify-center gap-3">
            {/* Record / Stop */}
            <button
              onClick={handlePrimary}
              disabled={
                status === "requesting" ||
                phase === "uploading" ||
                phase === "transcribing"
              }
              className={`
                group relative flex size-14 items-center justify-center transition-all
                disabled:pointer-events-none disabled:opacity-40
                ${isActive
                  ? "bg-rose-500 text-white hover:bg-rose-600"
                  : "bg-gradient-to-br from-violet-500 to-sky-500 text-white hover:from-violet-600 hover:to-sky-600"
                }
              `}
            >
              {isActive ? (
                <Square className="size-5" />
              ) : (
                <Mic className="size-5" />
              )}
            </button>

            {/* Pause / Resume */}
            {isActive && (
              <button
                onClick={isPaused ? resume : pause}
                className="flex size-14 items-center justify-center border border-border bg-card text-foreground transition-colors hover:bg-muted"
              >
                {isPaused ? <Play className="size-5" /> : <Pause className="size-5" />}
              </button>
            )}

            {/* Transcribe */}
            {phase === "uploaded" && (
              <button
                onClick={startTranscription}
                className="flex h-14 items-center gap-2 bg-gradient-to-r from-violet-500 to-sky-500 px-6 text-sm font-medium text-white transition-all hover:from-violet-600 hover:to-sky-600"
              >
                <FileText className="size-4" />
                Start Transcription
              </button>
            )}
          </div>

          {/* Upload progress bar */}
          {chunkProgress.length > 0 && phase !== "completed" && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span>Upload progress</span>
                <span className="tabular-nums">
                  {uploadedCount}/{chunkProgress.length}
                </span>
              </div>
              <div className="h-1 w-full overflow-hidden bg-muted">
                <div
                  className="h-full bg-gradient-to-r from-violet-400 to-sky-400 transition-all duration-500"
                  style={{
                    width: chunkProgress.length
                      ? `${(uploadedCount / chunkProgress.length) * 100}%`
                      : "0%",
                  }}
                />
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-400">
              {error}
            </div>
          )}
        </div>
      </GradientCard>

      {/* ── Chunks collapsible ─────────────────────────────────────────────── */}
      {chunks.length > 0 && (
        <GradientCard
          className="w-full"
          gradient="from-sky-200 via-violet-200 to-pink-200 dark:from-sky-500/30 dark:via-violet-500/30 dark:to-pink-500/30"
        >
          <div>
            {/* header */}
            <button
              onClick={() => setChunksOpen(!chunksOpen)}
              className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-muted/30"
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Chunks</span>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {chunks.length} recorded
                  {chunkProgress.length > 0 && ` / ${uploadedCount} uploaded`}
                </span>
              </div>
              <ChevronDown
                className={`size-4 text-muted-foreground transition-transform ${
                  chunksOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* body */}
            {chunksOpen && (
              <div className="border-t border-border/30">
                <div className="max-h-48 overflow-y-auto">
                  {chunks.map((chunk, i) => {
                    const progress = chunkProgress.find((cp) => cp.chunkId === chunk.id)
                    return (
                      <ChunkRow
                        key={chunk.id}
                        chunk={chunk}
                        index={i}
                        uploadStatus={progress?.status}
                      />
                    )
                  })}
                </div>
                {(phase === "idle" || phase === "completed" || phase === "failed") && (
                  <div className="flex justify-end border-t border-border/30 px-3 py-2">
                    <Button
                      variant="ghost"
                      size="xs"
                      className="gap-1 text-[10px] text-muted-foreground hover:text-destructive"
                      onClick={handleReset}
                    >
                      <Trash2 className="size-2.5" />
                      Clear all
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </GradientCard>
      )}

      {/* ── Transcript ─────────────────────────────────────────────────────── */}
      {(transcript || utterances.length > 0) && (
        <GradientCard
          className="w-full"
          gradient="from-emerald-200 via-violet-200 to-sky-200 dark:from-emerald-500/30 dark:via-violet-500/30 dark:to-sky-500/30"
        >
          <div className="flex flex-col">
            {/* header */}
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-2">
                <FileText className="size-3.5 text-muted-foreground" />
                <span className="text-sm font-medium">Transcript</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                {transcript && (
                  <span>{transcript.split(/\s+/).length} words</span>
                )}
                {speakerCount > 0 && (
                  <>
                    <span>&middot;</span>
                    <span>
                      {speakerCount} speaker{speakerCount > 1 ? "s" : ""}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* speaker legend */}
            {speakerCount > 1 && (
              <div className="flex gap-2 border-t border-border/30 px-4 py-2">
                {[...new Set(utterances.map((u) => u.speaker))].map((speaker) => {
                  const color = getSpeakerColor(speaker)
                  return (
                    <span
                      key={speaker}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${color.bg} ${color.text} ${color.border}`}
                    >
                      Speaker {speaker}
                    </span>
                  )
                })}
              </div>
            )}

            {/* utterances */}
            <div className="max-h-[32rem] overflow-y-auto border-t border-border/30 px-4">
              {utterances.length > 0 ? (
                <div className="divide-y divide-border/20">
                  {utterances.map((utterance, i) => (
                    <UtteranceRow key={i} utterance={utterance} />
                  ))}
                </div>
              ) : (
                <div className="whitespace-pre-wrap py-4 text-sm leading-relaxed text-foreground/90">
                  {transcript}
                </div>
              )}
            </div>
          </div>
        </GradientCard>
      )}

      {/* ── Transcribing state ─────────────────────────────────────────────── */}
      {phase === "transcribing" && (
        <GradientCard
          className="w-full"
          gradient="from-violet-200 via-pink-200 to-sky-200 dark:from-violet-500/30 dark:via-pink-500/30 dark:to-sky-500/30"
        >
          <div className="flex flex-col items-center gap-3 px-4 py-8">
            <div className="relative">
              <div className="absolute inset-0 animate-ping rounded-full bg-violet-400/20" />
              <div className="relative flex size-12 items-center justify-center bg-gradient-to-br from-violet-500 to-sky-500">
                <FileText className="size-5 text-white" />
              </div>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="text-sm font-medium">Transcribing your audio</span>
              <span className="text-[10px] text-muted-foreground">
                This may take a minute for longer recordings
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:0ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-sky-400 [animation-delay:150ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-pink-400 [animation-delay:300ms]" />
            </div>
          </div>
        </GradientCard>
      )}
    </div>
  )
}
