import { GoogleGenAI, Type } from "@google/genai";
import { extractKeyframes } from "./media";
import { normalizeTag } from "./repository";
import { SHOT_TYPES, type AiDescribeResult, type ShotType } from "./types";

export function isAiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getAiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
}

export interface AiClipContext {
  fileName?: string;
  folderPath?: string;
  title?: string;
  description?: string;
  tags?: string[];
  category?: string | null;
  shotType?: string | null;
  mood?: string | null;
}

export function buildAiDescribePrompt(
  existingCategories: string[],
  context?: AiClipContext
): string {
  const categoriesList =
    existingCategories.length > 0
      ? `Existing categories: ${existingCategories.join(", ")}. Pick one of these if it fits well, otherwise return null.`
      : "No categories exist yet; return null for suggested_category.";

  const lines = [
    "You are a video editor cataloging YouTube b-roll footage.",
    "Analyze these chronological keyframes extracted from a single b-roll video clip.",
    "Return a concise, accurate JSON description that makes this clip easy to search for when editing future YouTube videos.",
    "Include what is visually happening, subjects/objects, action, lighting/setting, and camera framing.",
    categoriesList,
  ];

  if (context) {
    const contextLines: string[] = [];
    if (context.title?.trim()) contextLines.push(`- Current title: ${context.title.trim()}`);
    if (context.description?.trim()) contextLines.push(`- Current description/notes: ${context.description.trim()}`);
    if (context.tags && context.tags.length > 0) {
      contextLines.push(`- Existing tags: ${context.tags.join(", ")}`);
    }
    if (context.category?.trim()) contextLines.push(`- Current category: ${context.category.trim()}`);
    if (context.shotType?.trim()) contextLines.push(`- Current shot type: ${context.shotType.trim()}`);
    if (context.mood?.trim()) contextLines.push(`- Current mood: ${context.mood.trim()}`);
    if (context.fileName?.trim()) contextLines.push(`- Filename: ${context.fileName.trim()}`);
    if (context.folderPath?.trim()) contextLines.push(`- Folder: ${context.folderPath.trim()}`);

    if (contextLines.length > 0) {
      lines.push(
        "",
        "Reference metadata already set in B-Roll Manager:",
        ...contextLines,
        "Use this metadata as helpful context (e.g., specific names, products, locations, or topics that may not be obvious from frames alone), while grounding your description in what is visually shown in the keyframes. Refine and expand on accurate user-provided details rather than discarding them."
      );
    }
  }

  return lines.join("\n");
}

export async function describeClipWithAi(
  filePath: string,
  durationSec: number | null,
  existingCategories: string[],
  context?: AiClipContext
): Promise<AiDescribeResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add GEMINI_API_KEY to your .env file to enable AI Auto-Describe."
    );
  }

  const frames = await extractKeyframes(filePath, durationSec, 4);
  if (frames.length === 0) {
    throw new Error("Could not extract any video keyframes for AI analysis.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const prompt = buildAiDescribePrompt(existingCategories, context);

  const response = await ai.models.generateContent({
    model: getAiModel(),
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          ...frames.map((buf) => ({
            inlineData: {
              mimeType: "image/jpeg",
              data: buf.toString("base64"),
            },
          })),
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "Concise 3-6 word descriptive title for this b-roll shot",
          },
          description: {
            type: Type.STRING,
            description:
              "2-3 sentences describing what happens in the video, subjects, setting, lighting, and movement",
          },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "5-10 short searchable lowercase tags (e.g., typing, mechanical-keyboard, desk-setup, warm-lighting)",
          },
          shot_type: {
            type: Type.STRING,
            enum: [...SHOT_TYPES],
            description: "Primary camera framing / shot type",
          },
          mood: {
            type: Type.STRING,
            description: "1-2 word mood or visual vibe (e.g., cozy, energetic, cinematic, clean, minimal)",
          },
          suggested_category: {
            type: Type.STRING,
            nullable: true,
            description: "Best matching category name from the provided list, or null",
          },
        },
        required: ["title", "description", "tags", "shot_type", "mood"],
      },
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsed = JSON.parse(text) as Partial<AiDescribeResult>;
  const shotType = SHOT_TYPES.includes(parsed.shot_type as ShotType)
    ? (parsed.shot_type as ShotType)
    : "other";

  return {
    title: (parsed.title ?? "Untitled B-Roll").trim(),
    description: (parsed.description ?? "").trim(),
    tags: Array.from(new Set((parsed.tags ?? []).map(normalizeTag).filter(Boolean))),
    shot_type: shotType,
    mood: (parsed.mood ?? "").trim(),
    suggested_category: parsed.suggested_category?.trim() || null,
  };
}
