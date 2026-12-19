import type { AnswerAnalysis } from "../interview/evaluation.schemas.js";
import {
  KnowledgeGapSubmissionSchema,
  type KnowledgeGapSubmission,
} from "./knowledge-gap.schemas.js";

export interface EvaluationDiagnosticContext {
  topic: string | null;
  question: string;
  answer: string;
}

function evidenceFor(context: EvaluationDiagnosticContext): string {
  const compactAnswer = context.answer.replace(/\s+/g, " ").trim().slice(0, 700);
  return `Question: ${context.question.slice(0, 250)} | Candidate answer: ${compactAnswer}`;
}

function severity(score: number, highThreshold: number, mediumThreshold: number) {
  if (score < highThreshold) {
    return "HIGH" as const;
  }
  if (score < mediumThreshold) {
    return "MEDIUM" as const;
  }
  return "LOW" as const;
}

export function buildEvaluationKnowledgeGaps(
  context: EvaluationDiagnosticContext,
  analysis: AnswerAnalysis,
  staged: readonly KnowledgeGapSubmission[] = [],
): KnowledgeGapSubmission[] {
  const topic = context.topic?.trim() || "General technical knowledge";
  const answerEvidence = evidenceFor(context);
  const eligibleStaged = staged.flatMap((gap): KnowledgeGapSubmission[] => {
    if (gap.type === "MISCONCEPTION" && analysis.misconceptions.length > 0) {
      return [{ ...gap, severity: severity(analysis.correctness, 50, 75) }];
    }
    if (gap.type === "MISSING_KNOWLEDGE" && analysis.missingPoints.length > 0) {
      return [{ ...gap, severity: severity(analysis.completeness, 45, 70) }];
    }
    if (gap.type === "INSUFFICIENT_DEPTH" && analysis.depth < 60) {
      return [{ ...gap, severity: severity(analysis.depth, 40, 60) }];
    }
    if (gap.type === "EXPRESSION" && analysis.expressionIssues.length > 0) {
      return [{ ...gap, severity: severity(analysis.expression, 40, 65) }];
    }
    return [];
  });
  const derived: KnowledgeGapSubmission[] = [
    ...analysis.misconceptions.map((summary) => ({
      type: "MISCONCEPTION" as const,
      title: `${topic} misconception`.slice(0, 200),
      summary,
      evidence: answerEvidence,
      severity: severity(analysis.correctness, 50, 75),
      knowledgeNodes: [topic],
    })),
    ...analysis.missingPoints.map((summary) => ({
      type: "MISSING_KNOWLEDGE" as const,
      title: `${topic} missing point`.slice(0, 200),
      summary,
      evidence: answerEvidence,
      severity: severity(analysis.completeness, 45, 70),
      knowledgeNodes: [topic],
    })),
    ...(analysis.depth < 60
      ? [
          {
            type: "INSUFFICIENT_DEPTH" as const,
            title: `${topic} lacks depth`.slice(0, 200),
            summary: `The answer's technical depth score was ${analysis.depth}/100 and needs more mechanism-level reasoning.`,
            evidence: answerEvidence,
            severity: severity(analysis.depth, 40, 60),
            knowledgeNodes: [topic],
          },
        ]
      : []),
    ...analysis.expressionIssues.map((summary) => ({
      type: "EXPRESSION" as const,
      title: "Technical communication issue",
      summary,
      evidence: answerEvidence,
      severity: severity(analysis.expression, 40, 65),
      knowledgeNodes: ["Technical Communication", topic],
    })),
  ];

  const unique = new Map<string, KnowledgeGapSubmission>();
  for (const raw of [...eligibleStaged, ...derived]) {
    const parsed = KnowledgeGapSubmissionSchema.safeParse(raw);
    if (!parsed.success) {
      continue;
    }
    const key = `${parsed.data.type}:${parsed.data.summary.toLocaleLowerCase("en-US")}`;
    if (!unique.has(key)) {
      unique.set(key, parsed.data);
    }
  }
  return [...unique.values()].slice(0, 50);
}
