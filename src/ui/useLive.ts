import { useEffect, useRef } from 'react';
import { engine } from '../state/engineRef';

/**
 * Runs `update` on animation frames whenever the engine frame, version or a custom signature changes.
 * Used for DOM-direct HUD updates so per-frame data never triggers React re-renders.
 */
export function useLiveUpdate(update: () => void, extraSig: () => string = () => ''): void {
  const fn = useRef(update);
  fn.current = update;
  const sigFn = useRef(extraSig);
  sigFn.current = extraSig;
  useEffect(() => {
    let raf = 0;
    let last = '';
    const loop = () => {
      const sig = `${engine.viewRevision}|${engine.version}|${engine.store.length}|${sigFn.current()}`;
      if (sig !== last) {
        last = sig;
        fn.current();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
}
