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
  PiLearningPlanGenerator,
  type LearningPlanContext,
} from "../src/modules/learning/index.js";

const context: LearningPlanContext = {
  userId: "candidate-day14",
  interviewId: "interview-day14",
  durationDays: 3,
  gaps: [
    {
      id: "gap-event-loop",
      type: "MISCONCEPTION",
      title: "Event-loop ordering misconception",
      summary: "The candidate treated all callbacks as immediate.",
      evidence: "All callbacks execute immediately.",
      severity: "HIGH",
      knowledgeNodes: ["Node.js Event Loop"],
    },
  ],
};

describe("Day 14 Pi learning-plan generator", () => {
  it("runs the native Agent Loop and accepts one terminating structured submission", async () => {
    const faux = fauxProvider({
      provider: `interview-mate-learning-${crypto.randomUUID()}`,
    });
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall("generate_learning_plan", {
          title: "Event-loop recovery plan",
          summary: "Rebuild the scheduling model and verify it with a scenario.",
          tasks: [
            {
              dayNumber: 1,
              priority: "HIGH",
              title: "Map the event-loop phases",
              description: "Draw the phase order and annotate microtask checkpoints.",
              estimatedMinutes: 45,
              knowledgeNode: "Node.js Event Loop",
              sourceGapIds: ["gap-event-loop"],
              resources: [{ title: "Node.js event-loop notes" }],
              retestQuestion:
                "Given timers, I/O callbacks, and promises, explain their execution order.",
            },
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
    const generator = new PiLearningPlanGenerator((options) =>
      InterviewMatePiRuntime.create({
        ...options,
        model: faux.getModel(),
        modelRuntime,
      }),
    );

    const result = await generator.generate(context);

    expect(result.plan).toMatchObject({
      title: "Event-loop recovery plan",
      tasks: [
        {
          priority: "HIGH",
          sourceGapIds: ["gap-event-loop"],
          knowledgeNode: "Node.js Event Loop",
        },
      ],
    });
    expect(result.piSessionId).toBeTruthy();
    expect(faux.state.callCount).toBe(1);
    expect(faux.getPendingResponseCount()).toBe(0);
  });
});
