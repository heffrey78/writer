import { desktop, shellCopyPicture, shellSavePicture } from "../desktop.ts";
import { onAndroid } from "../platform.ts";

/*
 * A picture out of Writer (#371): Copy picture puts it on the system clipboard as an image, and Save
 * a copy… keeps it where the writer chooses. Each host has its way: the desktop app's shell (the
 * clipboard as a PNG, a save dialog), Android's (the clipboard and the share sheet, through the
 * app's own commands), and a browser's (the async Clipboard API, as a PNG; a download).
 */

/** One of the Android app's picture operations (`pictures` in packages/mobile/src-tauri). */
async function phone(op: "copyPicture" | "sharePicture", args: { data: string; name: string }): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("pictures", { op, args });
}

async function base64(blob: Blob): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("The picture couldn't be read."));
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
}

async function bytesOf(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("The picture couldn't be read: it may have been moved or deleted.");
  return response.blob();
}

/** The picture as a PNG: what every clipboard takes. */
async function png(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture couldn't be copied."))), "image/png"));
  } finally {
    bitmap.close();
  }
}

/** Put the picture at `url` (its file's `name`: "map.jpg") on the system clipboard as an image. */
export async function copyPicture(url: string, name: string): Promise<void> {
  if (desktop) {
    await shellCopyPicture(await base64(await png(await bytesOf(url))));
    return;
  }
  if (onAndroid) return phone("copyPicture", { data: await base64(await bytesOf(url)), name });
  if (!navigator.clipboard?.write || typeof ClipboardItem !== "function") throw new Error("This browser can't copy pictures.");
  // The item's promise, given at once, keeps the click that asked for it: WebKit wants that.
  await navigator.clipboard.write([new ClipboardItem({ "image/png": bytesOf(url).then(png) })]);
}

/** What Save a copy… did: kept where the writer chose, handed to Android's share sheet, downloaded, or cancelled. */
export type Saved = "saved" | "shared" | "downloaded" | "cancelled";

/** Keep a copy of the picture at `url` outside the book, as `name` ("map.jpg"). */
export async function savePictureCopy(url: string, name: string): Promise<Saved> {
  if (desktop) return (await shellSavePicture(name, await base64(await bytesOf(url)))) ? "saved" : "cancelled";
  if (onAndroid) {
    await phone("sharePicture", { data: await base64(await bytesOf(url)), name });
    return "shared";
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await bytesOf(url));
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return "downloaded";
}
