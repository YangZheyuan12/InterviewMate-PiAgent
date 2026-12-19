import type { ToolDefinition } from "@earendil-works/pi-coding-agent";

export type InterviewMateTool = ToolDefinition;

export function prepareInterviewTools(
  tools: readonly InterviewMateTool[] = [],
): InterviewMateTool[] {
  const names = new Set<string>();

  for (const tool of tools) {
    if (names.has(tool.name)) {
      throw new Error(`Duplicate InterviewMate tool name: ${tool.name}`);
    }
    names.add(tool.name);
  }

  return [...tools];
}

export {
  createQuestionGenerationTools,
  type CreateQuestionGenerationToolsOptions,
} from "./question-generation-tools.js";
export {
  createAnswerEvaluationTool,
  type CreateAnswerEvaluationToolOptions,
} from "./answer-evaluation-tool.js";
export {
  createSearchKnowledgeTool,
  type CreateSearchKnowledgeToolOptions,
} from "./search-knowledge-tool.js";
export {
  createRecordKnowledgeGapTool,
  type CreateRecordKnowledgeGapToolOptions,
} from "./record-knowledge-gap-tool.js";
export {
  createGenerateLearningPlanTool,
  type CreateGenerateLearningPlanToolOptions,
} from "./generate-learning-plan-tool.js";
