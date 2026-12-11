import { foldGeometry, type Point } from './curl-geometry';

export class PageCurl {
  private canvas = document.createElement('canvas');
  private context: CanvasRenderingContext2D;
  private front: HTMLCanvasElement;
  private back: HTMLCanvasElement;
  progress = 0;

  constructor(
    private book: HTMLElement,
    front: HTMLCanvasElement | undefined,
    back: HTMLCanvasElement | undefined,
    private direction: number,
    private corner: number,
  ) {
    const width = book.clientWidth / 2;
    const height = book.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.ceil(width * 4 * ratio);
    this.canvas.height = Math.ceil(height * 1.8 * ratio);
    this.canvas.className = 'page-curl';
    this.canvas.setAttribute('aria-hidden', 'true');
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('No se pudo dibujar el pliegue de la hoja.');
    this.context = context;
    this.front = this.texture(front, width, height, ratio);
    this.back = this.texture(back, width, height, ratio);
    book.append(this.canvas);
    this.draw(0);
  }

  private texture(source: HTMLCanvasElement | undefined, width: number, height: number, ratio: number) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la hoja.');
    context.fillStyle = '#f7f3e9';
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (source) {
      const scale = Math.min(canvas.width / source.width, canvas.height / source.height);
      const w = source.width * scale;
      const h = source.height * scale;
      context.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    }
    return canvas;
  }

  draw(progress: number, lift = 0) {
    this.progress = Math.max(0, Math.min(1, progress));
    const ctx = this.context;
    const width = this.book.clientWidth / 2;
    const height = this.book.clientHeight;
    const ratio = this.canvas.width / (width * 4);
    ctx.resetTransform();
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.scale(ratio, ratio);
    ctx.translate(width * 2, height * .4);
    ctx.scale(this.direction, 1);
    // Both directions use a local page extending rightwards from the spine.
    const fold = foldGeometry(width, height, this.progress, this.corner, lift);
    const path = (points: Point[]) => {
      ctx.beginPath();
      points.forEach((point, i) => i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
      ctx.closePath();
    };
    const drawTexture = (texture: HTMLCanvasElement, mirrored: boolean) => {
      ctx.save();
      if (mirrored) { ctx.translate(width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(texture, 0, 0, width, height);
      ctx.restore();
    };
    ctx.save();
    path(fold.front);
    ctx.clip();
    drawTexture(this.front, this.direction < 0);
    ctx.restore();

    const reflected = fold.folded.map(fold.reflect);
    const bend = Math.sin(Math.PI * this.progress);
    ctx.save();
    path(reflected);
    ctx.fillStyle = '#f7f3e9';
    ctx.shadowColor = 'rgba(0,0,0,' + (.35 * bend) + ')';
    ctx.shadowBlur = width * .07 * bend;
    ctx.shadowOffsetX = -this.direction * width * .025 * bend;
    ctx.shadowOffsetY = height * .025 * bend;
    ctx.fill();
    ctx.restore();

    ctx.save();
    path(reflected);
    ctx.clip();
    const { x: nx, y: ny } = fold.normal;
    const dot = fold.midpoint.x * nx + fold.midpoint.y * ny;
    ctx.transform(1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * nx * dot, 2 * ny * dot);
    drawTexture(this.back, this.direction > 0);
    ctx.restore();

    // Rounded light/dark band across the diagonal crease gives the fold volume.
    const band = Math.max(2, width * .11 * bend);
    const { midpoint: mid, normal: n } = fold;
    const shade = ctx.createLinearGradient(mid.x - n.x * band, mid.y - n.y * band, mid.x + n.x * band * .25, mid.y + n.y * band * .25);
    shade.addColorStop(0, 'rgba(30,20,8,0)');
    shade.addColorStop(.36, 'rgba(40,28,12,' + (.22 * bend) + ')');
    shade.addColorStop(.72, 'rgba(255,255,255,' + (.6 * bend) + ')');
    shade.addColorStop(1, 'rgba(60,40,12,0)');
    for (const polygon of [fold.front, reflected]) {
      ctx.save();
      path(polygon);
      ctx.clip();
      ctx.fillStyle = shade;
      ctx.fillRect(-width * 2, -height, width * 4, height * 3);
      ctx.restore();
    }
  }

  animateTo(target: number): Promise<void> {
    const from = this.progress;
    const duration = Math.max(160, Math.abs(target - from) * 850);
    const start = performance.now();
    return new Promise(resolve => {
      const frame = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        this.draw(from + (target - from) * (t * t * (3 - 2 * t)));
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  remove() { this.canvas.remove(); }
}
