import { useEffect, useRef, useState, type FormEvent } from "react";
import type { JobDirection } from "@interview-mate/shared";
import {
  abortInterview,
  createInterview,
  fetchInterview,
  interviewEventUrl,
  startInterview,
  submitInterviewAnswer,
  type InterviewEventView,
  type InterviewView,
} from "../api/interview";

const eventTypes = [
  "interview.started",
  "question.generated",
  "answer.received",
  "evaluation.completed",
  "followup.generated",
  "interview.completed",
  "interview.failed",
  "interview.cancelled",
  "agent.progress",
] as const;

const directionLabels: Record<JobDirection, string> = {
  FRONTEND_INTERN: "前端开发实习生",
  BACKEND_INTERN: "后端开发实习生",
  AI_AGENT_INTERN: "AI Agent 开发实习生",
};

const eventLabels: Record<string, string> = {
  "interview.started": "面试已开始",
  "question.generated": "新问题已生成",
  "answer.received": "回答已收到",
  "evaluation.completed": "回答评价完成",
  "followup.generated": "已生成自适应追问",
  "interview.completed": "面试已完成",
  "interview.failed": "面试执行失败",
  "interview.cancelled": "面试已取消",
  "agent.progress": "Agent 处理中",
};

type RoomAction =
  | { status: "idle" }
  | { status: "working"; message: string }
  | { status: "error"; message: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "发生未知错误";
}

export function InterviewRoom({ candidateId }: { candidateId: string | null }) {
  const [direction, setDirection] =
    useState<JobDirection>("BACKEND_INTERN");
  const [mode, setMode] = useState("COMPREHENSIVE");
  const [interview, setInterview] = useState<InterviewView | null>(null);
  const [answer, setAnswer] = useState("");
  const [events, setEvents] = useState<InterviewEventView[]>([]);
  const [connection, setConnection] = useState("未连接");
  const [action, setAction] = useState<RoomAction>({ status: "idle" });
  const seenEventIds = useRef(new Set<number>());

  useEffect(() => {
    if (!candidateId || !interview) {
      return;
    }
    const source = new EventSource(interviewEventUrl(interview.id, candidateId));
    setConnection("连接中");
    source.onopen = () => setConnection("实时连接已建立");
    source.onerror = () => setConnection("连接中断，正在重连");

    const handle = (rawEvent: Event): void => {
      const message = rawEvent as MessageEvent<string>;
      const event = JSON.parse(message.data) as InterviewEventView;
      if (seenEventIds.current.has(event.id)) {
        return;
      }
      seenEventIds.current.add(event.id);
      setEvents((current) => [...current, event].slice(-30));
      if (event.type !== "agent.progress") {
        void fetchInterview(interview.id, candidateId).then(setInterview);
      }
      if (
        event.type === "interview.completed" ||
        event.type === "interview.failed" ||
        event.type === "interview.cancelled"
      ) {
        source.close();
        setConnection("连接已关闭");
      }
    };
    for (const type of eventTypes) {
      source.addEventListener(type, handle);
    }
    return () => source.close();
  }, [candidateId, interview?.id]);

  const run = async (message: string, operation: () => Promise<InterviewView>) => {
    setAction({ status: "working", message });
    try {
      const result = await operation();
      setInterview(result);
      setAction({ status: "idle" });
      return result;
    } catch (error: unknown) {
      setAction({ status: "error", message: errorMessage(error) });
      return null;
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidateId) {
      setAction({ status: "error", message: "请先在上方创建候选人空间" });
      return;
    }
    seenEventIds.current.clear();
    setEvents([]);
    await run("正在创建面试…", () =>
      createInterview({
        userId: candidateId,
        direction,
        mode: mode as "COMPREHENSIVE" | "FUNDAMENTALS" | "PROJECT_DEEP_DIVE",
      }),
    );
  };

  const handleAnswer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidateId || !interview || !answer.trim()) {
      return;
    }
    const turnNumber = interview.currentTurnNumber;
    const result = await run("Agent 正在评价并决定下一步…", () =>
      submitInterviewAnswer(
        interview.id,
        candidateId,
        turnNumber,
        answer.trim(),
      ),
    );
    if (result) {
      setAnswer("");
    }
  };

  const currentTurn = interview?.turns.find(
    (turn) => turn.turnNumber === interview.currentTurnNumber,
  );
  const latestEvaluation = [...(interview?.turns ?? [])]
    .reverse()
    .find((turn) => turn.evaluation)?.evaluation;
  const canAnswer = interview?.status === "WAITING_ANSWER" && currentTurn;
  const terminal = ["COMPLETED", "CANCELLED", "FAILED"].includes(
    interview?.status ?? "",
  );

  return (
    <section className="interview-room" aria-labelledby="interview-room-title">
      <div className="section-heading">
        <div>
          <p className="section-kicker">Day 11 · Live Interview Room</p>
          <h2 id="interview-room-title">动态模拟面试</h2>
          <p>业务事件通过 SSE 实时到达；回答评价后由后端决定追问、换题或结束。</p>
        </div>
        <span className="connection-status">{connection}</span>
      </div>

      {!interview ? (
        <form className="interview-setup" onSubmit={handleCreate}>
          <label>
            面试方向
            <select
              value={direction}
              onChange={(event) => setDirection(event.target.value as JobDirection)}
            >
              {Object.entries(directionLabels).map(([value, label]) => (
                <option value={value} key={value}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            面试模式
            <select value={mode} onChange={(event) => setMode(event.target.value)}>
              <option value="COMPREHENSIVE">综合模拟</option>
              <option value="FUNDAMENTALS">八股专项</option>
              <option value="PROJECT_DEEP_DIVE">项目深挖</option>
            </select>
          </label>
          <button type="submit" disabled={!candidateId || action.status === "working"}>
            创建面试
          </button>
        </form>
      ) : (
        <div className="room-grid">
          <div className="question-stage">
            <div className="room-meta">
              <span>{directionLabels[interview.direction]}</span>
              <span>{interview.status}</span>
              <span>第 {interview.currentTurnNumber} 轮</span>
            </div>
            {terminal ? (
              <div className="room-finished">
                <p className="question-topic">{interview.status}</p>
                <h3 className="question-text">本场面试已结束</h3>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => {
                    setInterview(null);
                    setEvents([]);
                    seenEventIds.current.clear();
                    setConnection("未连接");
                  }}
                >
                  创建新面试
                </button>
              </div>
            ) : interview.status === "PENDING" ? (
              <button
                type="button"
                disabled={action.status === "working" || !candidateId}
                onClick={() => {
                  if (candidateId) {
                    void run("Agent 正在生成首题…", () =>
                      startInterview(interview.id, candidateId),
                    );
                  }
                }}
              >
                开始面试
              </button>
            ) : currentTurn?.question ? (
              <>
                <p className="question-topic">
                  {currentTurn.questionType} · {currentTurn.knowledgeArea}
                </p>
                <h3 className="question-text">{currentTurn.question}</h3>
                {canAnswer && (
                  <form className="answer-form" onSubmit={handleAnswer}>
                    <textarea
                      rows={7}
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      placeholder="说明你的判断、原理和取舍…"
                    />
                    <button disabled={!answer.trim() || action.status === "working"}>
                      提交回答
                    </button>
                  </form>
                )}
              </>
            ) : (
              <p className="empty-text">Agent 正在准备下一步…</p>
            )}
            {!terminal && interview.status !== "PENDING" && (
              <button
                className="secondary-button room-abort"
                type="button"
                disabled={action.status === "working" || !candidateId}
                onClick={() => {
                  if (candidateId) {
                    void run("正在中止面试…", () =>
                      abortInterview(interview.id, candidateId),
                    );
                  }
                }}
              >
                中止面试
              </button>
            )}
          </div>

          <aside className="interview-sidebar">
            <section>
              <h3>最近评价</h3>
              {latestEvaluation ? (
                <div className="score-grid">
                  <span>正确性 <strong>{latestEvaluation.correctness}</strong></span>
                  <span>完整性 <strong>{latestEvaluation.completeness}</strong></span>
                  <span>深度 <strong>{latestEvaluation.depth}</strong></span>
                  <span>表达 <strong>{latestEvaluation.expression}</strong></span>
                </div>
              ) : <p className="empty-text">提交回答后显示</p>}
            </section>
            <section>
              <h3>实时事件</h3>
              <ol className="event-list">
                {events.map((event) => (
                  <li key={event.id}>
                    <span>{event.id}</span>
                    <div>
                      {eventLabels[event.type] ?? event.type}
                      {event.type === "agent.progress" &&
                        typeof event.payload["label"] === "string" && (
                          <small>{event.payload["label"]}</small>
                        )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </aside>
        </div>
      )}

      {action.status !== "idle" && (
        <p className={`action-message ${action.status === "error" ? "action-message--error" : ""}`}>
          {action.message}
        </p>
      )}
    </section>
  );
}
