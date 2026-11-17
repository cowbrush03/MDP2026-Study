/** 같은 장치의 미전송 명령은 최신 한 개만 유지하고 전송 순서를 보장한다. */
export class LatestCommandQueue<T> {
  private pending: T | undefined;
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastSentAt = -Infinity;
  private disposed = false;
  private send: (command: T) => Promise<void>;
  private onError: (error: unknown) => void;
  private intervalMs: number;

  constructor(
    send: (command: T) => Promise<void>,
    onError: (error: unknown) => void,
    intervalMs = 100,
  ) {
    this.send = send;
    this.onError = onError;
    this.intervalMs = intervalMs;
  }

  enqueue(command: T) {
    if (this.disposed) return;
    this.pending = command;
    this.pump();
  }

  private pump() {
    if (this.disposed || this.busy || this.timer || this.pending === undefined) return;
    const delay = this.intervalMs - (Date.now() - this.lastSentAt);
    if (delay > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.pump();
      }, delay);
      return;
    }
    const command = this.pending;
    this.pending = undefined;
    this.busy = true;
    this.lastSentAt = Date.now();
    void this.send(command).catch(this.onError).finally(() => {
      this.busy = false;
      this.pump();
    });
  }

  dispose() {
    this.disposed = true;
    this.pending = undefined;
    clearTimeout(this.timer);
  }
}
