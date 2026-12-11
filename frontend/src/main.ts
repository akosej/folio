import './style.css';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { OpenPDF } from '../wailsjs/go/main/App';
import { spreadPages, lastSpread, spreadForPage } from './book';
import { PageCurl } from './curl';
import { dragProgress, shouldTurn } from './curl-geometry';
import { AutoAdvance, intervalSeconds } from './auto-advance';

GlobalWorkerOptions.workerSrc = workerURL;

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <main>
    <section class="welcome" id="welcome">
      <div class="eyebrow">UN PDF. UNA EXPERIENCIA DISTINTA.</div>
      <h1>Tus documentos,<br>con alma de libro.</h1>
      <p>Abre un PDF y tómate tu tiempo.<br>Pasa sus páginas, igual que en papel.</p>
      <div class="privacy">LECTURA LOCAL · TUS ARCHIVOS NO SE SUBEN</div>
    </section>
    <section id="reader" class="reader" aria-label="Libro PDF" hidden>
      <div id="stage" class="stage">
        <div id="book" class="book" aria-label="Páginas del documento">
          <div class="paper left" id="left"></div><div class="paper right" id="right"></div>
        </div>
      </div>
    </section>
    <dialog id="password-dialog"><form id="password-form"><h2>Este libro tiene contraseña</h2><label for="password">Contraseña del PDF</label><input id="password" type="password" autocomplete="off" required><p id="password-error"></p><div class="dialog-actions"><button type="button" id="cancel-password">Cancelar</button><button class="primary" type="submit">Abrir libro</button></div></form></dialog>
  </main>
  <footer class="app-footer" aria-label="Controles del visor">
    <div class="footer-controls">
      <button id="open" class="primary">Abrir PDF <span aria-hidden="true">↗</span></button>
      <div class="reading-footer" role="group" aria-label="Navegación">
        <button id="previous" class="nav" aria-label="Páginas anteriores">←</button>
        <form id="jump"><label for="page">Página</label><input id="page" inputmode="numeric" value="1" aria-label="Ir a la página"><span id="total"></span></form>
        <button id="next" class="nav" aria-label="Páginas siguientes">→</button>
      </div>
      <div class="auto-controls" role="group" aria-label="Paso automático de páginas">
        <button id="autoplay" aria-pressed="false">▷ Automático</button>
        <label for="interval">Cada</label>
        <input id="interval" type="number" min="1" max="86400" step="1" value="10" aria-label="Intervalo del paso automático en segundos">
        <span>segundos</span>
      </div>
      <label class="motion-control"><input id="motion" type="checkbox"> Sin animaciones</label>
    </div>
    <div class="footer-info">
      <span class="document-name" id="filename">Folio · Abre un PDF para empezar</span>
      <p id="status" class="status" role="status" aria-live="polite"></p>
      <span id="percentage" aria-label="Progreso de lectura">0 %</span>
    </div>
  </footer>
`;

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = el('status');
const book = el('book');
const openButton = el<HTMLButtonElement>('open');
const previous = el<HTMLButtonElement>('previous');
const next = el<HTMLButtonElement>('next');
const pageInput = el<HTMLInputElement>('page');
const motion = el<HTMLInputElement>('motion');
const autoplayButton = el<HTMLButtonElement>('autoplay');
const intervalInput = el<HTMLInputElement>('interval');
let autoPlaying = false;
const autoAdvance = new AutoAdvance(() => {
  if (autoPlaying && pdf && !busy && !loading && !document.hidden) void turn(1);
});
try {
  intervalInput.value = String(intervalSeconds(localStorage.getItem('folio.interval') ?? '') ?? 10);
} catch { /* El intervalo sigue siendo configurable durante esta sesión sin almacenamiento. */ }
const passwordDialog = el<HTMLDialogElement>('password-dialog');
let pdf: PDFDocumentProxy | null = null;
let activeTask: PDFDocumentLoadingTask | null = null;
let spread = 0;
let busy = false;
let loading = false;
let pageAspect = 1 / Math.SQRT2;
let renderWidth = 0;
let renderHeight = 0;
let passwordReply: ((password: string) => void) | null = null;
let cancelLoading: (() => void) | null = null;
type DragGesture = {
  pointer: number; startX: number; startY: number; direction: number;
  corner: number; progress: number; lift: number; released: boolean;
  commit: boolean; effect?: PageCurl; release?: () => void;
};
let activeDrag: DragGesture | null = null;
const cache = new Map<number, HTMLCanvasElement>();
motion.checked = matchMedia('(prefers-reduced-motion: reduce)').matches;

function controls() {
  previous.disabled = busy || loading || !pdf || spread === 0;
  next.disabled = busy || loading || !pdf || spread === lastSpread(pdf.numPages);
  pageInput.disabled = busy || loading || !pdf;
  openButton.disabled = busy || loading;
  const atEnd = !!pdf && spread >= lastSpread(pdf.numPages);
  if (atEnd) autoPlaying = false;
  autoplayButton.disabled = !pdf || loading || atEnd;
  autoplayButton.textContent = autoPlaying ? 'Ⅱ Pausar' : '▷ Automático';
  autoplayButton.setAttribute('aria-pressed', String(autoPlaying));
  autoAdvance.reset(autoPlaying && pdf && !busy && !loading && !document.hidden ? intervalSeconds(intervalInput.value) : null);
}

function dimensions() {
  const stage = el('stage');
  const availableHeight = Math.max(40, stage.clientHeight - 20);
  const width = Math.max(30, Math.min((stage.clientWidth - 24) / 2, availableHeight * pageAspect));
  const height = width / pageAspect;
  if (Math.abs(width - renderWidth) > 2 || Math.abs(height - renderHeight) > 2) {
    cache.clear();
    renderWidth = width;
    renderHeight = height;
  }
  book.style.width = width * 2 + 'px';
  book.style.height = height + 'px';
}

async function canvasFor(pageNumber: number): Promise<HTMLCanvasElement> {
  const cached = cache.get(pageNumber);
  if (cached) return cached;
  const page = await pdf!.getPage(pageNumber);
  const original = page.getViewport({ scale: 1 });
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const scale = Math.min(renderWidth / original.width, renderHeight / original.height) * ratio;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Página ' + pageNumber + ' del PDF');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo crear la superficie de lectura.');
  await page.render({ canvasContext: context, canvas, viewport }).promise;
  page.cleanup();
  cache.set(pageNumber, canvas);
  return canvas;
}

function fillPaper(side: HTMLElement, number: number | null, canvas?: HTMLCanvasElement) {
  side.replaceChildren();
  side.classList.toggle('blank', number === null);
  if (canvas) side.append(canvas);
  if (number !== null) {
    const label = document.createElement('span');
    label.className = 'page-number';
    label.textContent = String(number);
    side.append(label);
  }
}

async function renderSpread(target: number, direction = 0, gesture?: DragGesture) {
  if (!pdf || busy) return;
  busy = true;
  controls();
  const previousStatus = status.textContent;
  let effect: PageCurl | undefined;
  status.textContent = 'Preparando páginas…';
  try {
    dimensions();
    const pages = spreadPages(target, pdf.numPages);
    const canvases = await Promise.all(pages.map(n => n === null ? undefined : canvasFor(n)));
    const movingSide = el(direction >= 0 ? 'right' : 'left');
    const source = movingSide.querySelector('canvas') ?? undefined;
    const sourcePage = spreadPages(spread, pdf.numPages)[direction >= 0 ? 1 : 0];
    if (direction && Math.abs(target - spread) === 1 && !motion.checked) {
      effect = new PageCurl(book, source, canvases[direction > 0 ? 0 : 1], direction, gesture?.corner ?? 1);
      // Reveal the next page underneath, while the opposite page stays in place.
      fillPaper(movingSide, pages[direction > 0 ? 1 : 0], canvases[direction > 0 ? 1 : 0]);
    }
    if (gesture) {
      gesture.effect = effect;
      effect?.draw(gesture.progress, gesture.lift);
      if (!gesture.released) await new Promise<void>(resolve => { gesture.release = resolve; });
      await effect?.animateTo(gesture.commit ? 1 : 0);
      if (!gesture.commit) {
        fillPaper(movingSide, sourcePage, source);
        status.textContent = previousStatus;
        return;
      }
    } else {
      await effect?.animateTo(1);
    }
    fillPaper(el('left'), pages[0], canvases[0]);
    fillPaper(el('right'), pages[1], canvases[1]);
    effect?.remove();
    effect = undefined;
    spread = target;
    pageInput.value = String(pages[0] ?? pages[1] ?? 1);
    el('percentage').textContent = Math.round(Math.min(pdf.numPages, pages[1] ?? pages[0] ?? 1) / pdf.numPages * 100) + ' %';
    status.textContent = 'Página' + (pages[0] && pages[1] ? 's ' + pages[0] + '–' + pages[1] : ' ' + (pages[0] ?? pages[1])) + ' de ' + pdf.numPages;
    // Keep only the current spread and its immediate neighbours.
    const keep = new Set([target - 1, target, target + 1].flatMap(s => s < 0 ? [] : spreadPages(s, pdf!.numPages)).filter(n => n !== null));
    for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
    for (const neighbour of [target + 1, target - 1]) {
      if (neighbour < 0 || neighbour > lastSpread(pdf.numPages)) continue;
      for (const number of spreadPages(neighbour, pdf.numPages)) if (number !== null) await canvasFor(number);
    }
  } catch (error) {
    autoPlaying = false;
    status.textContent = 'No se pudo mostrar la página. ' + message(error);
  } finally {
    effect?.remove();
    if (gesture && activeDrag === gesture) {
      activeDrag = null;
      if (book.hasPointerCapture(gesture.pointer)) book.releasePointerCapture(gesture.pointer);
    }
    busy = false;
    controls();
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function open() {
  if (loading || busy) return;
  autoPlaying = false;
  loading = true;
  controls();
  try {
    const selected = await OpenPDF();
    if (!selected) return;
    status.textContent = 'Abriendo tu libro…';
    const task = getDocument({ url: selected.url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, iccUrl: '/pdfjs/iccs/', standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/' });
    cancelLoading = () => { void task.destroy(); };
    task.onPassword = (reply: (password: string) => void, reason: number) => {
      passwordReply = reply;
      el('password-error').textContent = reason === 2 ? 'Contraseña incorrecta. Inténtalo de nuevo.' : '';
      el<HTMLInputElement>('password').value = '';
      if (!passwordDialog.open) passwordDialog.showModal();
      el('password').focus();
    };
    let document: PDFDocumentProxy;
    try { document = await task.promise; }
    catch (error) { await task.destroy(); throw error; }
    finally {
      passwordReply = null;
      cancelLoading = null;
      if (passwordDialog.open) passwordDialog.close();
    }
    if (activeTask) await activeTask.destroy();
    activeTask = task;
    pdf = document;
    const cover = await pdf.getPage(1);
    const viewport = cover.getViewport({ scale: 1 });
    pageAspect = viewport.width / viewport.height;
    cover.cleanup();
    spread = 0;
    cache.clear();
    el('filename').textContent = selected.name;
    el('welcome').hidden = true;
    el('reader').hidden = false;
    el('total').textContent = '/ ' + pdf.numPages;
    await renderSpread(0);
    next.focus();
  } catch (error) {
    status.textContent = 'No se pudo abrir el PDF. ' + message(error);
  } finally { loading = false; controls(); }
}

async function turn(direction: number) {
  if (!pdf || busy || loading) return;
  const target = spread + direction;
  if (target >= 0 && target <= lastSpread(pdf.numPages)) await renderSpread(target, direction);
}

function validateInterval(): boolean {
  const seconds = intervalSeconds(intervalInput.value);
  intervalInput.setCustomValidity(seconds === null ? 'Introduce un intervalo entero entre 1 y 86400 segundos.' : '');
  intervalInput.setAttribute('aria-invalid', String(seconds === null));
  if (seconds === null) {
    autoPlaying = false;
    intervalInput.reportValidity();
  }
  return seconds !== null;
}
autoplayButton.onclick = () => {
  if (autoPlaying) autoPlaying = false;
  else if (validateInterval() && pdf && spread < lastSpread(pdf.numPages)) autoPlaying = true;
  controls();
};
intervalInput.oninput = () => {
  intervalInput.setCustomValidity('');
  intervalInput.removeAttribute('aria-invalid');
  // Do not let a pending timeout turn a page while the interval is being edited.
  autoAdvance.reset(null);
};
intervalInput.onchange = () => {
  if (validateInterval()) {
    try { localStorage.setItem('folio.interval', String(intervalSeconds(intervalInput.value))); }
    catch { status.textContent = 'El intervalo se aplicará, pero no se pudo guardar para la próxima sesión.'; }
  }
  controls();
};
document.addEventListener('visibilitychange', controls);
window.addEventListener('pagehide', () => { autoAdvance.reset(null); });

openButton.onclick = open;
previous.onclick = () => { void turn(-1); };
next.onclick = () => { void turn(1); };
el('jump').onsubmit = event => {
  event.preventDefault();
  if (!pdf || busy) return;
  const target = spreadForPage(pageInput.value, pdf.numPages);
  if (target === null) { status.textContent = 'Escribe una página entre 1 y ' + pdf.numPages + '.'; return; }
  void renderSpread(target, Math.sign(target - spread));
};
el('password-form').onsubmit = event => {
  event.preventDefault();
  passwordReply?.(el<HTMLInputElement>('password').value);
  el<HTMLInputElement>('password').value = '';
  passwordDialog.close();
};
el('cancel-password').onclick = () => { cancelLoading?.(); passwordDialog.close(); };
passwordDialog.oncancel = () => { cancelLoading?.(); };
document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || passwordDialog.open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    void turn(event.key === 'ArrowRight' ? 1 : -1);
  }
});
book.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !pdf || busy || loading || activeDrag) return;
  const rect = book.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  // Only the outer edges can grab a sheet; the centre remains a reading surface.
  if (x > .18 && x < .82) return;
  const direction = x >= .82 ? 1 : -1;
  const target = spread + direction;
  if (target < 0 || target > lastSpread(pdf.numPages)) return;
  const gesture: DragGesture = {
    pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
    direction, corner: event.clientY - rect.top < rect.height / 2 ? 0 : 1,
    progress: 0, lift: 0, released: false, commit: false,
  };
  activeDrag = gesture;
  book.setPointerCapture(event.pointerId);
  event.preventDefault();
  void renderSpread(target, direction, gesture);
});
book.addEventListener('pointermove', event => {
  const gesture = activeDrag;
  if (!gesture || gesture.pointer !== event.pointerId || gesture.released) return;
  gesture.progress = dragProgress(gesture.startX, event.clientX, book.clientWidth / 2, gesture.direction);
  gesture.lift = Math.max(-book.clientHeight * .2, Math.min(book.clientHeight * .2, event.clientY - gesture.startY));
  gesture.effect?.draw(gesture.progress, gesture.lift);
});
function releaseDrag(event: PointerEvent, cancelled: boolean) {
  const gesture = activeDrag;
  if (!gesture || gesture.pointer !== event.pointerId || gesture.released) return;
  gesture.released = true;
  const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
  gesture.progress = dragProgress(gesture.startX, event.clientX, book.clientWidth / 2, gesture.direction);
  gesture.commit = shouldTurn(gesture.progress, distance, cancelled);
  gesture.release?.();
}
book.addEventListener('pointerup', event => { releaseDrag(event, false); });
book.addEventListener('pointercancel', event => { releaseDrag(event, true); });
book.addEventListener('lostpointercapture', event => { releaseDrag(event, true); });
let resizeTimer: ReturnType<typeof setTimeout>;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (pdf && !busy && !loading) void renderSpread(spread); }, 180);
});
controls();
