export const INTERVIEW_STATUSES = [
  "PENDING",
  "RUNNING",
  "WAITING_ANSWER",
  "EVALUATING",
  "FOLLOW_UP",
  "COMPLETED",
  "CANCELLED",
  "FAILED",
] as const;

export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export const INTERVIEW_ACTIONS = [
  "START",
  "QUESTION_READY",
  "SUBMIT_ANSWER",
  "REQUEST_FOLLOW_UP",
  "ASK_NEXT",
  "COMPLETE",
  "CANCEL",
  "FAIL",
] as const;

export type InterviewAction = (typeof INTERVIEW_ACTIONS)[number];

const TRANSITIONS: Readonly<
  Record<InterviewStatus, Partial<Record<InterviewAction, InterviewStatus>>>
> = {
  PENDING: { START: "RUNNING", CANCEL: "CANCELLED", FAIL: "FAILED" },
  RUNNING: {
    QUESTION_READY: "WAITING_ANSWER",
    COMPLETE: "COMPLETED",
    CANCEL: "CANCELLED",
    FAIL: "FAILED",
  },
  WAITING_ANSWER: {
    SUBMIT_ANSWER: "EVALUATING",
    COMPLETE: "COMPLETED",
    CANCEL: "CANCELLED",
    FAIL: "FAILED",
  },
  EVALUATING: {
    REQUEST_FOLLOW_UP: "FOLLOW_UP",
    ASK_NEXT: "WAITING_ANSWER",
    COMPLETE: "COMPLETED",
    CANCEL: "CANCELLED",
    FAIL: "FAILED",
  },
  FOLLOW_UP: {
    QUESTION_READY: "WAITING_ANSWER",
    COMPLETE: "COMPLETED",
    CANCEL: "CANCELLED",
    FAIL: "FAILED",
  },
  COMPLETED: {},
  CANCELLED: {},
  FAILED: {},
};

export function isInterviewStatus(value: string): value is InterviewStatus {
  return INTERVIEW_STATUSES.some((status) => status === value);
}

export function getNextInterviewStatus(
  current: InterviewStatus,
  action: InterviewAction,
): InterviewStatus | undefined {
  return TRANSITIONS[current][action];
}

export function transitionInterview(
  current: InterviewStatus,
  action: InterviewAction,
): InterviewStatus {
  const next = getNextInterviewStatus(current, action);
  if (next === undefined) {
    throw new Error(`Action ${action} is not allowed while interview is ${current}`);
  }
  return next;
}
