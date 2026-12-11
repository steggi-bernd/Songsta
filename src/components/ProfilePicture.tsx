/**
 * A profile's own round picture on the computer (the user's pick A of 2026-12-04, canvas page "Feinschliff"):
 * a photo from a file, cut to a circle by dragging it and zooming, made a small JPEG that travels with the
 * profile (lib/profiles.ts PICTURE_SIZE). The colour stays for the ring around it, and for any device
 * still showing the initial.
 */
import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Trash2 } from "lucide-react";
import { T } from "../lib/i18n";
import { cropSquare, MAX_PICTURE_CHARS, PICTURE_SIZE } from "../lib/profiles";
import { Slider } from "./Slider";

/** A picture being cut: the photo, and the square of it the circle shows (in its own pixels). */
export interface PictureDraft {
  image: HTMLImageElement;
  left: number;
  top: number;
  side: number;
}

const BOX = 208;
const MAX_ZOOM = 3;

/** Asks for an image file; null when nobody chose one. */
function chooseImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif,image/bmp";
    input.style.display = "none";
    const done = (file: File | null): void => {
      input.remove();
      resolve(file);
    };
    input.addEventListener("change", () => done(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("unreadable"));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("not a picture"));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** The cut as the JPEG that goes into the profile: PICTURE_SIZE square, a lower quality when it's too big. */
export async function pictureFrom(draft: PictureDraft): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_SIZE;
  canvas.height = PICTURE_SIZE;
  const draw = canvas.getContext("2d");
  if (!draw) throw new Error("no canvas");
  draw.imageSmoothingQuality = "high";
  draw.fillStyle = "#000";
  draw.fillRect(0, 0, PICTURE_SIZE, PICTURE_SIZE);
  draw.drawImage(draft.image, draft.left, draft.top, draft.side, draft.side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
  for (const quality of [0.86, 0.72, 0.6]) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= MAX_PICTURE_CHARS) return url;
  }
  throw new Error("too big");
}

/** A live preview of a cut, at any size: the photo placed so the circle shows just that square. */
export function DraftPicture({ draft, size, ring }: { draft: PictureDraft; size: number; ring: string }) {
  const k = size / draft.side;
  return (
    <span
      aria-hidden
      className="block shrink-0 rounded-full bg-black"
      style={{
        width: size,
        height: size,
        boxShadow: `0 0 0 2px ${ring}`,
        backgroundImage: `url("${draft.image.src}")`,
        backgroundSize: `${draft.image.naturalWidth * k}px ${draft.image.naturalHeight * k}px`,
        backgroundPosition: `${-draft.left * k}px ${-draft.top * k}px`,
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

/**
 * The picture part of the profile dialog. `current`: the profile's picture now. `onDraft`: a new cut (and
 * every change to it), "remove" to take the picture away, or null for no change.
 */
export function ProfilePictureField({ current, onDraft }: { current?: string; onDraft: (draft: PictureDraft | "remove" | null) => void }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [move, setMove] = useState({ dx: 0, dy: 0 });
  const [removed, setRemoved] = useState(false);
  const [problem, setProblem] = useState("");
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  const cut = image ? cropSquare(image.naturalWidth, image.naturalHeight, BOX, zoom, move.dx, move.dy) : null;
  useEffect(() => {
    if (image && cut) onDraft({ image, left: cut.left, top: cut.top, side: cut.side });
    // The cut is worked out from these; the callback stays the dialog's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, zoom, move.dx, move.dy]);

  const choose = async (): Promise<void> => {
    const file = await chooseImageFile();
    if (!file) return;
    try {
      const next = await loadImage(file);
      setImage(next);
      setZoom(1);
      setMove({ dx: 0, dy: 0 });
      setRemoved(false);
      setProblem("");
    } catch {
      setProblem(T("That picture can't be read"));
    }
  };
  const remove = (): void => {
    setImage(null);
    setRemoved(true);
    onDraft(current ? "remove" : null);
  };
  const scale = cut ? BOX / cut.side : 1;
  const pill = "flex h-8 items-center gap-1.5 rounded-full bg-ink-hi/[0.08] px-3 text-[12.5px] font-bold text-ink-hi hover:bg-ink-hi/[0.14]";

  return (
    <div>
      <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-dim">{T("Picture")}</p>
      {image && cut ? (
        <>
          <div
            className="relative mt-2 h-[228px] cursor-grab touch-none select-none overflow-hidden rounded-2xl bg-black active:cursor-grabbing"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, dx: cut.dx, dy: cut.dy };
            }}
            onPointerMove={(e) => {
              const from = drag.current;
              if (!from) return;
              const held = cropSquare(image.naturalWidth, image.naturalHeight, BOX, zoom, from.dx + e.clientX - from.x, from.dy + e.clientY - from.y);
              setMove({ dx: held.dx, dy: held.dy });
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            aria-label={T("Drag the photo to place it in the circle")}
          >
            <img
              src={image.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              style={{ width: image.naturalWidth * scale, height: image.naturalHeight * scale, transform: `translate(calc(-50% + ${cut.dx}px), calc(-50% + ${cut.dy}px))` }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-1/2 rounded-full"
              style={{ width: BOX, height: BOX, transform: "translate(-50%, -50%)", boxShadow: "0 0 0 999px rgba(0,0,0,.58), inset 0 0 0 2px rgba(255,255,255,.9)" }}
            />
          </div>
          <div className="mt-3 flex items-center gap-3">
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
            <Slider
              value={(zoom - 1) / (MAX_ZOOM - 1)}
              onChange={(v) => {
                const z = 1 + v * (MAX_ZOOM - 1);
                const held = cropSquare(image.naturalWidth, image.naturalHeight, BOX, z, move.dx, move.dy);
                setZoom(z);
                setMove({ dx: held.dx, dy: held.dy });
              }}
              label={T("Zoom")}
              size="mini"
              className="flex-1"
            />
            <ImageIcon className="h-5 w-5 shrink-0 text-ink-dim" />
          </div>
        </>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void choose()} className={pill}>
          <ImageIcon className="h-3.5 w-3.5" />
          {image || (current && !removed) ? T("Another photo …") : T("Choose a photo …")}
        </button>
        {(image || (current && !removed)) && (
          <button type="button" onClick={remove} className={pill}>
            <Trash2 className="h-3.5 w-3.5" />
            {T("Remove")}
          </button>
        )}
      </div>
      {problem && <p className="mt-2 text-[12.5px] text-red-300">{problem}</p>}
    </div>
  );
}
