export function intervalSeconds(value: string): number | null {
  if (!/^[0-9]+$/.test(value.trim())) return null;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= 86400 ? seconds : null;
}

// One timeout per settled spread; never queue turns while a sheet is moving.
export class AutoAdvance {
  private timer: ReturnType<typeof setTimeout> | undefined;

  private advance: () => void;

  constructor(advance: () => void) { this.advance = advance; }

  reset(seconds: number | null) {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (seconds !== null) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.advance();
      }, seconds * 1000);
    }
  }
}
