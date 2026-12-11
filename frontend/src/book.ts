// Spread zero is the cover; subsequent spreads contain even/odd page pairs.
export function spreadPages(spread: number, total: number): [number | null, number | null] {
  if (spread === 0) return [null, total > 0 ? 1 : null];
  const left = spread * 2;
  return [left <= total ? left : null, left + 1 <= total ? left + 1 : null];
}

export function lastSpread(total: number): number {
  return Math.floor(Math.max(0, total) / 2);
}

export function spreadForPage(value: string, total: number): number | null {
  if (!/^[0-9]+$/.test(value.trim())) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= total ? Math.floor(page / 2) : null;
}
