import path from "node:path";

/**
 * ==============================================================================
 * Application Configuration
 * ==============================================================================
 *
 * WHY TYPED CONFIGURATION?
 * In Node.js, `process.env` values are always `string | undefined`.
 * Accessing `process.env.SOME_VAR` directly throughout your codebase can lead to:
 * 1. Typos in variable names that fail silently at runtime.
 * 2. Missing required environment variables that cause errors deep in business logic.
 * 3. Type mismatches (e.g. treating `"50"` as a string instead of a number).
 *
 * By centralizing configuration in a single function (`loadConfig`), we parse,
 * validate, and assign defaults right when the server boots. If anything is wrong,
 * the server "fails fast" immediately with a clear error message.
 */
export interface AppConfig {
  /** Port the API server listens on. Default: 4000 */
  port: number;
  /** Pooled PostgreSQL connection string (Neon PgBouncer) used by Prisma Client at runtime. */
  databaseUrl: string;
  /** Direct (unpooled) PostgreSQL connection string used by Prisma Migrate. */
  directUrl: string | undefined;
  /** Directory on disk where uploaded and normalized audio files are stored. */
  uploadDir: string;
  /** Maximum file upload size allowed in Megabytes (MB). Default: 50 */
  maxFileSizeMb: number;
  /** Maximum audio duration allowed in seconds. Default: 600 (10 minutes) */
  maxDurationSeconds: number;
  /** Transcription provider to use: 'fixture' (default) or 'nemotron'. */
  provider: "fixture" | "nemotron";
  /** URL of the Python inference service (Phase 4). */
  inferenceUrl: string | undefined;
  /** Google Gemini API key for Phase 6 Translation (optional, defaults to Fixture if omitted). */
  geminiApiKey: string | undefined;
}

/**
 * Load and validate configuration from process.env (or a test object).
 *
 * @param env - The environment variables map, defaults to process.env.
 * @returns Fully validated and strongly typed AppConfig.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  if (typeof process.loadEnvFile === "function") {
    const candidatePaths = [
      path.resolve(process.cwd(), "apps/api/.env"),
      path.resolve(process.cwd(), ".env"),
      path.resolve(process.cwd(), "../.env"),
    ];
    for (const envPath of candidatePaths) {
      try {
        process.loadEnvFile(envPath);
      } catch {
        // Silently skip if path does not exist
      }
    }
  }

  const rawPort = env.PORT ?? "4000";
  const port = parseInt(rawPort, 10);

  if (Number.isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: "${rawPort}". Must be 1-65535.`);
  }

  // Pooled Neon PostgreSQL connection string (fallback keeps unit tests & offline boot safe)
  const databaseUrl =
    env.DATABASE_URL ??
    "postgresql://transcribe:transcribe@localhost:5432/transcribe_dev?schema=public";
  // Ensure DATABASE_URL is available to Prisma Client if not set in process.env
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = databaseUrl;
  }

  // Direct (unpooled) Neon connection string used by Prisma Migrate
  const directUrl = env.DIRECT_URL;
  if (directUrl && !process.env.DIRECT_URL) {
    process.env.DIRECT_URL = directUrl;
  }

  const rawUploadDir = env.UPLOAD_DIR ?? "./uploads";
  const uploadDir = path.isAbsolute(rawUploadDir)
    ? rawUploadDir
    : path.resolve(process.cwd(), rawUploadDir);

  const rawMaxFileSizeMb = env.MAX_FILE_SIZE_MB ?? "50";
  const maxFileSizeMb = parseInt(rawMaxFileSizeMb, 10);
  if (Number.isNaN(maxFileSizeMb) || maxFileSizeMb <= 0) {
    throw new Error(`Invalid MAX_FILE_SIZE_MB: "${rawMaxFileSizeMb}". Must be a positive number.`);
  }

  const rawMaxDuration = env.MAX_DURATION_SECONDS ?? "600";
  const maxDurationSeconds = parseInt(rawMaxDuration, 10);
  if (Number.isNaN(maxDurationSeconds) || maxDurationSeconds <= 0) {
    throw new Error(
      `Invalid MAX_DURATION_SECONDS: "${rawMaxDuration}". Must be a positive number.`
    );
  }

  const rawProvider = (env.PROVIDER ?? "fixture").toLowerCase();
  const provider = rawProvider === "nemotron" ? "nemotron" : "fixture";

  return {
    port,
    databaseUrl,
    directUrl,
    uploadDir,
    maxFileSizeMb,
    maxDurationSeconds,
    provider,
    inferenceUrl: env.INFERENCE_URL,
    geminiApiKey: env.GEMINI_API_KEY,
  };
}
