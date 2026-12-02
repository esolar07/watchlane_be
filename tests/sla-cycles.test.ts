import { describe, expect, it } from "vitest";
import { deriveCycles, evaluateCycleOutcome } from "../src/lib/sla-cycles";

const BASE = new Date("2026-11-02T09:00:00Z");
const at = (minutes: number) => new Date(BASE.getTime() + minutes * 60_000);
const message = (id: string, direction: "INBOUND" | "OUTBOUND", minutes: number) => ({ id, direction, sentAt: at(minutes) });

describe("SLA cycle derivation", () => {
  it("opens a cycle on the first inbound and closes it on the first later reply", () => {
    const cycles = deriveCycles([message("in-1", "INBOUND", 0), message("in-2", "INBOUND", 10), message("out-1", "OUTBOUND", 30), message("out-2", "OUTBOUND", 40)]);
    expect(cycles).toEqual([{ openingMessageId: "in-1", receivedAt: at(0), firstResponseAt: at(30) }]);
  });

  it("starts a new cycle when the customer writes again after a reply (reopened conversation)", () => {
    const cycles = deriveCycles([message("in-1", "INBOUND", 0), message("out-1", "OUTBOUND", 30), message("in-2", "INBOUND", 120)]);
    expect(cycles).toEqual([{ openingMessageId: "in-1", receivedAt: at(0), firstResponseAt: at(30) }, { openingMessageId: "in-2", receivedAt: at(120), firstResponseAt: null }]);
  });

  it("ignores outbound messages that precede any inbound message", () => {
    expect(deriveCycles([message("out-0", "OUTBOUND", 0), message("in-1", "INBOUND", 5)])).toEqual([{ openingMessageId: "in-1", receivedAt: at(5), firstResponseAt: null }]);
  });

  it("does not treat an outbound sent at the same instant as a reply", () => {
    expect(deriveCycles([message("in-1", "INBOUND", 0), message("out-1", "OUTBOUND", 0)])[0].firstResponseAt).toBeNull();
  });
});

describe("SLA cycle outcome", () => {
  const deadline = at(60);

  it("is MET when the reply lands on or before the deadline", () => {
    expect(evaluateCycleOutcome(deadline, at(60), at(500))).toMatchObject({ status: "MET", breachDurationSeconds: null, resolvedAt: at(60) });
  });

  it("is BREACHED with a completed duration when the reply is late", () => {
    expect(evaluateCycleOutcome(deadline, at(90), at(500))).toEqual({ status: "BREACHED", breachedAt: deadline, breachDurationSeconds: 1800, resolvedAt: at(90) });
  });

  it("is an ongoing BREACH when there is no reply and the deadline has passed", () => {
    expect(evaluateCycleOutcome(deadline, null, at(61))).toEqual({ status: "BREACHED", breachedAt: deadline, breachDurationSeconds: null, resolvedAt: null });
  });

  it("stays PENDING while there is no reply before the deadline", () => {
    expect(evaluateCycleOutcome(deadline, null, at(30)).status).toBe("PENDING");
  });
});
