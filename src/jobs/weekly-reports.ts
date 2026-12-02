import { generateDueWeeklyReports } from "../services/weekly-report-generation.service";
import { processDueDeliveries } from "../services/report-delivery.service";

export async function runWeeklyReportCycle(now: Date = new Date()): Promise<void> {
  const generated = await generateDueWeeklyReports(now);
  const attempted = await processDueDeliveries(now);
  if (generated > 0 || attempted > 0) console.log(`[weekly-reports] Generated ${generated} report(s), attempted ${attempted} delivery(ies)`);
}
