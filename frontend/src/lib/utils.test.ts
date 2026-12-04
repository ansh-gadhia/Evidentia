import { describe, expect, it } from "vitest";
import { cn, formatBytes } from "@/lib/utils";

describe("cn", () => {
  it("merges and dedupes conflicting tailwind classes", () => {
    const hideIt: boolean = [].length > 0;
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("text-sm", hideIt && "hidden", "font-bold")).toBe("text-sm font-bold");
  });
});

describe("formatBytes", () => {
  it("formats byte sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 * 1024 * 5)).toBe("5.0 MB");
  });
});
