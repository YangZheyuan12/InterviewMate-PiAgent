import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { KnowledgeGapSubmission } from "../../modules/knowledge/index.js";

const parameters = Type.Object(
  {
    type: Type.Union([
      Type.Literal("MISCONCEPTION"),
      Type.Literal("MISSING_KNOWLEDGE"),
      Type.Literal("INSUFFICIENT_DEPTH"),
      Type.Literal("EXPRESSION"),
    ]),
    title: Type.String({ minLength: 1, maxLength: 200 }),
    summary: Type.String({ minLength: 1, maxLength: 1_000 }),
    evidence: Type.String({ minLength: 1, maxLength: 1_000 }),
    severity: Type.Union([
      Type.Literal("LOW"),
      Type.Literal("MEDIUM"),
      Type.Literal("HIGH"),
    ]),
    knowledgeNodes: Type.Array(Type.String({ minLength: 1, maxLength: 100 }), {
      minItems: 1,
      maxItems: 5,
    }),
  },
  { additionalProperties: false },
);

export interface CreateRecordKnowledgeGapToolOptions {
  submitGap(gap: KnowledgeGapSubmission): void;
}

export function createRecordKnowledgeGapTool(
  options: CreateRecordKnowledgeGapToolOptions,
) {
  return defineTool({
    name: "record_knowledge_gap",
    label: "Record Knowledge Gap",
    description:
      "Stage one concrete misconception, missing point, lack of technical depth, or expression issue found in the current answer. The backend validates and persists staged gaps only after the final answer evaluation is accepted.",
    promptSnippet: "Stage a structured knowledge gap supported by answer evidence",
    promptGuidelines: [
      "Call record_knowledge_gap once for each distinct issue before evaluate_answer.",
      "Use concise evidence from the current answer and specific technical knowledge node names.",
    ],
    parameters,
    executionMode: "sequential",
    async execute(_toolCallId, gap, signal) {
      if (signal?.aborted) {
        throw new Error("Knowledge-gap recording was aborted");
      }
      options.submitGap(gap);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ accepted: true, type: gap.type, title: gap.title }),
          },
        ],
        details: { accepted: true, gap },
      };
    },
  });
}
