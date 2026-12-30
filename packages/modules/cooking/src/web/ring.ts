import { create } from "zustand";

/*
 * A timer's ring (#496): three soft notes, every other second until it's answered, made in the page so
 * there's no file to fetch. A page may sound only once it's been touched: starting a timer readies
 * it, and one opened afresh on a timer that has ended rings from the first tap or key.
 */

const EVERY = 2000;
let context: AudioContext | undefined;

/** Whether the device said it can't play the sound: WebKit on Linux, without GStreamer's good plugins. */
export const useSound = create<{ refused: boolean }>(() => ({ refused: false }));
const refused = (is: boolean) => useSound.setState({ refused: is });

/** Ready the sound: called as a timer is started, by a tap or a key. */
export function readySound(): void {
  try {
    context ??= new AudioContext();
    // Before the page is touched, a browser leaves this waiting rather than refusing it.
    if (context.state !== "running") void context.resume().then(() => refused(false), () => refused(true));
  } catch {
    // It still shows, and is said.
    refused(true);
  }
}

function notes(): void {
  if (context?.state !== "running") return;
  [784, 988, 1175].forEach((hertz, i) => {
    const at = context!.currentTime + i * 0.22;
    const note = context!.createOscillator();
    const loud = context!.createGain();
    note.frequency.value = hertz;
    // Swelled and let fade, so it doesn't click.
    loud.gain.setValueAtTime(0.0001, at);
    loud.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
    loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    note.connect(loud).connect(context!.destination);
    note.start(at);
    note.stop(at + 0.42);
  });
}

/** Ring until the function returned is called. */
export function ring(): () => void {
  readySound();
  notes();
  const again = setInterval(notes, EVERY);
  window.addEventListener("pointerdown", readySound, true);
  window.addEventListener("keydown", readySound, true);
  return () => {
    clearInterval(again);
    window.removeEventListener("pointerdown", readySound, true);
    window.removeEventListener("keydown", readySound, true);
  };
}
