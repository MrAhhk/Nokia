import { describe, expect, it } from "vitest";
import { b64urlDecode, b64urlEncode } from "../src/b64url";

describe("b64url", () => {
  it("encodes without padding using the URL alphabet", () => {
    expect(b64urlEncode(new Uint8Array([251, 255, 254]))).toBe("-__-");
    expect(b64urlEncode(new Uint8Array([1]))).toBe("AQ");
    expect(b64urlEncode(new Uint8Array([]))).toBe("");
  });

  it("round trips every length", () => {
    for (let n = 0; n < 40; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
      expect(Array.from(b64urlDecode(b64urlEncode(bytes)))).toEqual(Array.from(bytes));
    }
  });

  it("accepts padded input and rejects other alphabets", () => {
    expect(Array.from(b64urlDecode("AQ=="))).toEqual([1]);
    expect(() => b64urlDecode("a+b/")).toThrow();
    expect(() => b64urlDecode("A")).toThrow();
    expect(() => b64urlDecode("AQ\n")).toThrow();
  });
});
