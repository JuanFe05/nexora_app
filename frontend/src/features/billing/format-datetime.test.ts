import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "./format-datetime";

describe("formatDateTime", () => {
  it("converts a UTC instant to America/Bogota with the Spanish 12-hour format", () => {
    expect(formatDateTime("2026-12-07T19:57:40.769413Z")).toBe("07/12/2026 02:57:40 p. m.");
  });
  it("crosses midnight backwards (UTC next day, Bogotá previous day)", () => {
    expect(formatDateTime("2026-12-08T03:30:05Z")).toBe("07/12/2026 10:30:05 p. m.");
    expect(formatDateTime("2026-01-01T04:59:59Z")).toBe("31/12/2025 11:59:59 p. m.");
  });
  it("renders 12 a. m. at midnight and 12 p. m. at noon", () => {
    expect(formatDateTime("2026-12-07T05:00:00Z")).toBe("07/12/2026 12:00:00 a. m.");
    expect(formatDateTime("2026-12-07T17:00:00Z")).toBe("07/12/2026 12:00:00 p. m.");
  });
  it("honours the offset of the input and is independent of the server zone", () => {
    expect(formatDateTime("2026-06-03T06:00:00-05:00")).toBe("03/06/2026 06:00:00 a. m.");
  });
  it("returns a dash for empty values and the same text when it cannot be parsed", () => {
    expect(formatDateTime(null)).toBe("—");
    expect(formatDateTime(undefined)).toBe("—");
    expect(formatDateTime("")).toBe("—");
    expect(formatDateTime("no es fecha")).toBe("no es fecha");
  });
});

describe("formatDate", () => {
  it("formats DATE values without shifting the day", () => {
    expect(formatDate("2026-12-01")).toBe("01/12/2026");
    expect(formatDate("1990-02-03")).toBe("03/02/1990");
  });
  it("returns a dash for empty values and unknown shapes unchanged", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("raro")).toBe("raro");
  });
});

describe("bogotaDay", () => {
  it("returns the Bogotá calendar day, not the UTC one", async () => {
    const { bogotaDay } = await import("./format-datetime");
    const lateNight = new Date("2026-12-08T03:30:00Z"); // 22:30 on Dec 7 in Bogotá
    expect(bogotaDay(0, lateNight)).toBe("2026-12-07");
    expect(bogotaDay(-6, lateNight)).toBe("2026-12-01");
    expect(bogotaDay(1, lateNight)).toBe("2026-12-08");
    expect(bogotaDay(-7, new Date("2026-03-03T12:00:00Z"))).toBe("2026-02-24");
  });
});
