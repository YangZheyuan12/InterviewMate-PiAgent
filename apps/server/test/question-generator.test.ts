import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  InMemoryCredentialStore,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import {
  InterviewMatePiRuntime,
  type InterviewMateAgentEvent,
} from "../src/agent/runtime/index.js";
import {
  PiInterviewQuestionGenerator,
  type InterviewContext,
} from "../src/modules/interview/index.js";

function createContext(): InterviewContext {
  return {
    interview: {
      id: "interview-day8",
      direction: "AI_AGENT_INTERN",
      mode: "PROJECT_DEEP_DIVE",
      config: {
        maxQuestions: 8,
        maxFollowUpsPerQuestion: 2,
        durationMinutes: 45,
        knowledgeAreas: ["Agent Runtime"],
      },
    },
    candidate: {
      user: {
        id: "candidate-day8",
        email: "candidate@example.com",
        displayName: "Candidate",
      },
      targetDirection: "AI_AGENT_INTERN",
      sources: {
        resume: {
          id: "resume-day8",
          title: "AI Agent Resume",
          originalFileName: "resume.pdf",
          updatedAt: "2026-12-08T00:00:00.000Z",
        },
        job: {
          id: "job-day8",
          title: "AI Agent Intern",
          company: "InterviewMate Labs",
          direction: "AI_AGENT_INTERN",
          updatedAt: "2026-12-08T00:00:00.000Z",
        },
      },
      skills: {
        claimedSkills: [
          {
            id: "skill-pi",
            name: "Pi Agent",
            category: "ai-agent",
            status: "CLAIMED",
            confidence: null,
            source: "resume",
            evidence: { claim: "Built an interview agent" },
          },
        ],
        verifiedSkills: [],
        weakSkills: [],
        unverifiedSkills: [],
      },
      projects: [
        {
          name: "InterviewMate",
          summary: "Built a Pi Agent based interview platform",
          technologies: ["Pi Agent", "TypeScript"],
          highlights: ["Used a native agent loop"],
          deepDivePoints: ["Explain tool result feedback"],
        },
      ],
      technicalClaims: [
        {
          skill: "Pi Agent",
          claim: "Implemented custom tools",
          evidence: "Created typed interview-domain tools",
        },
      ],
      potentialDeepDivePoints: ["How AgentSession controls the loop"],
      jobRequirements: [
        {
          skill: "Agent Runtime",
          description: "Understand agent loops and tool calling",
          required: true,
        },
      ],
      interviewFocusAreas: ["Agent loop", "Tool calling"],
    },
    history: [
      {
        turnNumber: 1,
        question: "What is an LLM agent?",
        questionType: "FUNDAMENTAL",
        knowledgeArea: "Agent basics",
      },
    ],
  };
}

describe("Day 8 Pi question generator", () => {
  it("uses all domain tools and returns the validated submitted question", async () => {
    const faux = fauxProvider({
      provider: `interview-mate-question-${crypto.randomUUID()}`,
    });
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("get_candidate_profile", {})),
      fauxAssistantMessage(fauxToolCall("get_job_requirements", {})),
      fauxAssistantMessage(fauxToolCall("get_question_history", { limit: 10 })),
      fauxAssistantMessage(
        fauxToolCall("search_knowledge", { query: "Pi Agent tool result feedback" }),
      ),
      fauxAssistantMessage(
        fauxToolCall("generate_question", {
          question:
            "在你的 InterviewMate 项目中，Pi Agent 的 Agent Loop 如何完成工具调用结果回传？",
          topic: "Pi Agent Agent Loop",
          questionType: "PROJECT_DEEP_DIVE",
          difficulty: "INTERMEDIATE",
          evidence: "候选人声称在 InterviewMate 中实现了 Pi Agent 自定义工具。",
          expectedKeyPoints: [
            "模型产生工具调用",
            "运行时执行工具",
            "工具结果进入下一轮模型上下文",
          ],
        }),
      ),
    ]);
    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsPath: null,
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    modelRuntime.registerNativeProvider(faux.provider);
    const searchKnowledge = vi.fn(async () => ({
      query: "Pi Agent tool result feedback",
      results: [
        {
          chunkId: "chunk-day12",
          documentId: "document-day12",
          documentName: "Pi Agent Notes",
          sectionTitle: "Tool loop",
          sourceLocation: "lines 4-8",
          excerpt: "A tool result is fed back into the next model turn.",
          score: 1,
        },
      ],
    }));
    const generator = new PiInterviewQuestionGenerator(
      (options) =>
        InterviewMatePiRuntime.create({
          ...options,
          model: faux.getModel(),
          modelRuntime,
        }),
      searchKnowledge,
    );

    const runtimeEvents: InterviewMateAgentEvent[] = [];
    const result = await generator.generate(createContext(), {
      onAgentEvent: (event) => runtimeEvents.push(event),
    });

    expect(result.question).toMatchObject({
      topic: "Pi Agent Agent Loop",
      questionType: "PROJECT_DEEP_DIVE",
      difficulty: "INTERMEDIATE",
    });
    expect(result.question.question).not.toBe("What is an LLM agent?");
    expect(result.piSessionId).toBeTruthy();
    expect(searchKnowledge).toHaveBeenCalledWith(
      "candidate-day8",
      "Pi Agent tool result feedback",
      5,
    );
    expect(faux.state.callCount).toBe(5);
    expect(faux.getPendingResponseCount()).toBe(0);
    expect(runtimeEvents.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        "agent.started",
        "agent.tool.started",
        "agent.tool.completed",
        "agent.settled",
      ]),
    );
    const startedTools = runtimeEvents.filter(
      (event) => event.type === "agent.tool.started",
    );
    const completedTools = runtimeEvents.filter(
      (event) => event.type === "agent.tool.completed",
    );
    expect(startedTools.map((event) => event.toolName)).toEqual([
      "get_candidate_profile",
      "get_job_requirements",
      "get_question_history",
      "search_knowledge",
      "generate_question",
    ]);
    expect(completedTools.map((event) => event.toolCallId)).toEqual(
      startedTools.map((event) => event.toolCallId),
    );
    expect(completedTools.every((event) => !event.isError)).toBe(true);
  });

  it("rejects a run that never submits generate_question", async () => {
    const faux = fauxProvider({
      provider: `interview-mate-question-invalid-${crypto.randomUUID()}`,
    });
    faux.setResponses([fauxAssistantMessage("I will not use the required tools.")]);
    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsPath: null,
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    modelRuntime.registerNativeProvider(faux.provider);
    const generator = new PiInterviewQuestionGenerator((options) =>
      InterviewMatePiRuntime.create({
        ...options,
        model: faux.getModel(),
        modelRuntime,
      }),
    );

    await expect(generator.generate(createContext())).rejects.toThrow(
      "valid structured interview question",
    );
  });
});
