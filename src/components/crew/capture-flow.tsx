"use client";

import { Camera, Check, ChevronLeft, ImagePlus, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { setScopeStatusAction } from "@/app/(app)/crew/actions";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { compressPhoto, UnreadablePhotoError } from "@/lib/crew/compress";
import { PHASE_LABEL, PHOTO_PHASES, type PhotoPhase } from "@/lib/photos/sizing";
import { COMMON_ROOMS, groupByRoom, SCOPE_STATUS_LABEL, type ScopeStatus } from "@/lib/renovation/display";

import { useUploadQueue } from "./upload-queue-provider";

export type CaptureScopeItem = { id: string; room: string; category: string; description: string; status: ScopeStatus; sort_order: number };

type Target = { kind: "scope"; item: CaptureScopeItem } | { kind: "room"; room: string };
type Shot = { key: string; blob: Blob; url: string };
type Step = "phase" | "target" | "camera";

const STEP_NUMBER: Record<Step, number> = { phase: 1, target: 2, camera: 3 };

/**
 * The crew capture flow for one property: Phase, then Room or scope item, then Camera. Photos are
 * compressed on the phone (2000 px, JPEG 80, no EXIF) and handed to the upload queue, which saves
 * them on the phone and uploads them when it can. Each step moves keyboard and screen-reader
 * focus to its heading.
 */
export function CaptureFlow({ property, scope }: { property: { id: string; label: string }; scope: CaptureScopeItem[] }) {
  const [step, setStep] = useState<Step>("phase");
  const [phase, setPhase] = useState<PhotoPhase | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const heading =
    step === "phase" ? "What stage is this?" : step === "target" ? "Which room or work item?" : "Take photos";

  return (
    <section aria-labelledby="capture-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">Step {STEP_NUMBER[step]} of 3</p>
        <h2 id="capture-heading" ref={headingRef} tabIndex={-1} className="text-xl font-semibold outline-none">
          {heading}
        </h2>
        {phase && step !== "phase" && (
          <p className="text-sm">
            {PHASE_LABEL[phase]}
            {target && step === "camera" && <> · {target.kind === "scope" ? `${target.item.room}: ${target.item.description}` : target.room}</>}
          </p>
        )}
      </div>

      {step !== "phase" && (
        <Button type="button" variant="ghost" className="w-fit" onClick={() => setStep(step === "camera" ? "target" : "phase")}>
          <ChevronLeft aria-hidden="true" /> Back
        </Button>
      )}

      {step === "phase" && (
        <div className="grid gap-3 sm:grid-cols-3">
          {PHOTO_PHASES.map((p) => (
            <Button
              key={p}
              type="button"
              size="lg"
              variant={phase === p ? "default" : "outline"}
              className="min-h-16 text-base"
              onClick={() => {
                setPhase(p);
                setStep("target");
              }}
            >
              {PHASE_LABEL[p]}
            </Button>
          ))}
        </div>
      )}

      {step === "target" && (
        <TargetPicker
          scope={scope}
          onPick={(t) => {
            setTarget(t);
            setStep("camera");
          }}
        />
      )}

      {step === "camera" && phase && target && <CameraStep property={property} phase={phase} target={target} />}
    </section>
  );
}

function TargetPicker({ scope, onPick }: { scope: CaptureScopeItem[]; onPick: (t: Target) => void }) {
  const otherId = useId();
  const [other, setOther] = useState("");
  const scopeRooms = [...new Set(scope.map((s) => s.room))];
  const rooms = [...scopeRooms, ...COMMON_ROOMS.filter((r) => !scopeRooms.some((s) => s.toLowerCase() === r.toLowerCase()))];

  return (
    <div className="flex flex-col gap-6">
      {scope.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="font-semibold">Work items</h3>
          {groupByRoom(scope).map((group) => (
            <div key={group.room} className="flex flex-col gap-2">
              <h4 className="text-sm font-medium text-muted-foreground">{group.room}</h4>
              <ul className="flex flex-col gap-2">
                {group.items.map((item) => (
                  <ScopeRow key={item.id} item={item} onPick={() => onPick({ kind: "scope", item })} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-3">
        <h3 className="font-semibold">Or a room</h3>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {rooms.map((room) => (
            <li key={room}>
              <Button type="button" variant="outline" className="w-full" onClick={() => onPick({ kind: "room", room })}>
                {room}
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (other.trim()) onPick({ kind: "room", room: other.trim().slice(0, 80) });
          }}
        >
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor={otherId}>Another room</Label>
            <Input id={otherId} value={other} maxLength={80} onChange={(e) => setOther(e.target.value)} autoComplete="off" />
          </div>
          <Button type="submit" variant="secondary" disabled={!other.trim()}>
            Use
          </Button>
        </form>
      </div>
    </div>
  );
}

function ScopeRow({ item, onPick }: { item: CaptureScopeItem; onPick: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const mark = (status: "in_progress" | "done") =>
    start(async () => {
      try {
        const result = await setScopeStatusAction({ scopeItemId: item.id, status });
        setMessage({ ok: result.ok, text: result.message });
        if (result.ok) router.refresh();
      } catch {
        setMessage({ ok: false, text: "No signal. Try again when you're connected." });
      }
    });

  return (
    <li className="flex flex-col gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{item.description}</p>
          <p className="text-sm text-muted-foreground">{item.category}</p>
        </div>
        <Badge variant={item.status === "done" ? "default" : "secondary"} className="gap-1 [&_svg]:size-3">
          {item.status === "done" && <Check aria-hidden="true" />}
          {SCOPE_STATUS_LABEL[item.status]}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onPick} aria-label={`Take photos of: ${item.description}`}>
          <Camera aria-hidden="true" /> Photos
        </Button>
        {item.status === "planned" && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => mark("in_progress")} aria-label={`Mark in progress: ${item.description}`}>
            Started
          </Button>
        )}
        {item.status !== "done" && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => mark("done")} aria-label={`Mark done: ${item.description}`}>
            {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Check aria-hidden="true" />} Mark done
          </Button>
        )}
      </div>
      <p role="status" className={message?.ok === false ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
        {message?.text ?? ""}
      </p>
    </li>
  );
}

function CameraStep({ property, phase, target }: { property: { id: string; label: string }; phase: PhotoPhase; target: Target }) {
  const cameraId = useId();
  const libraryId = useId();
  const { ready, enqueue } = useUploadQueue();
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const shotsRef = useRef(shots);
  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  // Free the previews when leaving the step.
  useEffect(() => () => shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url)), []);

  async function addFiles(files: FileList | null, input: HTMLInputElement) {
    if (!files?.length) return;
    setBusy(true);
    setNotice(null);
    const added: Shot[] = [];
    for (const file of Array.from(files)) {
      try {
        const { blob } = await compressPhoto(file);
        added.push({ key: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
      } catch (error) {
        setNotice({ ok: false, text: error instanceof UnreadablePhotoError ? error.message : "That photo couldn't be prepared. Try again." });
      }
    }
    input.value = ""; // the same file can be chosen again
    setShots((s) => [...s, ...added]);
    setBusy(false);
  }

  function remove(key: string) {
    setShots((list) => {
      const gone = list.find((s) => s.key === key);
      if (gone) URL.revokeObjectURL(gone.url);
      return list.filter((s) => s.key !== key);
    });
  }

  async function send() {
    if (!shots.length) return;
    setBusy(true);
    const room = target.kind === "scope" ? target.item.room : target.room;
    try {
      await enqueue(
        shots.map((s) => ({
          id: crypto.randomUUID(),
          propertyId: property.id,
          propertyLabel: property.label,
          scopeItemId: target.kind === "scope" ? target.item.id : null,
          phase,
          room,
          altText: target.kind === "scope" ? `${PHASE_LABEL[phase]} photo: ${room}, ${target.item.description}`.slice(0, 300) : null,
          capturedAt: new Date().toISOString(),
          blob: s.blob,
          sizeBytes: s.blob.size,
        })),
      );
      const n = shots.length;
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      setShots([]);
      setNotice({ ok: true, text: `${n} photo${n === 1 ? "" : "s"} saved on this phone. They upload by themselves, even if the signal drops.` });
    } catch {
      setNotice({ ok: false, text: "The photos couldn't be saved on this phone. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const pickerClass =
    "inline-flex min-h-16 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md px-4 text-base font-medium focus-within:ring-[3px] focus-within:ring-ring/50";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor={cameraId} className={`${pickerClass} bg-primary text-primary-foreground`}>
          <Camera className="size-5" aria-hidden="true" />
          {shots.length ? "Take another photo" : "Take a photo"}
          <input
            id={cameraId}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            disabled={busy}
            onChange={(e) => void addFiles(e.target.files, e.target)}
            data-testid="camera-input"
          />
        </label>
        <label htmlFor={libraryId} className={`${pickerClass} border bg-background`}>
          <ImagePlus className="size-5" aria-hidden="true" />
          Choose from photos
          <input
            id={libraryId}
            type="file"
            accept="image/jpeg,image/png,image/heic,image/heif"
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => void addFiles(e.target.files, e.target)}
          />
        </label>
      </div>

      {busy && <p className="text-sm text-muted-foreground">Preparing…</p>}

      {shots.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" aria-label="Photos ready to upload">
          {shots.map((s, i) => (
            <li key={s.key} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview blob */}
              <img src={s.url} alt={`Photo ${i + 1} ready to upload`} className="aspect-square w-full rounded-md object-cover" />
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="absolute top-1 right-1 size-9"
                onClick={() => remove(s.key)}
                aria-label={`Remove photo ${i + 1}`}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Button type="button" size="lg" disabled={!shots.length || busy || !ready} onClick={() => void send()}>
        {shots.length ? `Upload ${shots.length} photo${shots.length === 1 ? "" : "s"}` : "Upload photos"}
      </Button>

      {notice && (
        <Alert variant={notice.ok ? "success" : "destructive"}>
          {notice.text}
        </Alert>
      )}
    </div>
  );
}
