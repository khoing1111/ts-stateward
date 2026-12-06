import { getHeapStatistics, setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

/**
 * The process's heap, as the checker strategies that watch it read it (`checker-strategy.ts`).
 * Injected, so tests give fixed values.
 */
export type HeapReader = {
  /** The most the process's heap may hold (bytes): the process's own limit, not the machine's memory. */
  readonly limitBytes: number;
  /** The heap in use now, garbage not yet collected included (bytes). */
  usedBytes(): number;
  /**
   * The heap in use after a full collection (bytes), which takes a moment; the same as
   * `usedBytes()` where no collection can be forced.
   */
  liveBytes(): number;
};

/**
 * The heap of this process: `v8.getHeapStatistics()`. Undefined where it cannot be watched: where
 * no collection can be forced (`fullCollection`), which is how Bun is told apart (it reports
 * `process.release.name` as "node", and its heap limit is not V8's). The guard and the tight-memory note use it, so they are off there
 * and the plan's slices alone apply.
 */
export function processHeap(): HeapReader | undefined {
  if (process.release.name !== "node") return undefined;
  const collect = fullCollection();
  if (collect === undefined) return undefined;
  return {
    limitBytes: getHeapStatistics().heap_size_limit,
    usedBytes: () => getHeapStatistics().used_heap_size,
    liveBytes: () => {
      collect();
      return getHeapStatistics().used_heap_size;
    },
  };
}

/**
 * A function that runs a full garbage collection, or undefined when none can be had. Node gives
 * one only to a process started with `--expose-gc`; the flag set now takes effect for a new
 * context, which hands out its `gc`, and is unset again. Asked for by `--timing` and by the heap
 * guard (once its cheap test passes).
 */
export function fullCollection(): (() => void) | undefined {
  try {
    setFlagsFromString("--expose-gc");
    const found: unknown = runInNewContext("gc");
    // Back as it was for the contexts made later. This also turns `gc` off for the later contexts
    // of a process that was started with `--expose-gc`: the flag cannot be read back to restore it.
    setFlagsFromString("--no-expose-gc");
    if (typeof found !== "function") return undefined;
    return () => {
      Reflect.apply(found, undefined, []);
    };
  } catch {
    // A runtime without V8 flags: the live heap is not measured.
    return undefined;
  }
}
