import type { InterviewStatus } from "@interview-mate/shared";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleStop,
  LoaderCircle,
  RefreshCw,
  Send,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  abortInterview,
  continueInterview,
  fetchInterview,
  startInterview,
  submitInterviewAnswer,
  type InterviewEventView,
  type InterviewView,
} from "../api/interview";
import { ErrorState, LoadingState } from "../components/feedback";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Textarea } from "../components/ui/textarea";
import { useInterviewEvents } from "../hooks/use-interview-events";
import { cn } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

const terminalStatuses = new Set<InterviewStatus>(["COMPLETED", "CANCELLED", "FAILED"]);

const statusLabels: Record<InterviewStatus, string> = {
  PENDING: "待开始",
  RUNNING: "正在生成首题",
  WAITING_ANSWER: "等待回答",
  EVALUATING: "正在评价",
  FOLLOW_UP: "正在准备追问",
  COMPLETED: "面试完成",
  CANCELLED: "已中止",
  FAILED: "执行失败",
};

type Action = "starting" | "submitting" | "retrying" | null;

export function InterviewRoomPage() {
  const { id } = useParams<{ id: string }>();
  const candidate = useCandidateStore((state) => state.candidate);
  const [interview, setInterview] = useState<InterviewView | null>(null);
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action>(null);
  const [aborting, setAborting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activityLabel, setActivityLabel] = useState("正在恢复面试状态");

  const refresh = useCallback(async () => {
    if (!id || !candidate) return;
    const next = await fetchInterview(id, candidate.id);
    setInterview(next);
  }, [candidate, id]);

  useEffect(() => {
    if (!id || !candidate) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void fetchInterview(id, candidate.id)
      .then((next) => {
        if (active) setInterview(next);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorMessage(reason, "面试读取失败"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [candidate, id]);

  const handleBusinessEvent = useCallback(
    (event: InterviewEventView) => {
      setActivityLabel(eventLabel(event));
      if (event.type !== "agent.progress") {
        void refresh().catch((reason: unknown) => {
          setError(errorMessage(reason, "面试状态刷新失败"));
        });
      }
    },
    [refresh],
  );

  const eventStreamEnabled = Boolean(
    id && candidate && (!interview || !terminalStatuses.has(interview.status)),
  );
  const { events, connection, reconnect } = useInterviewEvents({
    interviewId: id,
    userId: candidate?.id,
    enabled: eventStreamEnabled,
    onEvent: handleBusinessEvent,
  });

  const currentTurn = useMemo(
    () =>
      interview?.turns.find((turn) => turn.turnNumber === interview.currentTurnNumber) ??
      interview?.turns.at(-1) ??
      null,
    [interview],
  );

  const run = async (nextAction: Exclude<Action, null>, task: () => Promise<InterviewView>) => {
    setAction(nextAction);
    setError(null);
    try {
      const next = await task();
      setInterview(next);
      return next;
    } catch (reason: unknown) {
      setError(errorMessage(reason, "面试操作失败"));
      try {
        await refresh();
      } catch {
        // Keep the actionable error from the failed operation.
      }
      return null;
    } finally {
      setAction(null);
    }
  };

  const handleStart = () => {
    if (!id || !candidate) return;
    setActivityLabel("Agent 正在生成第一道问题");
    void run("starting", () => startInterview(id, candidate.id));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id || !candidate || !currentTurn || !answer.trim()) return;
    const submittedAnswer = answer.trim();
    setActivityLabel("回答已提交，Agent 正在评价");
    void run("submitting", () =>
      submitInterviewAnswer(id, candidate.id, currentTurn.turnNumber, submittedAnswer),
    ).then((next) => {
      if (next) setAnswer("");
    });
  };

  const handleRetry = () => {
    if (!id || !candidate) return;
    setActivityLabel("正在重试生成下一题");
    void run("retrying", () => continueInterview(id, candidate.id));
  };

  const handleAbort = async () => {
    if (!id || !candidate || !interview || terminalStatuses.has(interview.status)) return;
    if (!window.confirm("确定中止这场面试吗？已经完成的问答仍会保留。")) return;
    setAborting(true);
    setError(null);
    try {
      setInterview(await abortInterview(id, candidate.id));
      setActivityLabel("面试已中止");
    } catch (reason: unknown) {
      setError(errorMessage(reason, "中止面试失败"));
    } finally {
      setAborting(false);
    }
  };

  if (!candidate) return <MissingCandidate />;
  if (!id) return <ErrorState message="面试地址无效。" />;
  if (loading) return <LoadingState label="正在恢复面试状态…" />;
  if (!interview) {
    return (
      <div className="space-y-4">
        <ErrorState message={error ?? "未找到这场面试。"} />
        <Button asChild variant="outline"><Link to="/"><ArrowLeft className="size-4" />返回总览</Link></Button>
      </div>
    );
  }

  const maxQuestions = interview.config?.maxQuestions ?? 10;
  const progress = Math.min(100, Math.round((interview.currentTurnNumber / maxQuestions) * 100));
  const isTerminal = terminalStatuses.has(interview.status);
  const canRetryAdvance = interview.status === "EVALUATING" || interview.status === "FOLLOW_UP";

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link to="/" className="mb-3 inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-300"><ArrowLeft className="size-3.5" />返回总览</Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{interview.title ?? directionLabel(interview.direction)}</h1>
            <Badge>{statusLabels[interview.status]}</Badge>
          </div>
          <p className="mt-2 text-sm text-slate-500">{modeLabel(interview.mode)} · 第 {interview.currentTurnNumber || 1} / {maxQuestions} 题</p>
        </div>
        <div className="flex items-center gap-2">
          {!isTerminal && (
            <Button variant="danger" size="sm" disabled={aborting} onClick={handleAbort}>
              <CircleStop className="size-4" />{aborting ? "正在中止…" : "中止面试"}
            </Button>
          )}
        </div>
      </header>

      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800" aria-label={`面试进度 ${progress}%`}>
        <div className="h-full rounded-full bg-violet-400 transition-all" style={{ width: `${progress}%` }} />
      </div>

      {error && <ErrorState message={error} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <main className="space-y-5">
          {interview.status === "PENDING" ? (
            <StartPanel action={action} onStart={handleStart} />
          ) : isTerminal ? (
            <TerminalPanel interview={interview} />
          ) : (
            <Card className="overflow-hidden">
              <CardHeader className="border-b border-slate-800 bg-slate-900/40">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2"><Badge>{questionTypeLabel(currentTurn?.questionType)}</Badge>{currentTurn?.knowledgeArea && <span className="text-xs text-slate-500">{currentTurn.knowledgeArea}</span>}</div>
                  <span className="text-xs text-slate-600">Question {currentTurn?.turnNumber ?? interview.currentTurnNumber}</span>
                </div>
                <CardTitle className="pt-3 text-xl leading-8">{currentTurn?.question ?? "Agent 正在准备问题…"}</CardTitle>
              </CardHeader>
              <CardContent className="pt-5">
                {interview.status === "WAITING_ANSWER" && currentTurn?.question ? (
                  <form className="space-y-4" onSubmit={handleSubmit}>
                    <Textarea
                      autoFocus
                      rows={10}
                      maxLength={20_000}
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                      placeholder="先给出结论，再解释原理、例子和取舍。"
                    />
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-slate-600">{answer.length} / 20000 · Ctrl/⌘ + Enter 提交</p>
                      <Button disabled={!answer.trim() || action !== null}><Send className="size-4" />{action === "submitting" ? "正在评价…" : "提交回答"}</Button>
                    </div>
                  </form>
                ) : (
                  <ProcessingPanel label={activityLabel} />
                )}
                {canRetryAdvance && error && (
                  <Button className="mt-4" variant="outline" disabled={action !== null} onClick={handleRetry}><RefreshCw className="size-4" />{action === "retrying" ? "正在重试…" : "重试生成下一题"}</Button>
                )}
              </CardContent>
            </Card>
          )}

          {currentTurn?.evaluation && <EvaluationSummary evaluation={currentTurn.evaluation} />}
        </main>

        <aside className="space-y-5">
          <RuntimeStatus connection={connection} label={activityLabel} onReconnect={reconnect} />
          <EventTimeline events={events} />
        </aside>
      </div>
    </div>
  );
}

function StartPanel({ action, onStart }: { action: Action; onStart(): void }) {
  return <Card><CardContent className="py-12 text-center"><span className="mx-auto grid size-12 place-items-center rounded-xl bg-violet-500/10 text-violet-300"><Sparkles className="size-5" /></span><h2 className="mt-5 text-xl font-bold">准备好后开始面试</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">开始后 Agent 会结合候选人画像、简历证据和岗位要求生成第一题。</p><Button size="lg" className="mt-6" disabled={action !== null} onClick={onStart}>{action === "starting" ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}{action === "starting" ? "正在生成首题…" : "开始面试"}</Button></CardContent></Card>;
}

function TerminalPanel({ interview }: { interview: InterviewView }) {
  const completed = interview.status === "COMPLETED";
  const Icon = completed ? CheckCircle2 : AlertTriangle;
  return <Card><CardContent className="py-12 text-center"><span className={cn("mx-auto grid size-12 place-items-center rounded-full", completed ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300")}><Icon className="size-5" /></span><h2 className="mt-5 text-xl font-bold">{statusLabels[interview.status]}</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">{completed ? "本场回答已经完成结构化评价，可查看四维评分、知识漏洞和能力画像变化。" : "已完成的问答仍然保留，你可以返回总览重新配置一场面试。"}</p><div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">{completed && <Button asChild><Link to={`/interviews/${interview.id}/report`}>查看面试报告<ArrowRight className="size-4" /></Link></Button>}<Button asChild variant="outline"><Link to="/interviews/new">创建新面试</Link></Button></div></CardContent></Card>;
}

function ProcessingPanel({ label }: { label: string }) {
  return <div className="flex min-h-48 flex-col items-center justify-center text-center"><LoaderCircle className="size-6 animate-spin text-violet-400" /><p className="mt-4 text-sm font-medium text-slate-300">{label}</p><p className="mt-2 text-xs text-slate-600">可以中止当前 Agent 操作，页面会保留已经落库的内容。</p></div>;
}

function EvaluationSummary({ evaluation }: { evaluation: NonNullable<InterviewView["turns"][number]["evaluation"]> }) {
  const dimensions = [["正确性", evaluation.correctness], ["完整性", evaluation.completeness], ["技术深度", evaluation.depth], ["表达", evaluation.expression]] as const;
  return <Card><CardHeader><CardTitle>上一轮即时评价</CardTitle></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-4">{dimensions.map(([label, score]) => <div key={label} className="rounded-lg border border-slate-800 bg-slate-900/40 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-bold">{score}</p></div>)}</div>{(evaluation.missingPoints.length > 0 || evaluation.misconceptions.length > 0) && <div className="mt-4 grid gap-3 sm:grid-cols-2"><FeedbackList title="遗漏点" items={evaluation.missingPoints} /><FeedbackList title="概念偏差" items={evaluation.misconceptions} /></div>}</CardContent></Card>;
}

function FeedbackList({ title, items }: { title: string; items: string[] }) {
  return <div><p className="mb-2 text-xs font-semibold text-slate-400">{title}</p>{items.length === 0 ? <p className="text-xs text-slate-600">未发现</p> : <ul className="space-y-1 text-xs leading-5 text-slate-500">{items.map((item) => <li key={item}>• {item}</li>)}</ul>}</div>;
}

function RuntimeStatus({ connection, label, onReconnect }: { connection: string; label: string; onReconnect(): void }) {
  const online = connection === "connected";
  return <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">Agent 状态</CardTitle>{online ? <Wifi className="size-4 text-emerald-400" /> : <WifiOff className="size-4 text-slate-600" />}</CardHeader><CardContent><div className="flex items-start gap-3"><Activity className="mt-0.5 size-4 shrink-0 text-violet-400" /><div><p className="text-sm text-slate-300">{label}</p><p className="mt-1 text-xs text-slate-600">事件通道：{connectionLabel(connection)}</p></div></div>{connection === "reconnecting" && <Button className="mt-4 w-full" variant="outline" size="sm" onClick={onReconnect}><RefreshCw className="size-3.5" />立即重连</Button>}</CardContent></Card>;
}

function EventTimeline({ events }: { events: InterviewEventView[] }) {
  const visible = events.filter((event) => event.type !== "agent.progress").slice(-6).reverse();
  return <Card><CardHeader><CardTitle className="text-sm">本场进展</CardTitle></CardHeader><CardContent>{visible.length === 0 ? <p className="text-xs leading-5 text-slate-600">开始面试后，这里会显示问题生成、评价和追问等业务事件。</p> : <ol className="space-y-4">{visible.map((event) => <li key={event.id} className="flex gap-3"><span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-violet-400" /><div><p className="text-xs font-medium text-slate-300">{eventLabel(event)}</p><p className="mt-1 text-[11px] text-slate-600">{new Date(event.occurredAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</p></div></li>)}</ol>}</CardContent></Card>;
}

function MissingCandidate() {
  return <Card className="mx-auto max-w-xl"><CardContent className="py-12 text-center"><h1 className="text-xl font-bold">请先选择候选人</h1><p className="mt-2 text-sm text-slate-500">面试数据按候选人隔离，无法在未选择身份时恢复场次。</p><Button asChild className="mt-6"><Link to="/profile">前往求职画像</Link></Button></CardContent></Card>;
}

function eventLabel(event: InterviewEventView): string {
  if (event.type === "agent.progress" && typeof event.payload.label === "string") return event.payload.label;
  return {
    "interview.started": "面试已开始",
    "question.generated": "新问题已生成",
    "answer.received": "回答已收到",
    "evaluation.completed": "回答评价已完成",
    "followup.generated": "自适应追问已生成",
    "interview.completed": "面试已完成",
    "interview.failed": "面试执行失败",
    "interview.cancelled": "面试已中止",
    "agent.progress": "Agent 正在处理",
  }[event.type];
}

function connectionLabel(connection: string): string {
  return { idle: "未连接", connecting: "连接中", connected: "实时连接", reconnecting: "正在重连", closed: "已关闭" }[connection] ?? connection;
}

function questionTypeLabel(type: string | null | undefined): string {
  return type === "FOLLOW_UP" ? "自适应追问" : type === "PROJECT" ? "项目深挖" : "技术问题";
}

function directionLabel(direction: string): string {
  return { FRONTEND_INTERN: "前端开发模拟面试", BACKEND_INTERN: "后端开发模拟面试", AI_AGENT_INTERN: "AI Agent 模拟面试" }[direction] ?? direction;
}

function modeLabel(mode: string): string {
  return { COMPREHENSIVE: "综合模拟", FUNDAMENTALS: "基础专项", PROJECT_DEEP_DIVE: "项目深挖" }[mode] ?? mode;
}

function errorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
