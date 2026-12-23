// Only for advisory host measurements. Database reads and storage writes must
// still succeed or fail explicitly. A late answer never changes the result.
export async function measure<T>(probe: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 5000);
      }),
      probe(),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
