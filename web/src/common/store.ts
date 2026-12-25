// What this screen remembers. Some private windows and TV browsers refuse storage, and that must not stop the game.
type Where = "local" | "session";
const box = (w: Where) => (w === "local" ? localStorage : sessionStorage);

export function recall(key: string, where: Where = "local"): string | null {
  try { return box(where).getItem(key); } catch { return null; }
}
/** null forgets it. */
export function remember(key: string, value: string | null, where: Where = "local") {
  try { value === null ? box(where).removeItem(key) : box(where).setItem(key, value); } catch { /* just not remembered */ }
}
