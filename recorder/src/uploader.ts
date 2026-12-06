import { decodeHour, encodeHour, mergeSnapshots, objectKey, type HourBatch } from './archive.js';
import { errText, log } from './log.js';
import type { RecordedSnapshot } from './snapshot.js';
import type { ObjectStore } from './storage.js';

// Writes closed hours to R2. A failed upload is never dropped: the hour stays in memory and is retried with
// backoff (2s doubling up to 5 min) while recording continues. If the object already exists (for example a partial
// hour written just before a restart), the stored snapshots are merged in so nothing already saved is overwritten.
type Job = { key: string; symbol: string; hour: number; snapshots: RecordedSnapshot[]; attempts: number; nextAt: number; lastError: string | null };

export class UploadQueue {
  private jobs = new Map<string, Job>();
  private running: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  uploaded = 0;
  failures = 0;
  lastUploadAt: number | null = null;
  /** Called with the hour's key after it is written, so readers can drop a cached copy. */
  onUploaded: ((key: string) => void) | null = null;

  constructor(private readonly store: ObjectStore, private readonly prefix: string, private readonly now: () => number = Date.now) {}

  enqueue(batch: HourBatch): void {
    if (!batch.snapshots.length) return;
    const key = objectKey(this.prefix, batch.symbol, batch.hour);
    const job = this.jobs.get(key);
    if (job) job.snapshots = mergeSnapshots(job.snapshots, batch.snapshots);
    else this.jobs.set(key, { key, symbol: batch.symbol, hour: batch.hour, snapshots: [...batch.snapshots], attempts: 0, nextAt: 0, lastError: null });
    void this.kick();
  }

  /** Copy of the snapshots of one hour still waiting to upload (read API). */
  peek(symbol: string, hour: number): RecordedSnapshot[] { return this.jobs.get(objectKey(this.prefix, symbol, hour))?.snapshots.slice() ?? []; }

  get pending(): number { return this.jobs.size; }

  status() {
    return {
      pending: [...this.jobs.values()].map(j => ({ key: j.key, snapshots: j.snapshots.length, attempts: j.attempts, lastError: j.lastError })),
      uploaded: this.uploaded, failures: this.failures,
      lastUploadAt: this.lastUploadAt ? new Date(this.lastUploadAt).toISOString() : null,
    };
  }

  /** Process every due job once; resolves when the pass (or the one already running) ends. */
  kick(): Promise<void> {
    if (!this.running) this.running = this.pass().finally(() => { this.running = null; this.schedule(); });
    return this.running;
  }

  private async pass(): Promise<void> {
    {
      const due = [...this.jobs.values()].filter(j => j.nextAt <= this.now()).sort((a, b) => a.hour - b.hour);
      for (const job of due) await this.attempt(job);
    }
  }

  /** Wait until every job is uploaded or the timeout passes (used on shutdown). Retries immediately. */
  async drain(timeoutMs: number): Promise<boolean> {
    const end = this.now() + timeoutMs;
    while (this.jobs.size && this.now() < end) {
      for (const j of this.jobs.values()) j.nextAt = 0;
      await this.kick();
      if (this.jobs.size) await new Promise(r => setTimeout(r, 500));
    }
    return this.jobs.size === 0;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.jobs.size) return;
    const next = Math.min(...[...this.jobs.values()].map(j => j.nextAt));
    this.timer = setTimeout(() => void this.kick(), Math.max(100, next - this.now()));
    this.timer.unref?.();
  }

  private async attempt(job: Job): Promise<void> {
    const snapshots = job.snapshots;
    try {
      let key = job.key, merged = snapshots;
      const existing = await this.store.get(job.key);
      if (existing) {
        try { merged = mergeSnapshots(await decodeHour(existing), snapshots); }
        catch (e) {
          // Never overwrite a file we cannot read; write beside it instead.
          key = objectKey(this.prefix, job.symbol, job.hour, `.${this.now()}`);
          log.warn('existing hour file unreadable, writing alongside', { key: job.key, newKey: key, error: errText(e) });
        }
      }
      await this.store.put(key, await encodeHour(merged));
      // Snapshots added while uploading stay queued for one more pass.
      if (job.snapshots === snapshots) this.jobs.delete(job.key);
      else { job.snapshots = job.snapshots.filter(s => !snapshots.includes(s)); job.attempts = 0; job.nextAt = 0; }
      this.uploaded++; this.lastUploadAt = this.now();
      try { this.onUploaded?.(job.key); } catch { /* a reader hook must never affect uploads */ }
      log.info('hour uploaded', { key, snapshots: merged.length, mergedExisting: merged.length !== snapshots.length });
    } catch (e) {
      job.attempts++; this.failures++; job.lastError = errText(e);
      const delay = Math.min(300_000, 2000 * 2 ** Math.min(job.attempts - 1, 10));
      job.nextAt = this.now() + delay;
      log.error('hour upload failed, keeping it in memory to retry', { key: job.key, attempts: job.attempts, retryInMs: delay, error: job.lastError });
    }
  }
}
