import { describe, expect, it } from "vitest";
import { deliveryMomentThisWeek, isValidTimeZone, previousReportingWeek } from "../src/lib/zoned-time";

const HOUR_MS = 3_600_000;

describe("reporting week calculation", () => {
  it("covers the previous Monday through Sunday in UTC", () => {
    const week = previousReportingWeek(new Date("2026-11-11T15:00:00Z"), "UTC");
    expect(week).toEqual({ start: new Date("2026-11-02T00:00:00Z"), end: new Date("2026-11-09T00:00:00Z"), firstDay: "2026-11-02", lastDay: "2026-11-08" });
  });

  it("uses local midnight in the workspace time zone", () => {
    const week = previousReportingWeek(new Date("2026-11-18T12:00:00Z"), "Asia/Tokyo");
    expect(week.start).toEqual(new Date("2026-11-08T15:00:00Z"));
    expect(week.end).toEqual(new Date("2026-11-15T15:00:00Z"));
  });

  it("treats a Monday in the workspace zone as a new week even when it is still Sunday in UTC", () => {
    const week = previousReportingWeek(new Date("2026-11-15T16:00:00Z"), "Asia/Tokyo");
    expect(week.firstDay).toBe("2026-11-09");
  });

  it("spans 169 hours across the autumn daylight-saving change", () => {
    const week = previousReportingWeek(new Date("2026-11-03T15:00:00Z"), "America/New_York");
    expect(week.start).toEqual(new Date("2026-10-26T04:00:00Z"));
    expect(week.end).toEqual(new Date("2026-11-02T05:00:00Z"));
    expect(week.end.getTime() - week.start.getTime()).toBe(169 * HOUR_MS);
  });

  it("spans 167 hours across the spring daylight-saving change", () => {
    const week = previousReportingWeek(new Date("2026-03-10T15:00:00Z"), "America/New_York");
    expect(week.end.getTime() - week.start.getTime()).toBe(167 * HOUR_MS);
  });
});

describe("weekly delivery moment", () => {
  it("is Monday 08:00 local time for the default schedule", () => {
    expect(deliveryMomentThisWeek(new Date("2026-11-04T10:00:00Z"), "America/Los_Angeles", 1, "08:00")).toEqual(new Date("2026-11-02T16:00:00Z"));
  });

  it("puts Sunday at the end of the Monday-based week", () => {
    expect(deliveryMomentThisWeek(new Date("2026-11-04T10:00:00Z"), "UTC", 0, "09:30")).toEqual(new Date("2026-11-08T09:30:00Z"));
  });
});

describe("time zone validation", () => {
  it("accepts IANA zones and rejects unknown ones", () => {
    expect(isValidTimeZone("Europe/Madrid")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});
