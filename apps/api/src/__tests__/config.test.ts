import { describe, it, expect } from "vitest";
import { loadConfig } from "../config.js";

describe("loadConfig", () => {
  it("returns default port 4000 when PORT is not set", () => {
    const config = loadConfig({});
    expect(config.port).toBe(4000);
  });

  it("parses a custom PORT from env", () => {
    const config = loadConfig({ PORT: "5000" });
    expect(config.port).toBe(5000);
  });

  it("throws on non-numeric PORT", () => {
    expect(() => loadConfig({ PORT: "abc" })).toThrow("Invalid PORT");
  });

  it("throws on PORT out of range (0)", () => {
    expect(() => loadConfig({ PORT: "0" })).toThrow("Invalid PORT");
  });

  it("throws on PORT out of range (99999)", () => {
    expect(() => loadConfig({ PORT: "99999" })).toThrow("Invalid PORT");
  });

  it("reads INFERENCE_URL when provided", () => {
    const config = loadConfig({ INFERENCE_URL: "http://localhost:8000" });
    expect(config.inferenceUrl).toBe("http://localhost:8000");
  });

  it("returns undefined INFERENCE_URL when not provided", () => {
    const config = loadConfig({});
    expect(config.inferenceUrl).toBeUndefined();
  });

  it("uses default databaseUrl, undefined directUrl, and upload limits", () => {
    const config = loadConfig({});
    expect(config.databaseUrl).toContain("postgresql://");
    expect(config.directUrl).toBeUndefined();
    expect(config.maxFileSizeMb).toBe(50);
    expect(config.maxDurationSeconds).toBe(600);
    expect(config.uploadDir).toBeDefined();
  });

  it("parses custom upload size, duration limits, DATABASE_URL, and DIRECT_URL", () => {
    const config = loadConfig({
      MAX_FILE_SIZE_MB: "100",
      MAX_DURATION_SECONDS: "1200",
      DATABASE_URL: "postgresql://user:pass@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&pgbouncer=true&connect_timeout=15",
      DIRECT_URL: "postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require",
    });
    expect(config.maxFileSizeMb).toBe(100);
    expect(config.maxDurationSeconds).toBe(1200);
    expect(config.databaseUrl).toContain("ep-demo-pooler");
    expect(config.directUrl).toBe(
      "postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require"
    );
  });

  it("throws on invalid MAX_FILE_SIZE_MB", () => {
    expect(() => loadConfig({ MAX_FILE_SIZE_MB: "invalid" })).toThrow("Invalid MAX_FILE_SIZE_MB");
    expect(() => loadConfig({ MAX_FILE_SIZE_MB: "-5" })).toThrow("Invalid MAX_FILE_SIZE_MB");
  });

  it("throws on invalid MAX_DURATION_SECONDS", () => {
    expect(() => loadConfig({ MAX_DURATION_SECONDS: "invalid" })).toThrow(
      "Invalid MAX_DURATION_SECONDS"
    );
    expect(() => loadConfig({ MAX_DURATION_SECONDS: "0" })).toThrow("Invalid MAX_DURATION_SECONDS");
  });
});
