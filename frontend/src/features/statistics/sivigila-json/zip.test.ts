import { describe, expect, it } from "vitest";
import { crc32, createZip } from "./zip";

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("createZip", () => {
  it("writes every entry with its name, data and an end-of-central-directory record", async () => {
    const blob = createZip([
      { name: "Contributivo/a.json", data: new TextEncoder().encode("{}") },
      { name: "Subsidiado/b.json", data: new TextEncoder().encode("[]") },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("PK\u0003\u0004")).toBe(true);
    expect(text).toContain("Contributivo/a.json");
    expect(text).toContain("Subsidiado/b.json");
    const eocd = bytes.length - 22;
    expect(new DataView(bytes.buffer).getUint32(eocd, true)).toBe(0x06054b50);
    expect(new DataView(bytes.buffer).getUint16(eocd + 10, true)).toBe(2);
  });
});
