import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import fs from "node:fs";
import { type Request, type Response, type NextFunction } from "express";
import { loadConfig } from "../config.js";

/**
 * ==============================================================================
 * File Upload Middleware (Multer)
 * ==============================================================================
 *
 * HOW FILE UPLOADS WORK IN HTTP:
 * ------------------------------
 * Regular HTTP POST requests send data formatted as `application/json` or
 * `application/x-www-form-urlencoded`. However, binary files (audio/video) cannot
 * be cleanly sent in JSON without heavy base64 encoding that inflates file size by ~33%.
 *
 * Instead, standard file uploads use `multipart/form-data`, where each field and file
 * is separated by a boundary string in the raw HTTP stream.
 *
 * Multer parses this incoming multipart stream and streams the file directly to
 * our server's disk storage (`apps/api/uploads/`).
 *
 * VALIDATION RULES:
 * 1. File Type: Only accepted audio and video formats.
 * 2. File Size: Enforced by Multer's `limits.fileSize` (e.g. 50 MB).
 * ==============================================================================
 */

// Supported MIME types and file extensions
const ALLOWED_MIME_TYPES = new Set([
  // Audio formats
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/flac",
  "audio/x-flac",
  "audio/aac",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mp4",
  "audio/webm",
  // Video formats (FFmpeg will extract audio track)
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-msvideo",
  "video/mpeg",
]);

const ALLOWED_EXTENSIONS = new Set([
  ".wav",
  ".mp3",
  ".ogg",
  ".flac",
  ".aac",
  ".m4a",
  ".mp4",
  ".webm",
  ".mov",
  ".avi",
  ".mkv",
]);

/**
 * Custom file filter to validate file MIME types and extensions.
 */
function fileFilter(_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback): void {
  const ext = path.extname(file.originalname).toLowerCase();
  const isMimeAllowed = ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase());
  const isExtAllowed = ALLOWED_EXTENSIONS.has(ext);

  if (isMimeAllowed || isExtAllowed) {
    cb(null, true);
  } else {
    cb(
      new Error(
        `Unsupported file format: "${file.mimetype}" (${ext || "no extension"}). ` +
          `Allowed formats: WAV, MP3, OGG, FLAC, AAC, M4A, MP4, WebM, MOV.`
      )
    );
  }
}

/**
 * Configure Multer disk storage to save files with unique names.
 */
function createMulterStorage(): multer.StorageEngine {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      const config = loadConfig();
      if (!fs.existsSync(config.uploadDir)) {
        fs.mkdirSync(config.uploadDir, { recursive: true });
      }
      cb(null, config.uploadDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      // Generate a collision-resistant unique filename: timestamp + randomUUID + original ext
      const uniqueSuffix = `${Date.now()}-${crypto.randomUUID()}${ext}`;
      cb(null, uniqueSuffix);
    },
  });
}

/**
 * Factory creating configured multer instance.
 */
export function getUploadMiddleware(): multer.Multer {
  const config = loadConfig();
  const maxBytes = config.maxFileSizeMb * 1024 * 1024;

  return multer({
    storage: createMulterStorage(),
    fileFilter,
    limits: {
      fileSize: maxBytes,
      files: 1, // Only 1 file per upload request
    },
  });
}

/**
 * Error-handling wrapper middleware for Multer.
 * Catches Multer limits (e.g. LIMIT_FILE_SIZE) and custom validation errors,
 * converting them into clean JSON responses with appropriate HTTP status codes.
 */
export function handleUpload(req: Request, res: Response, next: NextFunction): void {
  const upload = getUploadMiddleware().single("file");

  upload(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        const config = loadConfig();
        return res.status(413).json({
          error: `File size exceeds the limit of ${config.maxFileSizeMb} MB.`,
        });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }

    if (err instanceof Error) {
      return res.status(400).json({ error: err.message });
    }

    return res.status(500).json({ error: "An unexpected error occurred during file upload." });
  });
}
