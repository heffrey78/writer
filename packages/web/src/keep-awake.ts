import { useEffect } from "react";
import { onAndroid } from "./platform.ts";

/*
 * The screen kept on while a page is read from across a room (a recipe being cooked, #494). In the
 * Android app its shell holds it, beside dictation's own hold; elsewhere the browser's wake lock
 * does, which it lets go whenever the window is hidden, so it's asked for again when it's back.
 * Where neither is there, or it's refused (a low battery), the screen times out as it always does.
 */

/** What the shell was last asked, so each is asked once the one before is done: on, then off. */
let asked: Promise<unknown> = Promise.resolve();
const phone = (on: boolean) => {
  asked = asked.then(() => import("@tauri-apps/api/core")).then(({ invoke }) => invoke("keep_screen_on", { on })).catch(() => {});
};

/** How many hold it on Android. */
let holds = 0;

/** Keep the screen on until the function returned is called. */
export function keepAwake(): () => void {
  if (onAndroid) {
    // The page going away without leaving the view (reloaded) would keep the shell's hold.
    const gone = () => phone(false);
    window.addEventListener("pagehide", gone);
    // The shell has one hold for the page, so it's let go with the last of the page's own (a timer's, #496).
    if (holds++ === 0) phone(true);
    let held = true;
    return () => {
      window.removeEventListener("pagehide", gone);
      if (held && --holds === 0) phone(false);
      held = false;
    };
  }
  let lock: WakeLockSentinel | undefined;
  let done = false;
  const ask = async () => {
    if (done || document.visibilityState !== "visible" || (lock && !lock.released)) return;
    try {
      const got = await navigator.wakeLock?.request("screen");
      // Left while it was being asked for, or asked for twice at once.
      if (done || (lock && !lock.released)) await got?.release();
      else lock = got;
    } catch {
      // Refused: nothing to do about it.
    }
  };
  const back = () => void ask();
  document.addEventListener("visibilitychange", back);
  void ask();
  return () => {
    done = true;
    document.removeEventListener("visibilitychange", back);
    void lock?.release().catch(() => {});
  };
}

/** The screen kept on while the caller is mounted, and `on`. */
export const useKeepAwake = (on = true): void => useEffect(() => (on ? keepAwake() : undefined), [on]);
