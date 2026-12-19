"use client";
import { useEffect, useRef, useState } from "react";
export function Voice({ append }: { append: (s: string) => void }) {
  const [message, set] = useState(""),
    worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  async function transcribe(file: File) {
    let ctx: AudioContext | undefined;
    try {
      if (file.size > 12_000_000) throw Error("Choose a file under 12 MB.");
      set("Preparing audio…");
      ctx = new AudioContext();
      const audio = await ctx.decodeAudioData(await file.arrayBuffer());
      if (audio.duration > 90) throw Error("Choose up to 90 seconds of audio.");
      const offline = new OfflineAudioContext(
          1,
          Math.ceil(audio.duration * 16000),
          16000,
        ),
        source = offline.createBufferSource();
      source.buffer = audio;
      source.connect(offline.destination);
      source.start();
      const data = (await offline.startRendering()).getChannelData(0);
      set("Loading Whisper and transcribing on this device…");
      worker.current?.terminate();
      const w = new Worker("/voice.js", { type: "module" });
      worker.current = w;
      w.onmessage = (e) => {
        if (e.data.text) append(e.data.text);
        set(e.data.error || "Transcript added. Review before submitting.");
        w.terminate();
      };
      w.onerror = () =>
        set("Transcription unavailable. Type your report below.");
      w.postMessage(data);
    } catch (e) {
      set(e instanceof Error ? e.message : "Audio unavailable");
    } finally {
      await ctx?.close();
    }
  }
  return (
    <details>
      <summary>Use a voice recording</summary>
      <p>
        Choose a short English audio file. Whisper downloads on first use and
        processes the audio on this device.
      </p>
      <input
        aria-label="Audio recording"
        type="file"
        accept="audio/*"
        onChange={(e) => {
          if (e.target.files?.[0]) void transcribe(e.target.files[0]);
        }}
      />
      <small role="status">{message}</small>
    </details>
  );
}
