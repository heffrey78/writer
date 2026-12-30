/*
 * Tells the page when a timer ends (#496). A browser holds back the timers of a page that's hidden,
 * to once a minute after a while, but not a worker's.
 */

const scope = self as unknown as { onmessage: ((event: MessageEvent<number>) => void) | null; postMessage(message: unknown): void };
let waiting: ReturnType<typeof setTimeout> | undefined;

scope.onmessage = ({ data: ms }) => {
  clearTimeout(waiting);
  if (ms >= 0) waiting = setTimeout(() => scope.postMessage("now"), ms);
};
