import type { TrustedWorkerJob, ProcessJobResult } from './job-processor.js';

export type QueueProcessor = (job: TrustedWorkerJob) => Promise<ProcessJobResult>;

/**
 * Target A in-process FIFO queue.
 * Not Redis/Bull — documents accepted residual for single-process workers.
 * Multi-replica shared queue remains OPEN with Contabo/worker topology.
 */
export class InProcessJobQueue {
  private readonly pending: TrustedWorkerJob[] = [];
  private draining = false;

  enqueue(job: TrustedWorkerJob): void {
    this.pending.push(job);
  }

  size(): number {
    return this.pending.length;
  }

  async drain(processor: QueueProcessor): Promise<ProcessJobResult[]> {
    if (this.draining) throw new Error('queue drain already in progress');
    this.draining = true;
    const results: ProcessJobResult[] = [];
    try {
      while (this.pending.length) {
        const job = this.pending.shift()!;
        results.push(await processor(job));
      }
      return results;
    } finally {
      this.draining = false;
    }
  }
}
