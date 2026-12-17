import fs from "node:fs/promises";
import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import type { Response } from "express";
import { loadConfig } from "../config.js";

/**
 * ==============================================================================
 * Audio Storage Provider Interface & Implementations
 * ==============================================================================
 *
 * WHY AN AUDIO STORAGE PROVIDER?
 * ------------------------------
 * When running locally on Windows, saving audio files to local disk
 * (`apps/api/data/uploads`) is fast and requires zero configuration.
 *
 * However, in cloud container hosting (Render, Fly.io, Cloud Run, Docker),
 * containers are "ephemeral" — any files written to local disk are wiped
 * whenever the container restarts or re-deploys.
 *
 * By abstracting storage behind an interface, the rest of the application
 * (upload routes, background worker, live recording, audio player) does not care
 * whether the audio lives on a Windows hard drive or in Cloudflare R2 / AWS S3!
 * ==============================================================================
 */

export interface StorageStreamOptions {
  /** Byte offset to start streaming from (inclusive) */
  start?: number;
  /** Byte offset to stop streaming at (inclusive) */
  end?: number;
}

export interface StoredAudioMetadata {
  /** File size in bytes */
  size: number;
  /** Inferred or stored MIME type (e.g. 'audio/wav') */
  mimeType?: string;
  /** Last modification timestamp */
  lastModified?: Date;
}

export interface AudioStorageProvider {
  /**
   * Save an in-memory buffer to storage under a given key.
   * Returns the storage key.
   */
  saveBuffer(key: string, buffer: Buffer, mimeType?: string): Promise<string>;

  /**
   * Save an existing file from local disk into storage.
   * Useful when Multer or FFmpeg creates a temporary file.
   * Returns the storage key.
   */
  saveFile(key: string, localSourcePath: string, mimeType?: string): Promise<string>;

  /**
   * Read the entire audio file as a Buffer into memory.
   */
  readBuffer(key: string): Promise<Buffer>;

  /**
   * Create a readable Node.js stream for playback, supporting byte-range seeking.
   */
  createReadStream(key: string, options?: StorageStreamOptions): Promise<NodeJS.ReadableStream>;

  /**
   * Check if an audio item exists in storage.
   */
  exists(key: string): Promise<boolean>;

  /**
   * Retrieve file size and modification metadata.
   */
  getMetadata(key: string): Promise<StoredAudioMetadata>;

  /**
   * Permanently delete an audio item from storage.
   */
  delete(key: string): Promise<void>;

  /**
   * Returns a local filesystem path if available, or throws if purely remote.
   * External tools like FFmpeg require a direct filesystem path.
   */
  getLocalPath(key: string): Promise<string>;
}

/**
 * ------------------------------------------------------------------------------
 * LocalStorageProvider
 * ------------------------------------------------------------------------------
 * Stores audio files on the local filesystem. Ideal for zero-GPU local development
 * on Windows and offline environments.
 */
export class LocalStorageProvider implements AudioStorageProvider {
  private baseDir: string;

  constructor(baseDir?: string) {
    const config = loadConfig();
    this.baseDir = path.resolve(baseDir ?? config.uploadDir);
  }

  /**
   * Resolves a key to a safe absolute local path within baseDir.
   * Handles absolute paths, relative paths, and bare keys while preventing
   * directory traversal attacks outside baseDir.
   */
  private resolveKeyPath(key: string): string {
    const absPath = path.isAbsolute(key) ? key : path.resolve(process.cwd(), key);
    if (absPath.startsWith(this.baseDir) || existsSync(absPath)) {
      return absPath;
    }
    const cleanKey = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, "");
    return path.resolve(this.baseDir, cleanKey);
  }

  private async ensureBaseDir(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
  }

  async saveBuffer(key: string, buffer: Buffer): Promise<string> {
    await this.ensureBaseDir();
    const targetPath = this.resolveKeyPath(key);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);
    return key;
  }

  async saveFile(key: string, localSourcePath: string): Promise<string> {
    await this.ensureBaseDir();
    const targetPath = this.resolveKeyPath(key);
    if (path.resolve(localSourcePath) === targetPath) {
      return key; // Already at the target location
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.copyFile(localSourcePath, targetPath);
    return key;
  }

  async readBuffer(key: string): Promise<Buffer> {
    const targetPath = this.resolveKeyPath(key);
    return fs.readFile(targetPath);
  }

  async createReadStream(
    key: string,
    options?: StorageStreamOptions
  ): Promise<NodeJS.ReadableStream> {
    const targetPath = this.resolveKeyPath(key);
    const streamOptions: { start?: number; end?: number } = {};
    if (typeof options?.start === "number") streamOptions.start = options.start;
    if (typeof options?.end === "number") streamOptions.end = options.end;

    return createReadStream(targetPath, streamOptions);
  }

  async exists(key: string): Promise<boolean> {
    const targetPath = this.resolveKeyPath(key);
    return existsSync(targetPath);
  }

  async getMetadata(key: string): Promise<StoredAudioMetadata> {
    const targetPath = this.resolveKeyPath(key);
    const stat = await fs.stat(targetPath);

    const ext = path.extname(targetPath).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".wav": "audio/wav",
      ".mp3": "audio/mpeg",
      ".ogg": "audio/ogg",
      ".flac": "audio/flac",
      ".m4a": "audio/mp4",
      ".mp4": "video/mp4",
      ".webm": "audio/webm",
    };

    return {
      size: stat.size,
      mimeType: mimeMap[ext] ?? "application/octet-stream",
      lastModified: stat.mtime,
    };
  }

  async delete(key: string): Promise<void> {
    const targetPath = this.resolveKeyPath(key);
    try {
      await fs.unlink(targetPath);
    } catch (err: unknown) {
      // If file is already gone, consider delete successful
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }
  }

  async getLocalPath(key: string): Promise<string> {
    return this.resolveKeyPath(key);
  }
}

/**
 * ------------------------------------------------------------------------------
 * Storage Provider Factory & Singleton
 * ------------------------------------------------------------------------------
 */
let cachedStorageProvider: AudioStorageProvider | null = null;

export function getAudioStorageProvider(): AudioStorageProvider {
  if (cachedStorageProvider) return cachedStorageProvider;

  // Defaults to LocalStorageProvider for zero-configuration Windows development.
  // In the future, this can read STORAGE_PROVIDER="s3" or "r2".
  cachedStorageProvider = new LocalStorageProvider();
  return cachedStorageProvider;
}

/**
 * Allows overriding the singleton instance (primarily for automated testing).
 */
export function setAudioStorageProvider(provider: AudioStorageProvider | null): void {
  cachedStorageProvider = provider;
}

/**
 * ------------------------------------------------------------------------------
 * HTTP Range-Request Audio Streamer (RFC 7233)
 * ------------------------------------------------------------------------------
 * Handles byte-range streaming so the browser audio slider can seek to any second
 * in the recording without buffering the whole file.
 */
export async function streamAudioToResponse(
  provider: AudioStorageProvider,
  key: string,
  reqRangeHeader: string | undefined,
  res: Response,
  contentType: string = "audio/wav"
): Promise<void> {
  const exists = await provider.exists(key);
  if (!exists) {
    res.status(404).json({ error: "Audio file not found in storage." });
    return;
  }

  const metadata = await provider.getMetadata(key);
  const totalSize = metadata.size;
  const mime = metadata.mimeType ?? contentType;

  // Case 1: Browser sent a Range request (e.g. "Range: bytes=1024-2048")
  if (reqRangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(reqRangeHeader);

    if (!match) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }

    const rawStart = match[1];
    const rawEnd = match[2];

    let start = rawStart ? parseInt(rawStart, 10) : 0;
    let end = rawEnd ? parseInt(rawEnd, 10) : totalSize - 1;

    // Handle invalid range values
    if (isNaN(start)) start = 0;
    if (isNaN(end) || end >= totalSize) end = totalSize - 1;

    if (start > end || start >= totalSize) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;

    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${totalSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": mime,
    });

    const stream = await provider.createReadStream(key, { start, end });
    return new Promise<void>((resolve, reject) => {
      stream.on("error", reject);
      res.on("error", reject);
      res.on("finish", () => resolve());
      res.on("close", () => resolve());
      stream.pipe(res);
    });
  }

  // Case 2: Standard full-file download (no Range header)
  res.writeHead(200, {
    "Content-Length": totalSize,
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
  });

  const fullStream = await provider.createReadStream(key);
  return new Promise<void>((resolve, reject) => {
    fullStream.on("error", reject);
    res.on("error", reject);
    res.on("finish", () => resolve());
    res.on("close", () => resolve());
    fullStream.pipe(res);
  });
}
