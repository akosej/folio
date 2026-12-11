export type Point = { x: number; y: number };

export function dragProgress(start: number, current: number, width: number, direction: number): number {
  return Math.max(0, Math.min(1, (start - current) * direction / (2 * width)));
}

export function shouldTurn(progress: number, distance: number, cancelled: boolean): boolean {
  return !cancelled && (progress > .27 || distance < 6);
}

// Clip the sheet by the perpendicular bisector of its original and dragged corner.
export function foldGeometry(width: number, height: number, progress: number, corner: number, lift = 0) {
  const p = Math.max(.00001, Math.min(.99999, progress));
  const original = { x: width, y: corner * height };
  const tip = {
    x: width * (1 - 2 * p),
    y: original.y + (corner === 1 ? -1 : 1) * Math.sin(Math.PI * p) * height * .24 + lift * Math.sin(Math.PI * p),
  };
  const dx = original.x - tip.x;
  const dy = original.y - tip.y;
  const length = Math.hypot(dx, dy);
  const normal = { x: dx / length, y: dy / length };
  const midpoint = { x: (original.x + tip.x) / 2, y: (original.y + tip.y) / 2 };
  const distance = (point: Point) => (point.x - midpoint.x) * normal.x + (point.y - midpoint.y) * normal.y;
  const rectangle = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  const clip = (sign: number) => {
    const result: Point[] = [];
    for (let i = 0; i < rectangle.length; i++) {
      const a = rectangle[i];
      const b = rectangle[(i + 1) % rectangle.length];
      const da = distance(a) * sign;
      const db = distance(b) * sign;
      if (da >= 0) result.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    return result;
  };
  const reflect = (point: Point): Point => {
    const d = distance(point);
    return { x: point.x - 2 * d * normal.x, y: point.y - 2 * d * normal.y };
  };
  return { normal, midpoint, front: clip(-1), folded: clip(1), reflect };
}
