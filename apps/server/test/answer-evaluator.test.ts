import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  InMemoryCredentialStore,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { InterviewMatePiRuntime } from "../src/agent/runtime/index.js";
import {
  PiInterviewAnswerEvaluator,
  type AnswerEvaluationContext,
} from "../src/modules/interview/index.js";

function createContext(): AnswerEvaluationContext {
  return {
    interview: {
      id: "interview-day9",
      userId: "candidate-day9",
      direction: "BACKEND_INTERN",
      mode: "PROJECT_DEEP_DIVE",
    },
    turn: {
      id: "turn-day9",
      turnNumber: 1,
      question: "How does the Node.js event loop schedule asynchronous work?",
      questionType: "FUNDAMENTAL",
      topic: "Node.js event loop",
      difficulty: "INTERMEDIATE",
      evidence: "The target role requires Node.js runtime knowledge.",
      expectedKeyPoints: ["event loop phases", "microtasks", "I/O callbacks"],
    },
    answer:
      "The event loop moves through phases, runs callbacks, and drains promise microtasks between callback work.",
  };
}

async function createEvaluatorWithResponse(
  parameters: Parameters<typeof fauxToolCall>[1],
) {
  const faux = fauxProvider({
    provider: `interview-mate-evaluation-${crypto.randomUUID()}`,
  });
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("record_knowledge_gap", {
        type: "MISSING_KNOWLEDGE",
        title: "Missing poll phase detail",
        summary: "The answer omitted poll phase behavior.",
        evidence: "The answer named phases without explaining the poll phase.",
        severity: "MEDIUM",
        knowledgeNodes: ["Node.js Event Loop", "Poll Phase"],
      }),
    ),
    fauxAssistantMessage(fauxToolCall("evaluate_answer", parameters)),
  ]);
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  return {
    faux,
    evaluator: new PiInterviewAnswerEvaluator((options) =>
      InterviewMatePiRuntime.create({
        ...options,
        model: faux.getModel(),
        modelRuntime,
      }),
    ),
  };
}

describe("Day 9 Pi answer evaluator", () => {
  it("runs the native Agent Loop and returns a validated tool submission", async () => {
    const { evaluator, faux } = await createEvaluatorWithResponse({
      correctness: 86,
      completeness: 74,
      depth: 65,
      expression: 90,
      missingPoints: ["poll phase details"],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "deepen",
      nextQuestion: "When are promise microtasks drained?",
    });

    const result = await evaluator.evaluate(createContext());

    expect(result.analysis).toMatchObject({
      correctness: 86,
      completeness: 74,
      depth: 65,
      expression: 90,
      nextAction: "deepen",
    });
    expect(result.piSessionId).toBeTruthy();
    expect(result.knowledgeGaps).toEqual([
      expect.objectContaining({
        type: "MISSING_KNOWLEDGE",
        knowledgeNodes: ["Node.js Event Loop", "Poll Phase"],
      }),
    ]);
    expect(faux.state.callCount).toBe(2);
    expect(faux.getPendingResponseCount()).toBe(0);
  });

  it("rejects a model decision that violates backend business rules", async () => {
    const { evaluator } = await createEvaluatorWithResponse({
      correctness: 35,
      completeness: 40,
      depth: 30,
      expression: 70,
      missingPoints: ["event loop phases"],
      misconceptions: ["All async callbacks execute immediately"],
      expressionIssues: [],
      nextAction: "advance",
    });

    await expect(evaluator.evaluate(createContext())).rejects.toThrow(
      "valid structured answer evaluation",
    );
  });
});
