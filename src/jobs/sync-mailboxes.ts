import { prisma } from "../lib/prisma";
import type { Prisma } from "../generated/prisma/client";
import { syncMailbox } from "../services/microsoft-mail.service";
import { isWorkspaceOnActivePlan } from "../services/entitlements.service";
import { sweepSlaRecords } from "../services/sla-record-sweep.service";

type SyncableAccount = { id: string; emailAddress: string };

export async function runMailboxSyncCycle(): Promise<void> {
  await syncAllMailboxes();
  await sweepSlaRecords();
}

export async function syncAllMailboxes() {
  try {
    const accounts = await listAccountsOnActivePlans({});
    console.log(`[sync] Starting sync for ${accounts.length} account(s)`);
    await syncAccounts(accounts);
  } catch (err) {
    console.error("[sync] Failed to fetch email accounts:", err);
  }
}

export async function syncUserMailboxes(userId: string) {
  const accounts = await listAccountsOnActivePlans({ userId });
  console.log(`[sync] Starting user sync for ${accounts.length} account(s)`);
  await syncAccounts(accounts);
}

// Suspended workspaces keep their mailboxes and data but are not synced until billing is resolved.
async function listAccountsOnActivePlans(where: Prisma.EmailAccountWhereInput): Promise<SyncableAccount[]> {
  const accounts = await prisma.emailAccount.findMany({ where, select: { id: true, emailAddress: true, team: { select: { workspaceId: true } } } });
  const onActivePlan = await Promise.all(accounts.map((account) => isWorkspaceOnActivePlan(account.team.workspaceId)));
  return accounts.filter((_, index) => onActivePlan[index]);
}

async function syncAccounts(accounts: SyncableAccount[]): Promise<void> {
  for (const account of accounts) {
    try {
      await syncMailbox(account.id);
      console.log(`[sync] Synced ${account.emailAddress}`);
    } catch (err) {
      console.error(`[sync] Failed to sync ${account.emailAddress}:`, err);
    }
  }
}
