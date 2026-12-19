import {
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  CircleAlert,
  Lightbulb,
  RotateCcw,
  Target,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { fetchInterviewReport, type InterviewReport } from "../api/interview";
import { ErrorState, LoadingState } from "../components/feedback";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { cn, formatDate } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

const dimensionLabels = {
  correctness: "正确性",
  completeness: "完整性",
  depth: "技术深度",
  expression: "表达能力",
} as const;

export function InterviewReportPage() {
  const { id } = useParams<{ id: string }>();
  const candidate = useCandidateStore((state) => state.candidate);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!id || !candidate) return;
    let active = true;
    setReport(null);
    setError(null);
    void fetchInterviewReport(id, candidate.id)
      .then((next) => {
        if (active) setReport(next);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "报告读取失败");
      });
    return () => {
      active = false;
    };
  }, [candidate, id, retryKey]);

  if (!candidate) {
    return <ErrorState message="请先在求职画像页面选择候选人，再查看面试报告。" />;
  }
  if (!id) return <ErrorState message="报告地址无效。" />;
  if (error) {
    return <div className="space-y-4"><ErrorState message={error} /><div className="flex gap-3"><Button variant="outline" onClick={() => setRetryKey((value) => value + 1)}><RotateCcw className="size-4" />重试</Button><Button asChild variant="ghost"><Link to={`/interviews/${id}`}>返回面试</Link></Button></div></div>;
  }
  if (!report) return <LoadingState label="正在生成结构化面试报告…" />;

  return (
    <div className="space-y-7">
      <header className="flex flex-col gap-5 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link to={`/interviews/${id}`} className="mb-3 inline-flex items-center gap-2 text-xs text-slate-500 hover:text-slate-300"><ArrowLeft className="size-3.5" />返回面试房间</Link>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-400">Interview report</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">{report.interview.title ?? "技术面试报告"}</h1>
          <p className="mt-2 text-sm text-slate-500">{directionLabel(report.interview.direction)} · {modeLabel(report.interview.mode)} · {report.interview.completedAt ? formatDate(report.interview.completedAt) : "已完成"}</p>
        </div>
        <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link to={`/learning?interviewId=${id}`}>生成学习计划</Link></Button><Button asChild><Link to="/interviews/new">再练一场<ArrowRight className="size-4" /></Link></Button></div>
      </header>

      <section className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="grid place-items-center p-6 text-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">综合评分</p>
            <p className={cn("mt-3 text-6xl font-black tracking-tight", scoreColor(report.summary.overallScore))}>{report.summary.overallScore}</p>
            <p className="mt-2 text-xs text-slate-600">基于 {report.summary.evaluatedTurns} 轮有效回答</p>
          </div>
        </Card>
        <Card>
          <CardHeader><CardTitle>四维能力评分</CardTitle></CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            {Object.entries(report.summary.dimensions).map(([key, value]) => <ScoreBar key={key} label={dimensionLabels[key as keyof typeof dimensionLabels]} value={value} />)}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader><div className="flex items-center gap-2"><CheckCircle2 className="size-4 text-emerald-400" /><CardTitle>能力画像变化</CardTitle></div><p className="text-xs text-slate-500">本场面试为技能状态提供的验证证据</p></CardHeader>
          <CardContent>
            {report.topicOutcomes.length === 0 ? <EmptyText text="本场没有可聚合的知识领域。" /> : <div className="space-y-3">{report.topicOutcomes.map((topic) => <div key={topic.knowledgeArea} className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900/35 p-4"><div><p className="text-sm font-semibold text-slate-200">{topic.knowledgeArea}</p><p className="mt-1 text-xs text-slate-600">{topic.evaluatedTurns} 轮证据 · 平均 {topic.averageScore} 分</p></div><Badge className={topic.status === "VERIFIED" ? "border-emerald-500/40 text-emerald-300" : topic.status === "WEAK" ? "border-rose-500/40 text-rose-300" : ""}>{topic.status === "VERIFIED" ? "已验证" : topic.status === "WEAK" ? "薄弱" : "待验证"}</Badge></div>)}</div>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><div className="flex items-center gap-2"><Lightbulb className="size-4 text-amber-400" /><CardTitle>下一步建议</CardTitle></div></CardHeader>
          <CardContent>{report.recommendations.length === 0 ? <EmptyText text="暂无建议。" /> : <ol className="space-y-3">{report.recommendations.map((recommendation, index) => <li key={recommendation} className="flex gap-3 rounded-lg border border-slate-800 bg-slate-900/35 p-4"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-violet-500/10 text-xs font-bold text-violet-300">{index + 1}</span><p className="text-sm leading-6 text-slate-400">{recommendation}</p></li>)}</ol>}</CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader><div className="flex items-center justify-between"><div className="flex items-center gap-2"><CircleAlert className="size-4 text-rose-400" /><CardTitle>知识漏洞与原始证据</CardTitle></div><Badge>{report.knowledgeGaps.length} 项</Badge></div></CardHeader>
        <CardContent>
          {report.knowledgeGaps.length === 0 ? <div className="grid min-h-28 place-items-center rounded-lg border border-dashed border-slate-800 text-center"><div><CheckCircle2 className="mx-auto size-5 text-emerald-400" /><p className="mt-2 text-sm text-slate-500">本场未记录知识漏洞</p></div></div> : <div className="grid gap-4 lg:grid-cols-2">{report.knowledgeGaps.map((gap) => <article key={gap.id} className="rounded-xl border border-slate-800 bg-slate-900/35 p-5"><div className="flex flex-wrap items-center gap-2"><Badge className={severityClass(gap.severity)}>{severityLabel(gap.severity)}</Badge><Badge>{gapTypeLabel(gap.type)}</Badge>{gap.turnNumber && <span className="ml-auto text-xs text-slate-600">第 {gap.turnNumber} 轮</span>}</div><h3 className="mt-4 text-sm font-semibold text-slate-200">{gap.title}</h3><p className="mt-2 text-sm leading-6 text-slate-500">{gap.summary}</p><blockquote className="mt-4 border-l-2 border-violet-500/50 pl-3 text-xs italic leading-5 text-slate-500">证据：{gap.evidence}</blockquote>{gap.knowledgeNodes.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{gap.knowledgeNodes.map((node) => <Badge key={node.id}>{node.name}</Badge>)}</div>}</article>)}</div>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div className="flex items-center gap-2"><BrainCircuit className="size-4 text-violet-400" /><CardTitle>逐轮表现</CardTitle></div></CardHeader>
        <CardContent className="space-y-3">{report.turns.map((turn) => <details key={turn.turnNumber} className="group rounded-lg border border-slate-800 bg-slate-900/30 open:border-slate-700"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-200">第 {turn.turnNumber} 轮 · {turn.knowledgeArea ?? "综合技术"}</p><p className="mt-1 truncate text-xs text-slate-600">{turn.question}</p></div><span className={cn("text-lg font-bold", scoreColor(turn.score))}>{turn.score}</span></summary><div className="border-t border-slate-800 p-4"><TurnBlock label="问题" text={turn.question} /><TurnBlock label="回答" text={turn.answer} /><div className="mt-4 grid gap-3 sm:grid-cols-4">{Object.entries({ correctness: turn.evaluation.correctness, completeness: turn.evaluation.completeness, depth: turn.evaluation.depth, expression: turn.evaluation.expression }).map(([key, value]) => <div key={key} className="rounded-md bg-slate-950 p-3"><p className="text-[11px] text-slate-600">{dimensionLabels[key as keyof typeof dimensionLabels]}</p><p className="mt-1 font-bold">{value}</p></div>)}</div></div></details>)}</CardContent>
      </Card>
    </div>
  );
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  return <div><div className="mb-2 flex items-center justify-between text-sm"><span className="text-slate-400">{label}</span><span className={cn("font-bold", scoreColor(value))}>{value}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-800"><div className={cn("h-full rounded-full", value >= 75 ? "bg-emerald-400" : value >= 60 ? "bg-amber-400" : "bg-rose-400")} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div></div>;
}

function TurnBlock({ label, text }: { label: string; text: string | null }) {
  return <div className="mt-3 first:mt-0"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-300">{text ?? "—"}</p></div>;
}

function EmptyText({ text }: { text: string }) {
  return <div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed border-slate-800 text-sm text-slate-600"><Target className="mr-2 size-4" />{text}</div>;
}

function scoreColor(score: number): string {
  return score >= 75 ? "text-emerald-300" : score >= 60 ? "text-amber-300" : "text-rose-300";
}

function severityClass(severity: string): string {
  return severity === "HIGH" ? "border-rose-500/40 text-rose-300" : severity === "MEDIUM" ? "border-amber-500/40 text-amber-300" : "border-sky-500/40 text-sky-300";
}

function severityLabel(severity: string): string {
  return { HIGH: "高优先级", MEDIUM: "中优先级", LOW: "低优先级" }[severity] ?? severity;
}

function gapTypeLabel(type: string): string {
  return { MISCONCEPTION: "错误概念", MISSING_KNOWLEDGE: "知识遗漏", INSUFFICIENT_DEPTH: "深度不足", EXPRESSION: "表达问题" }[type] ?? type;
}

function directionLabel(direction: string): string {
  return { FRONTEND_INTERN: "前端开发实习生", BACKEND_INTERN: "后端开发实习生", AI_AGENT_INTERN: "AI Agent 开发实习生" }[direction] ?? direction;
}

function modeLabel(mode: string): string {
  return { COMPREHENSIVE: "综合模拟", FUNDAMENTALS: "基础专项", PROJECT_DEEP_DIVE: "项目深挖" }[mode] ?? mode;
}
