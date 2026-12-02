import { prisma } from "../lib/prisma";
import { syncSlaRecordsForThread } from "../services/sla-record.service";
import { sweepSlaRecords } from "../services/sla-record-sweep.service";

const THREAD_BATCH_SIZE = 200;

async function loadThreadIdBatch(afterId: string | undefined): Promise<string[]> {
  const threads = await prisma.thread.findMany({ select: { id: true }, orderBy: { id: "asc" }, take: THREAD_BATCH_SIZE, ...(afterId && { cursor: { id: afterId }, skip: 1 }) });
  return threads.map((thread) => thread.id);
}

export async function backfillSlaRecords(): Promise<number> {
  let processed = 0;
  for (let batch = await loadThreadIdBatch(undefined); batch.length > 0; batch = await loadThreadIdBatch(batch[batch.length - 1])) {
    for (const threadId of batch) await syncSlaRecordsForThread(threadId);
    processed += batch.length;
  }
  await sweepSlaRecords();
  return processed;
}

if (require.main === module) {
  backfillSlaRecords()
    .then((count) => { console.log(`SLA records backfilled for ${count} thread(s)`); process.exit(0); })
    .catch((err) => { console.error("SLA backfill failed:", err); process.exit(1); });
}
