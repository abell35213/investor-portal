"use client";

import { Columns2, SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { photoUrl, type GalleryPhoto } from "@/lib/renovation/display";

type Photo = GalleryPhoto & { width: number | null; height: number | null };

/**
 * One before/after pair. The server renders the two photos side by side, which is also what
 * people without JavaScript get. Once the page runs, it becomes a comparison slider: the before
 * photo is revealed over the after photo up to the slider's position. The slider is a native range
 * input, so arrow keys, Page Up/Down and Home/End work and screen readers announce the value.
 * "Show side by side" switches back; people who ask for reduced motion start there.
 */
export function BeforeAfterSlider({ before, after, title }: { before: Photo; after: Photo; title: string }) {
  const id = useId();
  const [mode, setMode] = useState<"side" | "slider">("side");
  const [position, setPosition] = useState(50);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- enhance after hydration; the server renders side by side
    if (!reduce) setMode("slider");
  }, []);

  const ratio = after.width && after.height ? `${after.width} / ${after.height}` : "4 / 3";

  return (
    <figure className="flex flex-col gap-2" aria-labelledby={`${id}-caption`}>
      <figcaption id={`${id}-caption`} className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{title}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={mode === "side"}
          onClick={() => setMode(mode === "side" ? "slider" : "side")}
        >
          {mode === "side" ? <SlidersHorizontal aria-hidden="true" /> : <Columns2 aria-hidden="true" />}
          {mode === "side" ? "Show as slider" : "Show side by side"}
        </Button>
      </figcaption>

      {mode === "side" ? (
        <div className="grid grid-cols-2 gap-2">
          {[before, after].map((p) => (
            <div key={p.id} className="flex flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect */}
              <img src={photoUrl(p.id)} alt={p.alt_text} loading="lazy" className="w-full rounded-md bg-muted object-cover" style={{ aspectRatio: ratio }} />
              <span className="text-sm text-muted-foreground">{p.phase === "before" ? "Before" : "After"}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="relative w-full overflow-hidden rounded-md bg-muted" style={{ aspectRatio: ratio }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect */}
            <img src={photoUrl(after.id)} alt={after.alt_text} className="absolute inset-0 size-full object-cover" />
            {/* eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect */}
            <img
              src={photoUrl(before.id)}
              alt={before.alt_text}
              className="absolute inset-0 size-full object-cover"
              style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
            />
            <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={{ left: `${position}%` }} aria-hidden="true" />
            <span className="absolute top-2 left-2 rounded bg-black/70 px-2 py-0.5 text-xs font-medium text-white" aria-hidden="true">
              Before
            </span>
            <span className="absolute top-2 right-2 rounded bg-black/70 px-2 py-0.5 text-xs font-medium text-white" aria-hidden="true">
              After
            </span>
          </div>
          <label htmlFor={`${id}-range`} className="sr-only">
            Before and after comparison: {title}
          </label>
          <input
            id={`${id}-range`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={position}
            onChange={(e) => setPosition(Number(e.target.value))}
            aria-valuetext={`${position}% of the before photo shown`}
            className="h-11 w-full cursor-ew-resize accent-primary"
          />
        </div>
      )}
    </figure>
  );
}
