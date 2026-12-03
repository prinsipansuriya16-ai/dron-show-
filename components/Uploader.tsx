"use client";

import { useRef, useState } from "react";
import type { ArtMode, ShapeChoice, ShowItem, ShowOptions } from "@/lib/types";
import { THEMES } from "@/lib/themes";
import { SHAPES } from "@/lib/shapes";

const MAX_PHOTOS = 12;

type Props = {
  items: ShowItem[];
  setItems: (items: ShowItem[]) => void;
  heading: string;
  setHeading: (s: string) => void;
  options: ShowOptions;
  setOptions: (o: ShowOptions) => void;
  onStart: () => void;
};

const SHAPE_CHOICES: { id: ShapeChoice; label: string; icon: string }[] = [
  ...SHAPES,
  { id: "mix", label: "Mix", icon: "✦" },
];

const MODES: { id: ArtMode; label: string; hint: string }[] = [
  { id: "fill", label: "Pixel Photo", hint: "Clear full-detail image in glowing drone pixels" },
  { id: "line", label: "Line-art", hint: "Only outlines of hair, face and shoulders" },
];

export default function Uploader({
  items,
  setItems,
  heading,
  setHeading,
  options,
  setOptions,
  onStart,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  function addFiles(files: FileList | null) {
    if (!files) return;
    const next: ShowItem[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      if (items.length + next.length >= MAX_PHOTOS) break;
      next.push({
        id: Math.random().toString(36).slice(2),
        src: URL.createObjectURL(f),
        name: "",
      });
    }
    if (next.length) setItems([...items, ...next]);
    if (input.current) input.current.value = "";
  }

  function remove(id: string) {
    const it = items.find((i) => i.id === id);
    if (it) URL.revokeObjectURL(it.src);
    setItems(items.filter((i) => i.id !== id));
  }

  function rename(id: string, name: string) {
    setItems(items.map((i) => (i.id === id ? { ...i, name } : i)));
  }

  function move(id: string, dir: -1 | 1) {
    const i = items.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= items.length) return;
    const copy = items.slice();
    [copy[i], copy[j]] = [copy[j], copy[i]];
    setItems(copy);
  }

  return (
    <main className="wrap">
      <h1 className="title">Drone Show</h1>
      <p className="sub">Add your photos. Each one becomes a glowing drone portrait.</p>

      <label
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => addFiles(e.target.files)}
          hidden
        />
        <span className="drop-main">Tap to add photos</span>
        <span className="drop-sub">
          Up to {MAX_PHOTOS} photos. They stay on your device and are never uploaded.
        </span>
      </label>

      {items.length > 0 && (
        <ul className="cards">
          {items.map((it, idx) => (
            <li className="card" key={it.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.src} alt={`Photo ${idx + 1}`} className="thumb" />
              <div className="card-body">
                <input
                  className="field"
                  value={it.name}
                  maxLength={18}
                  placeholder="Name under this photo"
                  onChange={(e) => rename(it.id, e.target.value)}
                />
                <div className="card-actions">
                  <button className="mini" onClick={() => move(it.id, -1)} disabled={idx === 0} aria-label="Move earlier">
                    ↑
                  </button>
                  <button
                    className="mini"
                    onClick={() => move(it.id, 1)}
                    disabled={idx === items.length - 1}
                    aria-label="Move later"
                  >
                    ↓
                  </button>
                  <button className="mini danger" onClick={() => remove(it.id)}>
                    Remove
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="opts" aria-label="Show style">
        <div className="opt-group">
          <span className="opt-label">Colour</span>
          <div className="chips">
            {THEMES.map((t) => (
              <button
                key={t.id}
                className="chip"
                aria-pressed={options.theme === t.id}
                onClick={() => setOptions({ ...options, theme: t.id })}
              >
                <span className="swatch" style={{ background: t.swatch }} />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="opt-group">
          <span className="opt-label">Opening shape</span>
          <div className="chips">
            {SHAPE_CHOICES.map((sh) => (
              <button
                key={sh.id}
                className="chip"
                aria-pressed={options.shape === sh.id}
                onClick={() => setOptions({ ...options, shape: sh.id })}
              >
                <span className="icon" aria-hidden>
                  {sh.icon}
                </span>
                {sh.label}
              </button>
            ))}
          </div>
          {options.shape === "mix" && (
            <span className="opt-hint">A different shape for each photo.</span>
          )}
        </div>

        <div className="opt-group">
          <span className="opt-label">Portrait style</span>
          <div className="chips">
            {MODES.map((m) => (
              <button
                key={m.id}
                className="chip"
                aria-pressed={options.mode === m.id}
                onClick={() => setOptions({ ...options, mode: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="opt-hint">{MODES.find((m) => m.id === options.mode)?.hint}</span>
        </div>
      </section>

      <div className="heading-box">
        <label htmlFor="heading" className="heading-label">
          Heading on top of the show
        </label>
        <input
          id="heading"
          className="field"
          value={heading}
          maxLength={40}
          onChange={(e) => setHeading(e.target.value)}
        />
      </div>

      <div className="cta-bar">
        <button className="cta" disabled={items.length === 0} onClick={onStart}>
          {items.length === 0 ? "Add a photo to start" : `Start show ✨ (${items.length})`}
        </button>
      </div>
    </main>
  );
}
