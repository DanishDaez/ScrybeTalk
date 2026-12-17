import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Writable } from "node:stream";
import type { Response } from "express";
import {
  LocalStorageProvider,
  streamAudioToResponse,
  getAudioStorageProvider,
  setAudioStorageProvider,
} from "../storage.js";

/**
 * Mock Express Response for testing streamAudioToResponse
 */
class MockExpressResponse extends Writable {
  statusCode: number = 200;
  headers: Record<string, string | number> = {};
  chunks: Buffer[] = [];
  ended: boolean = false;

  constructor() {
    super();
  }

  _write(
    chunk: any,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void
  ): void {
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    callback();
  }

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  setHeader(name: string, value: string | number): this {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  writeHead(code: number, headers?: Record<string, string | number>): this {
    this.statusCode = code;
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        this.headers[k.toLowerCase()] = v;
      }
    }
    return this;
  }

  json(payload: any): this {
    this.chunks.push(Buffer.from(JSON.stringify(payload)));
    this.end();
    return this;
  }

  getBody(): Buffer {
    return Buffer.concat(this.chunks);
  }

  getText(): string {
    return this.getBody().toString("utf-8");
  }
}

describe("AudioStorageProvider & LocalStorageProvider", () => {
  let tempDir: string;
  let provider: LocalStorageProvider;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "transcribe-storage-test-"));
    provider = new LocalStorageProvider(tempDir);
  });

  afterEach(async () => {
    setAudioStorageProvider(null);
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  });

  describe("LocalStorageProvider basic operations", () => {
    it("saves and reads a buffer", async () => {
      const data = Buffer.from("Hello audio storage!");
      const key = "test_audio.wav";

      const savedKey = await provider.saveBuffer(key, data);
      expect(savedKey).toBe(key);

      const exists = await provider.exists(key);
      expect(exists).toBe(true);

      const readBack = await provider.readBuffer(key);
      expect(readBack.equals(data)).toBe(true);
    });

    it("saves an existing file from disk", async () => {
      const sourceFile = path.join(tempDir, "source.wav");
      await fs.writeFile(sourceFile, Buffer.from("source file content"));

      const key = "destination.wav";
      const savedKey = await provider.saveFile(key, sourceFile);
      expect(savedKey).toBe(key);

      const readBack = await provider.readBuffer(key);
      expect(readBack.toString("utf-8")).toBe("source file content");
    });

    it("returns correct metadata for stored audio", async () => {
      const content = Buffer.alloc(1024, 0x5a); // 1 KB buffer
      const key = "clip.wav";
      await provider.saveBuffer(key, content);

      const metadata = await provider.getMetadata(key);
      expect(metadata.size).toBe(1024);
      expect(metadata.mimeType).toBe("audio/wav");
      expect(metadata.lastModified).toBeInstanceOf(Date);
    });

    it("deletes a stored file and is idempotent if called twice", async () => {
      const key = "delete_me.wav";
      await provider.saveBuffer(key, Buffer.from("bye"));

      expect(await provider.exists(key)).toBe(true);
      await provider.delete(key);
      expect(await provider.exists(key)).toBe(false);

      // Deleting again should not throw
      await expect(provider.delete(key)).resolves.toBeUndefined();
    });

    it("returns the local filesystem path", async () => {
      const key = "local.wav";
      const localPath = await provider.getLocalPath(key);
      expect(localPath).toBe(path.resolve(tempDir, key));
    });

    it("resolves paths that are already absolute or point to existing files", async () => {
      const subFile = path.join(tempDir, "existing.wav");
      await fs.writeFile(subFile, "data");

      // Passing the absolute path directly as the key
      const resolved = await provider.getLocalPath(subFile);
      expect(resolved).toBe(subFile);
      expect(await provider.exists(subFile)).toBe(true);
    });

    it("prevents directory traversal outside baseDir", async () => {
      const dangerousKey = "../../../dangerous.wav";
      const resolved = await provider.getLocalPath(dangerousKey);
      // Must stay inside tempDir
      expect(resolved.startsWith(tempDir)).toBe(true);
    });
  });

  describe("Factory singleton", () => {
    it("returns a singleton provider instance", () => {
      const inst1 = getAudioStorageProvider();
      const inst2 = getAudioStorageProvider();
      expect(inst1).toBe(inst2);
    });

    it("allows overriding singleton for testing", () => {
      setAudioStorageProvider(provider);
      expect(getAudioStorageProvider()).toBe(provider);
    });
  });

  describe("streamAudioToResponse (RFC 7233 range requests)", () => {
    const audioData = Buffer.from("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"); // 36 bytes
    const key = "range_test.wav";

    beforeEach(async () => {
      await provider.saveBuffer(key, audioData);
    });

    it("serves full file with HTTP 200 when no Range header is sent", async () => {
      const res = new MockExpressResponse() as unknown as Response;
      await streamAudioToResponse(provider, key, undefined, res);

      const mockRes = res as unknown as MockExpressResponse;
      expect(mockRes.statusCode).toBe(200);
      expect(mockRes.headers["content-length"]).toBe(audioData.length);
      expect(mockRes.headers["accept-ranges"]).toBe("bytes");
      expect(mockRes.getBody().equals(audioData)).toBe(true);
    });

    it("serves partial content with HTTP 206 for valid byte range", async () => {
      const res = new MockExpressResponse() as unknown as Response;
      // Request bytes 0 to 9 (first 10 bytes: "0123456789")
      await streamAudioToResponse(provider, key, "bytes=0-9", res);

      const mockRes = res as unknown as MockExpressResponse;
      expect(mockRes.statusCode).toBe(206);
      expect(mockRes.headers["content-range"]).toBe(`bytes 0-9/${audioData.length}`);
      expect(mockRes.headers["content-length"]).toBe(10);
      expect(mockRes.getText()).toBe("0123456789");
    });

    it("handles open-ended range request (e.g. bytes=26-)", async () => {
      const res = new MockExpressResponse() as unknown as Response;
      // Request from byte 26 to end ("QRSTUVWXYZ")
      await streamAudioToResponse(provider, key, "bytes=26-", res);

      const mockRes = res as unknown as MockExpressResponse;
      expect(mockRes.statusCode).toBe(206);
      expect(mockRes.headers["content-range"]).toBe(`bytes 26-35/${audioData.length}`);
      expect(mockRes.headers["content-length"]).toBe(10);
      expect(mockRes.getText()).toBe("QRSTUVWXYZ");
    });

    it("returns HTTP 416 Range Not Satisfiable for out-of-bounds range", async () => {
      const res = new MockExpressResponse() as unknown as Response;
      await streamAudioToResponse(provider, key, "bytes=100-200", res);

      const mockRes = res as unknown as MockExpressResponse;
      expect(mockRes.statusCode).toBe(416);
      expect(mockRes.headers["content-range"]).toBe(`bytes */${audioData.length}`);
    });

    it("returns HTTP 404 if file does not exist in storage", async () => {
      const res = new MockExpressResponse() as unknown as Response;
      await streamAudioToResponse(provider, "non_existent.wav", undefined, res);

      const mockRes = res as unknown as MockExpressResponse;
      expect(mockRes.statusCode).toBe(404);
    });
  });
});
