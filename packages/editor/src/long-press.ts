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
  let fired = 0;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const down = (e: PointerEvent) => {
    cancel();
    if (e.pointerType !== "touch" || !e.isPrimary) return;
    const found = on(e.target);
    if (found === undefined) return;
    start = { x: e.clientX, y: e.clientY };
    const at = start;
    timer = setTimeout(() => {
      timer = undefined;
      fired = Date.now();
      press(found, at);
    }, LONG_PRESS_MS);
  };
  const move = (e: PointerEvent) => {
    if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > WANDER) cancel();
  };
  // What the finger's lifting does after a long press (a click; Android's own menu) is the press's.
  const swallow = (e: Event) => {
    if (!justFired()) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const justFired = () => Date.now() - fired < 800;
  root.addEventListener("pointerdown", down);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerup", cancel);
  root.addEventListener("pointercancel", cancel);
  root.addEventListener("click", swallow, true);
  return {
    justFired,
    stop() {
      cancel();
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerup", cancel);
      root.removeEventListener("pointercancel", cancel);
      root.removeEventListener("click", swallow, true);
    },
  };
}
