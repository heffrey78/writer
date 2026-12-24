/*
 * Finding `[…](…)` and its like in text of any length. As one regular expression, `\[[^\]]*\]\(…\)`
 * reads to the end of the line again from every `[` that nothing closes, so a long line of them takes
 * minutes. Here each stretch of text is read once, and what's found is what the expression finds.
 */

/** What to look for: `open`, some text, then `close` and what follows it. */
export interface BracketRule {
  /** What starts it, such as `![`. */
  open: string;
  /** Global: what ends the text inside, either the closing bracket or what can't be inside (a new line). */
  stop: RegExp;
  /** Sticky, at the stop: the closing bracket, and what starts the target. */
  close: RegExp;
  /** Global: the first thing that isn't the target's. Without it there's no target, and `rest` is read at once. */
  targetEnd?: RegExp;
  /** Sticky, after the target. */
  rest?: RegExp;
  /** Whether the text inside may be empty. */
  empty: boolean;
}

export interface Bracketed {
  start: number;
  end: number;
  /** The text inside the brackets. */
  inside: string;
  target: string;
  targetStart: number;
  /** What `close` and `rest` matched. */
  close: RegExpExecArray;
  rest?: RegExpExecArray;
}

function at(re: RegExp, text: string, index: number): RegExpExecArray | null {
  re.lastIndex = index;
  return re.exec(text);
}

export function* bracketed(text: string, rule: BracketRule): Generator<Bracketed> {
  if (!text.includes(rule.open)) return;
  /** Where the text not yet read starts: after the last stop, or the last one found. */
  let from = 0;
  /** A target read to here had the wrong thing after it, and so has any that ends here. */
  let wrongTo = -1;
  for (;;) {
    const stop = at(rule.stop, text, from);
    if (!stop) return;
    const segment = from;
    from = stop.index + stop[0].length;
    const opened = text.slice(segment, stop.index).indexOf(rule.open);
    if (opened < 0) continue;
    const start = segment + opened;
    const inside = text.slice(start + rule.open.length, stop.index);
    if (!inside && !rule.empty) continue;
    const close = at(rule.close, text, stop.index);
    if (!close) continue;
    const targetStart = stop.index + close[0].length;
    let end = targetStart;
    let rest: RegExpExecArray | undefined;
    if (rule.targetEnd) {
      if (targetStart < wrongTo) continue;
      end = at(rule.targetEnd, text, targetStart)?.index ?? text.length;
    }
    const target = text.slice(targetStart, end);
    if (rule.rest) {
      const found = at(rule.rest, text, end);
      if (!found) {
        wrongTo = end;
        continue;
      }
      rest = found;
      end += found[0].length;
    }
    yield { start, end, inside, target, targetStart, close, ...(rest ? { rest } : {}) };
    from = end;
  }
}

/** `text` with each one found replaced by what `to` gives for it. */
export function replaceBracketed(text: string, rule: BracketRule, to: (found: Bracketed) => string): string {
  let out = "";
  let from = 0;
  for (const found of bracketed(text, rule)) {
    out += text.slice(from, found.start) + to(found);
    from = found.end;
  }
  return from ? out + text.slice(from) : text;
}

/** `text` without the characters in `chars` at its end. (`/x+$/` starts again at every x of a run that isn't at the end.) */
export function withoutTrailing(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}
