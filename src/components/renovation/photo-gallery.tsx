"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { PHASE_LABEL, PHOTO_PHASES, type PhotoPhase } from "@/lib/photos/sizing";
import { beforeAfterPairs, filterPhotos, phaseCounts, photoUrl, roomsOf, type GalleryPhoto } from "@/lib/renovation/display";

import { BeforeAfterSlider } from "./before-after-slider";

export type GalleryItem = GalleryPhoto & { width: number | null; height: number | null };

/**
 * Renovation photos: before/after comparisons, then Before, During and After tabs with a room
 * filter. Tabs follow the WAI-ARIA tabs pattern (arrow keys, Home, End). Each thumbnail opens a
 * larger view in a modal dialog with previous and next (also the arrow keys); Escape closes it and
 * focus returns to the thumbnail. Every image carries its alt text.
 */
export function PhotoGallery({ photos }: { photos: GalleryItem[] }) {
  const id = useId();
  const rooms = roomsOf(photos);
  const [room, setRoom] = useState<string | null>(null);
  const counts = phaseCounts(photos, room);
  const [phase, setPhase] = useState<PhotoPhase>(() => PHOTO_PHASES.find((p) => photos.some((ph) => ph.phase === p)) ?? "before");
  const tabRefs = useRef<Record<PhotoPhase, HTMLButtonElement | null>>({ before: null, during: null, after: null });
  const visible = filterPhotos(photos, phase, room);
  const pairs = beforeAfterPairs(photos, room);
  const [open, setOpen] = useState<number | null>(null);

  if (photos.length === 0) {
    return <p className="text-sm text-muted-foreground">Photos appear here as the crew takes them: before, during and after the work.</p>;
  }

  function onTabKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    const i = PHOTO_PHASES.indexOf(phase);
    const next =
      event.key === "ArrowRight" ? PHOTO_PHASES[(i + 1) % 3] : event.key === "ArrowLeft" ? PHOTO_PHASES[(i + 2) % 3] : event.key === "Home" ? PHOTO_PHASES[0] : event.key === "End" ? PHOTO_PHASES[2] : null;
    if (!next) return;
    event.preventDefault();
    setPhase(next);
    setOpen(null);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-6">
      {rooms.length > 1 && (
        <div className="flex max-w-xs flex-col gap-1">
          <Label htmlFor={`${id}-room`}>Room</Label>
          <NativeSelect
            id={`${id}-room`}
            value={room ?? ""}
            onChange={(e) => {
              setRoom(e.target.value || null);
              setOpen(null);
            }}
          >
            <option value="">All rooms</option>
            {rooms.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {pairs.length > 0 && (
        <section aria-labelledby={`${id}-pairs`} className="flex flex-col gap-4">
          <h3 id={`${id}-pairs`} className="font-semibold">
            Before and after
          </h3>
          <div className="grid gap-6 md:grid-cols-2">
            {pairs.map((p) => (
              <BeforeAfterSlider key={p.pairId} before={p.before} after={p.after} title={p.before.room || p.after.room || "Before and after"} />
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-col gap-3">
        <div role="tablist" aria-label="Photos: before, during or after" className="flex gap-1 border-b">
          {PHOTO_PHASES.map((p) => (
            <button
              key={p}
              ref={(el) => {
                tabRefs.current[p] = el;
              }}
              id={`${id}-tab-${p}`}
              type="button"
              role="tab"
              aria-selected={phase === p}
              aria-controls={`${id}-panel`}
              tabIndex={phase === p ? 0 : -1}
              onClick={() => {
                setPhase(p);
                setOpen(null);
              }}
              onKeyDown={onTabKey}
              className={
                "-mb-px min-h-11 border-b-2 px-4 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 " +
                (phase === p ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")
              }
            >
              {PHASE_LABEL[p]} <span className="text-muted-foreground">({counts[p]})</span>
            </button>
          ))}
        </div>
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${phase}`}>
          {visible.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No {PHASE_LABEL[phase].toLowerCase()} photos{room ? ` of the ${room.toLowerCase()}` : ""} yet.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {visible.map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(i)}
                    className="block w-full overflow-hidden rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect */}
                    <img src={photoUrl(p.id, "thumb")} alt={p.alt_text} loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                    <span className="sr-only">, open larger view</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {open !== null && visible[open] && (
        <Lightbox photos={visible} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

function Lightbox({ photos, index, onIndex, onClose }: { photos: GalleryItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const photo = photos[index];

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const go = (delta: number) => onIndex((index + delta + photos.length) % photos.length);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(1);
        if (e.key === "ArrowLeft") go(-1);
      }}
      className="m-auto w-[min(64rem,calc(100vw-2rem))] rounded-lg bg-background p-0 text-foreground backdrop:bg-black/80"
    >
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-semibold">
              {PHASE_LABEL[photo.phase]}
              {photo.room ? ` · ${photo.room}` : ""}
            </h2>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              Photo {index + 1} of {photos.length}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={() => ref.current?.close()} aria-label="Close" autoFocus>
            <X aria-hidden="true" />
          </Button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- served through a permission-checked redirect */}
        <img src={photoUrl(photo.id)} alt={photo.alt_text} className="max-h-[70vh] w-full rounded-md bg-muted object-contain" />
        <p className="text-sm">{photo.alt_text}</p>
        {photos.length > 1 && (
          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={() => go(-1)}>
              <ChevronLeft aria-hidden="true" /> Previous
            </Button>
            <Button type="button" variant="outline" onClick={() => go(1)}>
              Next <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </dialog>
  );
}
