import assert from 'node:assert/strict';
import test from 'node:test';
import { InProcessJobQueue } from './in-process-queue.js';

test('InProcessJobQueue drains FIFO and clears', async () => {
  const q = new InProcessJobQueue();
  q.enqueue({ jobId: 'a', tenantId: 't1', type: 'ping' });
  q.enqueue({ jobId: 'b', tenantId: 't1', type: 'ping' });
  assert.equal(q.size(), 2);
  const order: string[] = [];
  const results = await q.drain(async (job) => {
    order.push(job.jobId);
    return { status: 'applied', tenantId: job.tenantId };
  });
  assert.deepEqual(order, ['a', 'b']);
  assert.equal(results.length, 2);
  assert.equal(q.size(), 0);
});
