import { describe, expect, it } from "vitest";
import { cnpjValido } from "../src/cnpj.js";
import { addDays, brToIso, parseIso, toBcbOdata, toBr, todayBr } from "../src/dates.js";

describe("cnpjValido", () => {
  it("accepts valid numeric CNPJs with or without punctuation", () => {
    expect(cnpjValido("00.000.000/0001-91")).toBe(true);
    expect(cnpjValido("11222333000181")).toBe(true);
  });
  it("accepts the alphanumeric CNPJ (Receita Federal example)", () => {
    expect(cnpjValido("12.ABC.345/01DE-35")).toBe(true);
  });
  it("rejects wrong check digits, repeated digits and bad length", () => {
    expect(cnpjValido("11222333000182")).toBe(false);
    expect(cnpjValido("11111111111111")).toBe(false);
    expect(cnpjValido("1122233300018")).toBe(false);
  });
});

describe("dates", () => {
  it("formats for the BCB APIs", () => {
    const d = parseIso("2026-03-09");
    expect(toBcbOdata(d)).toBe("03-09-2026");
    expect(toBr(d)).toBe("09/03/2026");
    expect(brToIso("09/03/2026")).toBe("2026-03-09");
  });
  it("rejects impossible dates", () => {
    expect(() => parseIso("2026-02-30")).toThrow();
  });
  it("uses Brasília time for today", () => {
    // 01:00 UTC on Dec 2 is still Dec 1 in Brasília (UTC−3)
    expect(todayBr(new Date("2026-12-02T01:00:00Z")).toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(addDays(parseIso("2026-01-01"), -1).toISOString().slice(0, 10)).toBe("2025-12-31");
  });
});
