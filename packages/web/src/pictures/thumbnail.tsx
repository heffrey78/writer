import { imageUrl, thumbnailUrl } from "@writer/client";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { cn } from "../ui/cn.ts";

/*
 * A picture's thumbnail for the Pictures page (#374): from this device's cache when it's been made
 * (the engine keeps it, Host.cacheDir, never in the book); otherwise made here, from the picture, on a
 * canvas (the same in a browser and Android's webview), shown at once and handed to the cache.
 */

/** Pictures being made into thumbnails at once: a grid's worth would decode hundreds of photos together. */
const AT_ONCE = 3;
let running = 0;
const waiting: (() => void)[] = [];
async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** The picture at `url` drawn `width` wide (no wider than it is), as a JPEG, on white where it's clear. */
async function makeThumbnail(url: string, width: number): Promise<Blob> {
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  await image.decode();
  const w = Math.min(width, image.naturalWidth);
  // A very tall picture is cut to twice the width: the grid shows its top.
  const h = Math.max(1, Math.min(Math.round((image.naturalHeight * w) / image.naturalWidth), w * 2));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, w, h);
  c.imageSmoothingQuality = "high";
  c.drawImage(image, 0, 0, w, (image.naturalHeight * w) / image.naturalWidth);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The thumbnail couldn't be made."))), "image/jpeg", 0.8));
}

/** The width a grid cell's thumbnail is made at: twice the cell's on a sharp screen. */
export const thumbnailWidthFor = (): 192 | 384 => (typeof devicePixelRatio === "number" && devicePixelRatio > 1 ? 384 : 192);

export function Thumbnail({ novelId, path, version, alt, className }: { novelId: string; path: string; version: string; alt: string; className?: string }) {
  const width = thumbnailWidthFor();
  const cached = thumbnailUrl(novelId, path, width, version);
  const [src, setSrc] = useState(cached);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSrc(cached);
    setFailed(false);
  }, [cached]);
  // Not made yet (or the cache was cleared): make it from the picture, show it, and keep it.
  const make = () => {
    const url = imageUrl(novelId, path, version);
    if (!url || src !== cached) return setFailed(true);
    void inTurn(() => makeThumbnail(url, width)).then(
      (blob) => {
        setSrc(URL.createObjectURL(blob));
        void api.keepThumbnail(novelId, path, width, blob).catch(() => {});
      },
      () => setFailed(true),
    );
  };
  useEffect(() => () => void (src?.startsWith("blob:") && URL.revokeObjectURL(src)), [src]);
  if (failed) return <span role="img" aria-label={alt} className={cn("grid place-items-center bg-panel text-xs text-muted", className)}>{alt ? "" : "?"}</span>;
  return <img src={src} alt={alt} loading="lazy" decoding="async" draggable={false} onError={make} className={cn("object-cover", className)} />;
}
