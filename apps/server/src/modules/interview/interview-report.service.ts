import { InterviewDomainError } from "./interview.errors.js";
import { InterviewReportRepository } from "./interview-report.repository.js";

type ReportInterview = NonNullable<
  Awaited<ReturnType<InterviewReportRepository["findOwnedReport"]>>
>;

function rounded(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: readonly number[]): number {
  return values.length === 0
    ? 0
    : rounded(values.reduce((total, value) => total + value, 0) / values.length);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function scoreFor(evaluation: NonNullable<ReportInterview["turns"][number]["evaluation"]>) {
  return rounded(
    (evaluation.correctness +
      evaluation.completeness +
      evaluation.depth +
      evaluation.expression) /
      4,
  );
}

function recommendations(interview: ReportInterview): string[] {
  const gapTypes = new Set(interview.knowledgeGaps.map((gap) => gap.type));
  const items: string[] = [];
  if (gapTypes.has("MISCONCEPTION")) {
    items.push("Correct the identified misconceptions before attempting harder variants of the same topic.");
  }
  if (gapTypes.has("MISSING_KNOWLEDGE")) {
    items.push("Review the missing key points and answer one focused retrieval question for each point.");
  }
  if (gapTypes.has("INSUFFICIENT_DEPTH")) {
    items.push("Practice explaining mechanisms, tradeoffs, and failure cases instead of stopping at definitions.");
  }
  if (gapTypes.has("EXPRESSION")) {
    items.push("Use a conclusion-first structure followed by mechanism, example, and tradeoff.");
  }
  return items.length > 0
    ? items
    : ["Maintain the verified topics with spaced review and a harder follow-up interview."];
}

export class InterviewReportService {
  constructor(private readonly repository: InterviewReportRepository) {}

  async get(userId: string, interviewId: string) {
    const interview = await this.repository.findOwnedReport(userId, interviewId);
    if (!interview) {
      throw new InterviewDomainError(
        "INTERVIEW_NOT_FOUND",
        "Interview was not found for this candidate",
        404,
      );
    }
    if (interview.status !== "COMPLETED") {
      throw new InterviewDomainError(
        "INTERVIEW_REPORT_NOT_READY",
        "Interview report is available only after the interview is completed",
        409,
      );
    }

    const evaluatedTurns = interview.turns.filter(
      (turn): turn is typeof turn & { evaluation: NonNullable<typeof turn.evaluation> } =>
        turn.evaluation !== null,
    );
    const dimensionScores = {
      correctness: average(evaluatedTurns.map((turn) => turn.evaluation.correctness)),
      completeness: average(evaluatedTurns.map((turn) => turn.evaluation.completeness)),
      depth: average(evaluatedTurns.map((turn) => turn.evaluation.depth)),
      expression: average(evaluatedTurns.map((turn) => turn.evaluation.expression)),
    };

    const topics = new Map<
      string,
      { scores: number[]; correctness: number[]; completeness: number[]; depth: number[]; technicalGapCount: number }
    >();
    for (const turn of evaluatedTurns) {
      const topic = turn.knowledgeArea ?? "General technical knowledge";
      const current = topics.get(topic) ?? {
        scores: [],
        correctness: [],
        completeness: [],
        depth: [],
        technicalGapCount: 0,
      };
      current.scores.push(scoreFor(turn.evaluation));
      current.correctness.push(turn.evaluation.correctness);
      current.completeness.push(turn.evaluation.completeness);
      current.depth.push(turn.evaluation.depth);
      current.technicalGapCount += interview.knowledgeGaps.filter(
        (gap) =>
          gap.interviewTurnId === turn.id && gap.type !== "EXPRESSION",
      ).length;
      topics.set(topic, current);
    }
    const topicOutcomes = [...topics.entries()].map(([knowledgeArea, values]) => {
      const correctness = average(values.correctness);
      const completeness = average(values.completeness);
      const depth = average(values.depth);
      const averageScore = average(values.scores);
      const status =
        values.technicalGapCount > 0 ||
        correctness < 60 ||
        completeness < 60 ||
        depth < 60
          ? "WEAK"
          : correctness >= 75 && completeness >= 75 && depth >= 75
            ? "VERIFIED"
            : "UNVERIFIED";
      return {
        knowledgeArea,
        averageScore,
        status,
        evaluatedTurns: values.scores.length,
      };
    });

    const turnNumberById = new Map(
      interview.turns.map((turn) => [turn.id, turn.turnNumber]),
    );
    return {
      interview: {
        id: interview.id,
        title: interview.title,
        direction: interview.direction,
        mode: interview.mode,
        status: interview.status,
        startedAt: interview.startedAt,
        completedAt: interview.completedAt,
      },
      summary: {
        evaluatedTurns: evaluatedTurns.length,
        overallScore: average(Object.values(dimensionScores)),
        dimensions: dimensionScores,
      },
      topicOutcomes,
      strengths: topicOutcomes.filter((topic) => topic.status === "VERIFIED"),
      weaknesses: topicOutcomes.filter((topic) => topic.status === "WEAK"),
      knowledgeGaps: interview.knowledgeGaps.map((gap) => ({
        id: gap.id,
        turnNumber: turnNumberById.get(gap.interviewTurnId) ?? null,
        type: gap.type,
        title: gap.title,
        summary: gap.summary,
        evidence: gap.evidence,
        severity: gap.severity,
        status: gap.status,
        knowledgeNodes: gap.nodes.map(({ relevance, knowledgeNode }) => ({
          id: knowledgeNode.id,
          name: knowledgeNode.name,
          category: knowledgeNode.category,
          relevance,
          relatedNodes: [
            ...knowledgeNode.outgoing.map((relation) => ({
              id: relation.target.id,
              name: relation.target.name,
              relationType: relation.relationType,
              direction: "OUTGOING" as const,
            })),
            ...knowledgeNode.incoming.map((relation) => ({
              id: relation.source.id,
              name: relation.source.name,
              relationType: relation.relationType,
              direction: "INCOMING" as const,
            })),
          ],
        })),
      })),
      turns: evaluatedTurns.map((turn) => ({
        turnNumber: turn.turnNumber,
        questionType: turn.questionType,
        knowledgeArea: turn.knowledgeArea,
        question: turn.question,
        answer: turn.answer,
        score: scoreFor(turn.evaluation),
        evaluation: {
          correctness: turn.evaluation.correctness,
          completeness: turn.evaluation.completeness,
          depth: turn.evaluation.depth,
          expression: turn.evaluation.expression,
          missingPoints: stringArray(turn.evaluation.missingPoints),
          misconceptions: stringArray(turn.evaluation.misconceptions),
          expressionIssues: stringArray(turn.evaluation.expressionIssues),
          nextAction: turn.evaluation.nextAction,
        },
      })),
      recommendations: recommendations(interview),
    };
  }
}
