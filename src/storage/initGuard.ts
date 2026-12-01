/**
 * Deduplicate and memoize storage initialization while allowing a failed
 * initialization attempt to retry on subsequent calls.
 */
export function createInitGuard(
  init: () => Promise<void>,
  initiallyReady: boolean = false
): () => Promise<void> {
  let initialized = initiallyReady;
  let initPromise: Promise<void> | null = null;

  return async () => {
    if (initialized) return;
    if (!initPromise) {
      initPromise = init()
        .then(() => {
          initialized = true;
        })
        .catch((error) => {
          initPromise = null;
          throw error;
        });
    }
    await initPromise;
  };
}
