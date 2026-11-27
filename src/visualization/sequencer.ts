/** Minimal timed-action sequencer driven by the render loop (interruptible, no timers). */

export interface SequenceStep {
  readonly at: number;
  readonly run: () => void;
}

interface Running {
  readonly name: string;
  readonly steps: readonly SequenceStep[];
  t: number;
  next: number;
  readonly onDone?: () => void;
}

let running: Running | null = null;

export function runSequence(name: string, steps: SequenceStep[], onDone?: () => void): void {
  running = { name, steps: [...steps].sort((a, b) => a.at - b.at), t: 0, next: 0, onDone };
}

export function stopSequence(): void {
  running = null;
}

export function activeSequence(): string | null {
  return running?.name ?? null;
}

export function stepSequence(dt: number): void {
  const r = running;
  if (!r) return;
  r.t += dt;
  while (r.next < r.steps.length && r.steps[r.next].at <= r.t) {
    r.steps[r.next].run();
    r.next++;
    if (running !== r) return;
  }
  if (r.next >= r.steps.length) {
    running = null;
    r.onDone?.();
  }
}
