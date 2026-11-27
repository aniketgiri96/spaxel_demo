import { useSyncExternalStore } from 'react';
import { SpaxelEngine } from '../simulation/engine';

/** Single engine instance shared by the scene and the UI (lives outside React). */
export const engine = new SpaxelEngine('approach');

/** Subscribes a component to discrete engine changes. The selector must return a primitive or stable value. */
export function useEngine<T>(selector: (e: SpaxelEngine) => T): T {
  return useSyncExternalStore(
    (cb) => engine.subscribe(cb),
    () => selector(engine),
  );
}
