/**
 * Sends a trainer's commands one at a time, no faster than it takes them.
 * Each kind of command keeps only its latest value while it waits: a grade
 * queued behind another is replaced, not sent late. Commands that must come
 * first (unlocking, a mode switch) go before any waiting one.
 */
export class CommandPacer {
  private busy = false;
  /** Counts the writes: a late end of one already answered is ignored */
  private sent = 0;
  private readonly first: Uint8Array[] = [];
  private readonly latest = new Map<string, Uint8Array>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(
    private readonly write: (command: Uint8Array) => Promise<void>,
    /**
     * ms to wait after a write: until the answer when the trainer gives one
     * (`answered` ends it sooner), or the pace it can take otherwise
     */
    private readonly waitMs: number,
  ) {}

  /** Before anything waiting, in the order given */
  sendFirst(command: Uint8Array) {
    this.first.push(command);
    this.flush();
  }

  send(kind: string, command: Uint8Array) {
    // Re-inserted: the newest kind goes last
    this.latest.delete(kind);
    this.latest.set(kind, command);
    this.flush();
  }

  /** The trainer answered the command in flight */
  answered() {
    if (this.busy) this.release();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private next(): Uint8Array | undefined {
    const first = this.first.shift();
    if (first) return first;
    const [kind, command] = this.latest.entries().next().value ?? [];
    if (kind === undefined) return undefined;
    this.latest.delete(kind);
    return command;
  }

  private flush() {
    if (this.busy || this.stopped) return;
    const command = this.next();
    if (!command) return;
    this.busy = true;
    const id = ++this.sent;
    this.write(command).then(
      () => {
        if (id === this.sent && this.busy)
          this.timer = setTimeout(() => this.release(), this.waitMs);
      },
      () => {
        if (id === this.sent) this.release();
      },
    );
  }

  private release() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.busy = false;
    this.flush();
  }
}
