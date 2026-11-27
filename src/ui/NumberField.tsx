import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent as RPointerEvent } from 'react';
import { clampToStep, decimalsFor, parseNumber, scrubValue, stepFor } from '../tools/numberField';
import type { StepMods } from '../tools/numberField';
import { useLiveUpdate } from './useLive';

interface Props {
  readonly label: string;
  /** Accessible name, e.g. "Fingertip X". */
  readonly name: string;
  readonly unit?: string;
  /** Current value; polled every animation frame so live values stay in sync while not editing. */
  readonly read: () => number;
  readonly onCommit: (value: number) => void;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly decimals?: number;
  readonly steppers?: boolean;
  readonly labelClass?: string;
  readonly testId?: string;
}

const INVALID_FLASH_MS = 700;
const mods = (e: { shiftKey: boolean; altKey: boolean }): StepMods => ({ shift: e.shiftKey, alt: e.altKey });

/**
 * Precise numeric input: type an exact value, step with the arrow keys or the − / + buttons,
 * or drag the label sideways to scrub. Shift steps ten times finer, Alt a hundred times finer.
 */
export function NumberField(p: Props) {
  const input = useRef<HTMLInputElement>(null);
  const editing = useRef(false);
  const textAtFocus = useRef('');
  const scrub = useRef<{ x: number; start: number } | null>(null);
  const decimals = p.decimals ?? decimalsFor(p.step);
  const range = { min: p.min, max: p.max, decimals };
  const format = (v: number) => v.toFixed(decimals);

  useLiveUpdate(() => {
    if (input.current && !editing.current) input.current.value = format(p.read());
  }, () => `${format(p.read())}|${editing.current}`);

  const apply = (v: number) => p.onCommit(clampToStep(v, range));

  const commitText = () => {
    const el = input.current;
    // Focusing and leaving a field without typing must not commit: a commit can reset a scenario or pause playback.
    if (!el || el.value === textAtFocus.current) return;
    textAtFocus.current = el.value;
    const n = parseNumber(el.value);
    if (n === null) {
      el.dataset.invalid = 'true';
      setTimeout(() => { delete el.dataset.invalid; }, INVALID_FLASH_MS);
      el.value = format(p.read());
      return;
    }
    apply(n);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commitText();
      editing.current = false;
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      editing.current = false;
      e.currentTarget.value = format(p.read());
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = parseNumber(e.currentTarget.value) ?? p.read();
      const next = clampToStep(base + (e.key === 'ArrowUp' ? 1 : -1) * stepFor(p.step, mods(e)), range);
      e.currentTarget.value = format(next);
      textAtFocus.current = e.currentTarget.value;
      p.onCommit(next);
    }
  };

  const onScrubDown = (e: RPointerEvent<HTMLSpanElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub.current = { x: e.clientX, start: p.read() };
  };
  const onScrubMove = (e: RPointerEvent<HTMLSpanElement>) => {
    const s = scrub.current;
    if (s) apply(scrubValue(s.start, e.clientX - s.x, p.step, mods(e)));
  };
  const onScrubEnd = () => { scrub.current = null; };

  const nudge = (dir: 1 | -1) => (e: { shiftKey: boolean; altKey: boolean }) => apply(p.read() + dir * stepFor(p.step, mods(e)));

  return (
    <div className="nf">
      <span
        className={`nf-label ${p.labelClass ?? ''}`}
        title="Drag to scrub · Shift ×0.1 · Alt ×0.01"
        onPointerDown={onScrubDown}
        onPointerMove={onScrubMove}
        onPointerUp={onScrubEnd}
        onPointerCancel={onScrubEnd}
      >
        {p.label}
      </span>
      {p.steppers ? <button className="nf-step" aria-label={`Decrease ${p.name}`} onClick={nudge(-1)}>−</button> : null}
      <input
        ref={input}
        className="nf-input mono"
        type="text"
        inputMode="decimal"
        spellCheck={false}
        autoComplete="off"
        aria-label={p.name}
        data-testid={p.testId}
        onFocus={(e) => { editing.current = true; textAtFocus.current = e.currentTarget.value; e.currentTarget.select(); }}
        onBlur={() => { if (editing.current) commitText(); editing.current = false; }}
        onKeyDown={onKeyDown}
      />
      {p.unit ? <span className="nf-unit">{p.unit}</span> : null}
      {p.steppers ? <button className="nf-step" aria-label={`Increase ${p.name}`} onClick={nudge(1)}>+</button> : null}
    </div>
  );
}
