/*
 * A long press by touch (#371): a finger held still on something for half a second, as a phone's
 * right-click. The click and the browser's own menu that follow the finger's lifting are swallowed,
 * so the long press does one thing. A mouse or a pen is left alone: they right-click.
 */

/** How long a finger is held, and how far it may wander, for a long press. */
export const LONG_PRESS_MS = 500;
const WANDER = 10;

export interface LongPress {
  /** Whether a long press has just fired: the right-click the browser sends after it is the same press. */
  justFired(): boolean;
  stop(): void;
}

/**
 * Watch `root` for long presses on what `on` finds under the finger (a picture, say); `press` is
 * called with it and where the finger is. Returns what stops the watching.
 */
export function watchLongPress<T>(root: HTMLElement, on: (target: EventTarget | null) => T | undefined, press: (found: T, at: { x: number; y: number }) => void): LongPress {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | undefined;
  /** The last finger put down on something, and when: Android's own long press may come before ours. */
  let last: { fire: () => void; time: number } | undefined;
  let fired = 0;
  /** The click of the finger that pressed is still to come: one, before any other finger goes down. */
  let lifting = false;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const down = (e: PointerEvent) => {
    cancel();
    last = undefined;
    if (e.pointerType !== "touch" || !e.isPrimary) return;
    const found = on(e.target);
    if (found === undefined) return;
    start = { x: e.clientX, y: e.clientY };
    const at = start;
    const fire = () => {
      cancel();
      last = undefined;
      fired = Date.now();
      lifting = true;
      press(found, at);
    };
    last = { fire, time: Date.now() };
    timer = setTimeout(fire, LONG_PRESS_MS);
  };
  // Lifted before the half second: a tap. (Android may cancel the pointer as its own long press begins: that keeps `last`.)
  const lifted = () => {
    cancel();
    last = undefined;
  };
  const move = (e: PointerEvent) => {
    if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > WANDER) lifted();
  };
  // What the finger's lifting does after a long press (a click; Android's own menu) is the press's,
  // wherever it lands: the sheet the press opened may be under it. A new touch is the writer's own.
  const swallow = (e: Event) => {
    if (e.type === "click" ? !lifting || !justFired() : !justFired()) return;
    if (e.type === "click") lifting = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const another = () => {
    if (!timer) lifting = false;
  };
  const justFired = () => Date.now() - fired < 800;
  // Android's webview sends its own right-click while the finger's still held, before our half second:
  // it's this long press, a finger's, so it's taken as one (a sheet, not a mouse's menu).
  const early = (e: Event) => {
    if (justFired() || !last || Date.now() - last.time > 1500 || (e as PointerEvent).pointerType === "mouse") return swallow(e);
    e.preventDefault();
    e.stopPropagation();
    last.fire();
  };
  root.addEventListener("pointerdown", down);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerup", lifted);
  root.addEventListener("pointercancel", cancel);
  root.ownerDocument.addEventListener("click", swallow, true);
  root.ownerDocument.addEventListener("pointerdown", another, true);
  root.addEventListener("contextmenu", early, true);
  return {
    justFired,
    stop() {
      cancel();
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerup", lifted);
      root.removeEventListener("pointercancel", cancel);
      root.ownerDocument.removeEventListener("click", swallow, true);
      root.ownerDocument.removeEventListener("pointerdown", another, true);
      root.removeEventListener("contextmenu", early, true);
    },
  };
}
