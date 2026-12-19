import { describe, expect, it } from "vitest";
import {
  INTERVIEW_ACTIONS,
  getNextInterviewStatus,
  isInterviewStatus,
  transitionInterview,
} from "../src/modules/interview/index.js";

describe("Day 7 interview state machine", () => {
  it("supports the normal interview and follow-up flow", () => {
    expect(transitionInterview("PENDING", "START")).toBe("RUNNING");
    expect(transitionInterview("RUNNING", "QUESTION_READY")).toBe(
      "WAITING_ANSWER",
    );
    expect(transitionInterview("WAITING_ANSWER", "SUBMIT_ANSWER")).toBe(
      "EVALUATING",
    );
    expect(transitionInterview("EVALUATING", "REQUEST_FOLLOW_UP")).toBe(
      "FOLLOW_UP",
    );
    expect(transitionInterview("FOLLOW_UP", "QUESTION_READY")).toBe(
      "WAITING_ANSWER",
    );
    expect(transitionInterview("EVALUATING", "ASK_NEXT")).toBe(
      "WAITING_ANSWER",
    );
    expect(transitionInterview("EVALUATING", "COMPLETE")).toBe("COMPLETED");
  });

  it("allows cancellation and failure only before a terminal state", () => {
    expect(transitionInterview("PENDING", "CANCEL")).toBe("CANCELLED");
    expect(transitionInterview("RUNNING", "FAIL")).toBe("FAILED");
    expect(getNextInterviewStatus("COMPLETED", "CANCEL")).toBeUndefined();
    expect(getNextInterviewStatus("CANCELLED", "START")).toBeUndefined();
    expect(getNextInterviewStatus("FAILED", "START")).toBeUndefined();
    expect(() => transitionInterview("COMPLETED", "START")).toThrow(
      "not allowed",
    );
  });

  it("keeps every terminal state immutable for every supported action", () => {
    for (const status of ["COMPLETED", "CANCELLED", "FAILED"] as const) {
      for (const action of INTERVIEW_ACTIONS) {
        expect(getNextInterviewStatus(status, action)).toBeUndefined();
      }
    }
  });

  it("rejects unknown persisted statuses before transition logic", () => {
    expect(isInterviewStatus("WAITING_ANSWER")).toBe(true);
    expect(isInterviewStatus("PAUSED")).toBe(false);
    expect(isInterviewStatus(1 as unknown as string)).toBe(false);
  });
});
