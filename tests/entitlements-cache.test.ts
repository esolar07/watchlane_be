import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "../src/lib/prisma";
import { getEntitlements } from "../src/services/entitlements.service";
import { assignPlanToUser } from "../src/services/plan-assignment.service";
import { createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);
afterEach(() => { vi.restoreAllMocks(); });

it("does not cache a plan read that was overtaken by a plan change", async () => {
  const owner = await createUserOnPlan(null);
  const { workspaceId } = await createWorkspaceWithTeam(owner.id);
  const pro = await prisma.plan.findUniqueOrThrow({ where: { slug: "pro" } });
  const readWorkspace = prisma.workspace.findUniqueOrThrow.bind(prisma.workspace) as (args: unknown) => Promise<unknown>;
  // The Stripe webhook assigns the plan after this request has read "no plan" but before it caches the result.
  let planAssigned = false;
  vi.spyOn(prisma.workspace, "findUniqueOrThrow").mockImplementation((async (args: unknown) => {
    const workspace = await readWorkspace(args);
    if (!planAssigned) await assignPlanToUser(owner.id, pro.id);
    planAssigned = true;
    return workspace;
  }) as never);

  await getEntitlements(workspaceId);

  expect((await getEntitlements(workspaceId)).plan?.slug).toBe("pro");
});
