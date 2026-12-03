"use client";

import { useState } from "react";
import Uploader from "@/components/Uploader";
import ShowCanvas from "@/components/ShowCanvas";
import { DEFAULT_OPTIONS } from "@/lib/types";
import type { ShowItem, ShowOptions } from "@/lib/types";

export default function Home() {
  const [items, setItems] = useState<ShowItem[]>([]);
  const [heading, setHeading] = useState("hayee baby... ✨");
  const [options, setOptions] = useState<ShowOptions>(DEFAULT_OPTIONS);
  const [playing, setPlaying] = useState(false);

  if (playing) {
    return (
      <ShowCanvas
        items={items}
        heading={heading}
        options={options}
        onExit={() => setPlaying(false)}
      />
    );
  }
  return (
    <Uploader
      items={items}
      setItems={setItems}
      heading={heading}
      setHeading={setHeading}
      options={options}
      setOptions={setOptions}
      onStart={() => setPlaying(true)}
    />
  );
}
