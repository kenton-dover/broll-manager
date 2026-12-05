import type { Database } from "bun:sqlite";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { openDatabase } from "../core/db";
import { SHOT_TYPES } from "../core/types";
import {
  handleFindBrollForScript,
  handleGetBrollClip,
  handleListBrollTaxonomy,
  handleSearchBroll,
  handleUpdateBrollMetadata,
  type FindBrollForScriptArgs,
  type GetBrollClipArgs,
  type SearchBrollArgs,
  type UpdateBrollMetadataArgs,
} from "./handlers";

const OrientationSchema = z.enum(["landscape", "portrait", "square"]);

function toToolResult(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Wrapper around McpServer.registerTool that avoids TypeScript's recursive
 * zod v3/v4 dual-compat inference blowup while keeping full runtime Zod
 * validation in the MCP SDK and strict TypeScript typing on the handler args.
 */
function registerTool<TArgs>(
  server: McpServer,
  name: string,
  config: {
    title: string;
    description: string;
    inputSchema: z.ZodRawShape;
  },
  handler: (args: TArgs) => unknown | Promise<unknown>
) {
  const register = server.registerTool.bind(server) as (
    toolName: string,
    toolConfig: {
      title?: string;
      description?: string;
      inputSchema?: unknown;
    },
    cb: (args: TArgs) => Promise<ReturnType<typeof toToolResult>>
  ) => unknown;

  register(name, config, async (args: TArgs) => {
    const result = await handler(args);
    const isError =
      typeof result === "object" && result !== null && "error" in result;
    return toToolResult(result, isError);
  });
}

export function createMcpServer(existingDb?: Database) {
  const db = existingDb ?? openDatabase();

  const server = new McpServer({
    name: "broll-manager",
    version: "1.0.0",
  });

  registerTool<SearchBrollArgs>(
    server,
    "search_broll",
    {
      title: "Search B-Roll Library",
      description:
        "Search the local B-Roll Manager video library by full-text query (matches title, description, tags, category, shot type, mood, and filename) and optional structured filters. Use this to find specific b-roll clips for a video edit or shot list.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Natural-language search query (e.g. 'hands typing mechanical keyboard', 'morning coffee pour')."),
        category: z
          .string()
          .optional()
          .describe("Filter by category name (case-insensitive, e.g. 'Desk & Tech', 'Lifestyle'). Call list_broll_taxonomy to see all categories."),
        tags: z
          .array(z.string())
          .optional()
          .describe("Filter to clips that have ALL of these tags (e.g. ['coding', 'close-up'])."),
        shot_type: z
          .string()
          .optional()
          .describe(`Filter by shot framing/type (${SHOT_TYPES.join(", ")}).`),
        mood: z
          .string()
          .optional()
          .describe("Filter by mood substring (e.g. 'cozy', 'energetic', 'minimal')."),
        orientation: OrientationSchema.optional().describe(
          "Filter by video orientation: 'landscape' (16:9 long-form), 'portrait' (9:16 Shorts/Reels), or 'square'."
        ),
        min_duration: z
          .number()
          .nonnegative()
          .optional()
          .describe("Minimum clip duration in seconds."),
        max_duration: z
          .number()
          .nonnegative()
          .optional()
          .describe("Maximum clip duration in seconds."),
        only_available: z
          .boolean()
          .optional()
          .default(true)
          .describe("When true (default), only return clips whose video files are currently accessible on disk."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .default(15)
          .describe("Maximum number of clips to return (default 15, max 50)."),
      },
    },
    (args) => handleSearchBroll(db, args)
  );

  registerTool<FindBrollForScriptArgs>(
    server,
    "find_broll_for_script",
    {
      title: "Find B-Roll For Script",
      description:
        "Batch-match an entire video script or shot list against the local b-roll library in one call. Provide an array of script scenes/beats with desired queries and optional filters. Automatically falls back to broader matching if a strict query+tags search returns no clips, and reports missing_scenes that still need to be filmed.",
      inputSchema: {
        scenes: z
          .array(
            z.object({
              scene: z
                .string()
                .describe("Label or description of the script beat (e.g. 'Intro hook - waking up and making coffee')."),
              query: z
                .string()
                .describe("Search query describing the visual needed for this scene."),
              tags: z
                .array(z.string())
                .optional()
                .describe("Optional preferred tags for this scene."),
              category: z
                .string()
                .optional()
                .describe("Optional category name for this scene."),
              orientation: OrientationSchema.optional().describe(
                "Optional orientation constraint ('landscape', 'portrait', or 'square')."
              ),
              min_duration: z
                .number()
                .nonnegative()
                .optional()
                .describe("Optional minimum duration in seconds."),
              max_duration: z
                .number()
                .nonnegative()
                .optional()
                .describe("Optional maximum duration in seconds."),
            })
          )
          .min(1)
          .describe("Ordered list of script scenes/beats to match against the b-roll library."),
        limit_per_scene: z
          .number()
          .int()
          .min(1)
          .max(25)
          .optional()
          .default(5)
          .describe("Maximum candidate clips to return per scene (default 5, max 25)."),
        only_available: z
          .boolean()
          .optional()
          .default(true)
          .describe("When true (default), only return clips currently available on disk."),
      },
    },
    (args) => handleFindBrollForScript(db, args)
  );

  registerTool<GetBrollClipArgs>(
    server,
    "get_broll_clip",
    {
      title: "Get B-Roll Clip Details",
      description:
        "Retrieve complete metadata, technical specs (resolution, codec, fps, audio, file size), file path, and tags for a single b-roll clip by its clip_id.",
      inputSchema: {
        clip_id: z.string().min(1).describe("The unique ID of the b-roll clip."),
      },
    },
    (args) => handleGetBrollClip(db, args)
  );

  registerTool<Record<string, never>>(
    server,
    "list_broll_taxonomy",
    {
      title: "List B-Roll Library Taxonomy",
      description:
        "Inspect the b-roll library's overview: total clip counts and duration, available categories (with descriptions and clip counts), top tags, supported shot types, and watched folders with disk availability status. Call this first when planning searches or organizing footage.",
      inputSchema: {},
    },
    () => handleListBrollTaxonomy(db)
  );

  registerTool<UpdateBrollMetadataArgs>(
    server,
    "update_broll_metadata",
    {
      title: "Update B-Roll Clip Metadata",
      description:
        "Update descriptive metadata for a b-roll clip (title, description, tags, category by name, shot_type, mood, rating). Automatically updates the full-text search index and returns the updated clip.",
      inputSchema: {
        clip_id: z.string().min(1).describe("The unique ID of the clip to update."),
        title: z.string().optional().describe("New human-readable title for the clip."),
        description: z
          .string()
          .optional()
          .describe("Detailed description of what happens visually in the clip."),
        tags: z
          .array(z.string())
          .optional()
          .describe("Replaces the clip's tag list with these normalized tags."),
        category: z
          .string()
          .nullable()
          .optional()
          .describe("Category name (matched case-insensitively), or null/empty string to clear the category."),
        shot_type: z
          .string()
          .nullable()
          .optional()
          .describe(`Shot type (${SHOT_TYPES.join(", ")}), or null to clear.`),
        mood: z
          .string()
          .nullable()
          .optional()
          .describe("Mood/vibe label (e.g. 'cozy', 'cinematic', 'clean'), or null to clear."),
        rating: z
          .number()
          .int()
          .min(0)
          .max(5)
          .optional()
          .describe("Star rating from 0 (unrated) to 5."),
      },
    },
    (args) => handleUpdateBrollMetadata(db, args)
  );

  return { server, db };
}

async function main() {
  const { server, db } = createMcpServer();
  const transport = new StdioServerTransport();

  const shutdown = () => {
    try {
      db.close();
    } catch {
      // Ignore close errors during shutdown
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await server.connect(transport);
  console.error("[broll-manager] MCP stdio server running");
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("[broll-manager] Fatal MCP server error:", err);
    process.exit(1);
  });
}
