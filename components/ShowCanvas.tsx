"use client";

import { useEffect, useRef, useState } from "react";
import type { Prepared, ShowItem, ShowOptions } from "@/lib/types";
import { buildPoints, loadImage } from "@/lib/points";
import { DroneShow } from "@/lib/show";
import { THEMES, themeById } from "@/lib/themes";

type Props = {
  items: ShowItem[];
  heading: string;
  options: ShowOptions;
  onExit: () => void;
};

export default function ShowCanvas({ items, heading, options, onExit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const showRef = useRef<DroneShow | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [themeId, setThemeId] = useState(options.theme);
  const themeRef = useRef(options.theme);
  themeRef.current = themeId;

  useEffect(() => {
    let cancelled = false;
    let show: DroneShow | null = null;
    let onResize = () => {};

    (async () => {
      try {
        try {
          await Promise.all([
            document.fonts.load("40px Pacifico"),
            document.fonts.load("700 100px Poppins"),
          ]);
        } catch {
          /* fonts are optional */
        }
        const prepared: Prepared[] = [];
        for (const it of items) {
          const img = await loadImage(it.src);
          prepared.push({ name: it.name, points: buildPoints(img, it.name, options.mode) });
          await new Promise((r) => setTimeout(r, 0)); // keep UI responsive
          if (cancelled) return;
        }
        if (cancelled || !canvasRef.current) return;

        show = new DroneShow(
          canvasRef.current,
          prepared,
          heading,
          themeById(themeRef.current),
          options.shape
        );
        show.onCycleEnd = () => {
          const rec = recRef.current;
          if (rec && rec.state === "recording") rec.stop();
        };
        showRef.current = show;
        show.start();
        onResize = () => show?.resize();
        window.addEventListener("resize", onResize);
        setReady(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    })();

    return () => {
      cancelled = true;
      show?.stop();
      showRef.current = null;
      window.removeEventListener("resize", onResize);
      const rec = recRef.current;
      if (rec && rec.state !== "inactive") {
        rec.onstop = null;
        rec.stop();
      }
    };
  }, [items, heading, options.mode, options.shape]);

  function cycleTheme() {
    const i = THEMES.findIndex((t) => t.id === themeId);
    const next = THEMES[(i + 1) % THEMES.length];
    setThemeId(next.id);
    showRef.current?.setTheme(next);
  }

  function toggleRecord() {
    const canvas = canvasRef.current;
    const show = showRef.current;
    if (!canvas || !show) return;
    const current = recRef.current;
    if (current && current.state === "recording") {
      current.stop();
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      alert("Recording isn't supported in this browser. Use your phone's screen recorder instead.");
      return;
    }
    const mime = [
      "video/mp4;codecs=avc1",
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ].find((m) => MediaRecorder.isTypeSupported(m));
    const stream = canvas.captureStream(30);
    const rec = new MediaRecorder(
      stream,
      mime ? { mimeType: mime, videoBitsPerSecond: 12_000_000 } : undefined
    );
    const chunks: BlobPart[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = () => {
      setRecording(false);
      const type = rec.mimeType || "video/webm";
      const blob = new Blob(chunks, { type });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `drone-show.${type.includes("mp4") ? "mp4" : "webm"}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
    recRef.current = rec;
    rec.start();
    setRecording(true);
    show.restart(); // record one full loop from the start
  }

  return (
    <div className="stage">
      <canvas ref={canvasRef} className="canvas" />

      {!ready && !error && <div className="overlay">Getting the drones ready…</div>}
      {error && (
        <div className="overlay">
          <p>{error}</p>
          <button className="pill" onClick={onExit}>
            Back
          </button>
        </div>
      )}

      {ready && (
        <div className="controls">
          <button className="pill" onClick={onExit}>
            ← Edit
          </button>
          <button className="pill" onClick={() => showRef.current?.restart()}>
            Replay
          </button>
          <button className="pill" onClick={() => showRef.current?.next()}>
            Next
          </button>
          <button className="pill" onClick={cycleTheme}>
            🎨 {themeById(themeId).label}
          </button>
          <button className={`pill ${recording ? "rec" : ""}`} onClick={toggleRecord}>
            {recording ? "■ Stop" : "● Record"}
          </button>
        </div>
      )}
    </div>
  );
}
