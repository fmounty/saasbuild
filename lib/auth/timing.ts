/**
 * LOG-21/40: equalise response times so "unknown email" and "wrong password" (or "no such account"
 * on reset) can't be told apart by how long the server takes. Pads every response to a floor + jitter.
 */
export async function atLeast<T>(ms: number, work: Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await work;
  } finally {
    const remaining = ms + Math.floor(Math.random() * 100) - (Date.now() - start);
    if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
  }
}
