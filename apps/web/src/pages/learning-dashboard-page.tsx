import type { CandidateProfileResponse } from "@interview-mate/shared";
import {
  ArrowRight,
  BookOpenCheck,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  ListChecks,
  Play,
  RefreshCw,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  fetchInterviewReport,
  listInterviews,
  type InterviewListItem,
  type InterviewReport,
} from "../api/interview";
import {
  createStudyPlan,
  listStudyPlans,
  updateStudyTask,
  type StudyPlanView,
  type StudyTaskView,
} from "../api/learning";
import { fetchCandidateProfile } from "../api/profile";
import { ErrorState, LoadingState } from "../components/feedback";
import { PageHeader } from "../components/page-header";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { cn, formatDate } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

interface LearningData {
  plans: StudyPlanView[];
  interviews: InterviewListItem[];
  reports: InterviewReport[];
  profile: CandidateProfileResponse;
}

interface SkillTrend {
  name: string;
  points: Array<{
    interviewId: string;
    score: number;
    status: "WEAK" | "VERIFIED" | "UNVERIFIED";
    completedAt: string | null;
  }>;
}

export function LearningDashboardPage() {
  const candidate = useCandidateStore((state) => state.candidate);
  const [searchParams] = useSearchParams();
  const requestedInterviewId = searchParams.get("interviewId");
  const [data, setData] = useState<LearningData | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(candidate));
  const [creating, setCreating] = useState(false);
  const [durationDays, setDurationDays] = useState(7);
  const [selectedInterviewId, setSelectedInterviewId] = useState(requestedInterviewId ?? "");
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [retestTaskId, setRetestTaskId] = useState<string | null>(null);
  const [retestScores, setRetestScores] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!candidate) return;
    const [plans, interviews, profile] = await Promise.all([
      listStudyPlans(candidate.id),
      listInterviews(candidate.id, 20),
      fetchCandidateProfile(candidate.id),
    ]);
    const completed = interviews.filter((item) => item.status === "COMPLETED").slice(0, 8);
    const reports = (
      await Promise.all(
        completed.map((item) =>
          fetchInterviewReport(item.id, candidate.id).catch(() => null),
        ),
      )
    ).filter((report): report is InterviewReport => report !== null);
    setData({ plans, interviews, reports, profile });
    setSelectedPlanId((current) =>
      plans.some((plan) => plan.id === current)
        ? current
        : (plans.find((plan) => plan.status === "ACTIVE")?.id ?? plans[0]?.id ?? null),
    );
  }, [candidate]);

  useEffect(() => {
    if (!candidate) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void load()
      .catch((reason: unknown) => {
        if (active) setError(message(reason, "学习数据读取失败"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [candidate, load]);

  const eligibleInterviews = useMemo(() => {
    if (!data) return [];
    const planned = new Set(data.plans.map((plan) => plan.sourceInterviewId));
    return data.interviews.filter(
      (interview) =>
        interview.status === "COMPLETED" &&
        interview._count.knowledgeGaps > 0 &&
        !planned.has(interview.id),
    );
  }, [data]);

  useEffect(() => {
    if (eligibleInterviews.length === 0) {
      setSelectedInterviewId("");
      return;
    }
    setSelectedInterviewId((current) =>
      eligibleInterviews.some((item) => item.id === current)
        ? current
        : (eligibleInterviews.find((item) => item.id === requestedInterviewId)?.id ?? eligibleInterviews[0]!.id),
    );
  }, [eligibleInterviews, requestedInterviewId]);

  const selectedPlan = data?.plans.find((plan) => plan.id === selectedPlanId) ?? null;
  const trends = useMemo(() => buildSkillTrends(data?.reports ?? []), [data?.reports]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate || !selectedInterviewId) return;
    setCreating(true);
    setError(null);
    try {
      const plan = await createStudyPlan(candidate.id, selectedInterviewId, durationDays);
      setData((current) => current ? { ...current, plans: [plan, ...current.plans] } : current);
      setSelectedPlanId(plan.id);
    } catch (reason: unknown) {
      setError(message(reason, "学习计划生成失败"));
    } finally {
      setCreating(false);
    }
  };

  const applyTaskUpdate = async (
    plan: StudyPlanView,
    task: StudyTaskView,
    status: StudyTaskView["status"],
    score?: number,
  ) => {
    if (!candidate) return;
    setUpdatingTaskId(task.id);
    setError(null);
    try {
      const updated = await updateStudyTask(
        candidate.id,
        plan.id,
        task.id,
        status,
        score,
      );
      setData((current) => current ? { ...current, plans: current.plans.map((item) => item.id === updated.id ? updated : item) } : current);
      if (score !== undefined) {
        setRetestTaskId(null);
        setData((current) => current ? {
          ...current,
          profile: {
            ...current.profile,
          },
        } : current);
        void load().catch(() => undefined);
      }
    } catch (reason: unknown) {
      setError(message(reason, "任务状态更新失败"));
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleRetest = (event: FormEvent<HTMLFormElement>, plan: StudyPlanView, task: StudyTaskView) => {
    event.preventDefault();
    const score = Number(retestScores[task.id]);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      setError("复测分数必须是 0 到 100 之间的数字。");
      return;
    }
    void applyTaskUpdate(plan, task, "COMPLETED", score);
  };

  if (!candidate) return <CandidateRequired />;
  if (loading) return <LoadingState label="正在汇总学习进度与技能趋势…" />;

  return (
    <>
      <PageHeader
        eyebrow="Learning dashboard"
        title="学习与复测"
        description="把面试中发现的知识漏洞拆成每日任务，通过复测结果更新技能画像并验证学习效果。"
        actions={<Button asChild variant="outline"><Link to="/knowledge">打开知识库<ArrowRight className="size-4" /></Link></Button>}
      />
      {error && <div className="mb-5"><ErrorState message={error} /></div>}

      <section className="mb-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={BookOpenCheck} label="学习计划" value={data?.plans.length ?? 0} />
        <Metric icon={ListChecks} label="待完成任务" value={data?.plans.flatMap((plan) => plan.tasks).filter((task) => task.status !== "COMPLETED").length ?? 0} tone="amber" />
        <Metric icon={Check} label="已完成任务" value={data?.plans.flatMap((plan) => plan.tasks).filter((task) => task.status === "COMPLETED").length ?? 0} tone="emerald" />
        <Metric icon={CircleAlert} label="当前薄弱技能" value={data?.profile.skills.weakSkills.length ?? 0} tone="rose" />
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_360px]">
        <div className="space-y-5">
          <Card>
            <CardHeader><div className="flex items-center justify-between"><div><CardTitle>学习计划</CardTitle><p className="mt-1 text-xs text-slate-500">选择计划查看按天安排的任务</p></div>{selectedPlan && <Badge className={selectedPlan.status === "COMPLETED" ? "border-emerald-500/40 text-emerald-300" : "border-violet-500/40 text-violet-300"}>{selectedPlan.status === "COMPLETED" ? "已完成" : "进行中"}</Badge>}</div></CardHeader>
            <CardContent>
              {!data || data.plans.length === 0 ? <EmptyPlan /> : <div className="flex gap-3 overflow-x-auto pb-2">{data.plans.map((plan) => <button key={plan.id} type="button" onClick={() => setSelectedPlanId(plan.id)} className={cn("min-w-60 rounded-lg border p-4 text-left transition-colors", selectedPlanId === plan.id ? "border-violet-500/50 bg-violet-500/8" : "border-slate-800 bg-slate-900/30 hover:border-slate-700")}><p className="truncate text-sm font-semibold text-slate-200">{plan.title}</p><p className="mt-2 text-xs text-slate-600">{completedCount(plan)} / {plan.tasks.length} 个任务 · {plan.durationDays} 天</p><div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-violet-400" style={{ width: `${planProgress(plan)}%` }} /></div></button>)}</div>}
            </CardContent>
          </Card>

          {selectedPlan ? <PlanTasks plan={selectedPlan} updatingTaskId={updatingTaskId} retestTaskId={retestTaskId} retestScores={retestScores} setRetestTaskId={setRetestTaskId} setRetestScores={setRetestScores} onUpdate={applyTaskUpdate} onRetest={handleRetest} /> : <Card><CardContent className="py-14 text-center"><CalendarDays className="mx-auto size-6 text-slate-700" /><p className="mt-3 text-sm text-slate-500">完成包含知识漏洞的面试后，可以在右侧生成计划。</p></CardContent></Card>}
        </div>

        <aside className="space-y-5">
          <CreatePlanCard interviews={eligibleInterviews} selectedInterviewId={selectedInterviewId} durationDays={durationDays} creating={creating} setSelectedInterviewId={setSelectedInterviewId} setDurationDays={setDurationDays} onSubmit={handleCreate} />
          <WeakSkillsCard skills={data?.profile.skills.weakSkills ?? []} />
        </aside>
      </section>

      <section className="mt-7">
        <SkillTrendPanel trends={trends} />
      </section>
    </>
  );
}

function PlanTasks({ plan, updatingTaskId, retestTaskId, retestScores, setRetestTaskId, setRetestScores, onUpdate, onRetest }: { plan: StudyPlanView; updatingTaskId: string | null; retestTaskId: string | null; retestScores: Record<string, string>; setRetestTaskId(value: string | null): void; setRetestScores(value: Record<string, string>): void; onUpdate(plan: StudyPlanView, task: StudyTaskView, status: StudyTaskView["status"], score?: number): Promise<void>; onRetest(event: FormEvent<HTMLFormElement>, plan: StudyPlanView, task: StudyTaskView): void }) {
  const days = [...new Set(plan.tasks.map((task) => task.dayNumber))];
  return <div className="space-y-5">{days.map((day) => <Card key={day}><CardHeader className="flex-row items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-400">Day {day}</p><CardTitle className="mt-1">当日学习任务</CardTitle></div><Badge>{plan.tasks.filter((task) => task.dayNumber === day && task.status === "COMPLETED").length} / {plan.tasks.filter((task) => task.dayNumber === day).length}</Badge></CardHeader><CardContent className="space-y-4">{plan.tasks.filter((task) => task.dayNumber === day).map((task) => <TaskCard key={task.id} plan={plan} task={task} busy={updatingTaskId === task.id} retestOpen={retestTaskId === task.id} retestScore={retestScores[task.id] ?? ""} onScoreChange={(value) => setRetestScores({ ...retestScores, [task.id]: value })} onOpenRetest={() => setRetestTaskId(retestTaskId === task.id ? null : task.id)} onUpdate={onUpdate} onRetest={onRetest} />)}</CardContent></Card>)}</div>;
}

function TaskCard({ plan, task, busy, retestOpen, retestScore, onScoreChange, onOpenRetest, onUpdate, onRetest }: { plan: StudyPlanView; task: StudyTaskView; busy: boolean; retestOpen: boolean; retestScore: string; onScoreChange(value: string): void; onOpenRetest(): void; onUpdate(plan: StudyPlanView, task: StudyTaskView, status: StudyTaskView["status"], score?: number): Promise<void>; onRetest(event: FormEvent<HTMLFormElement>, plan: StudyPlanView, task: StudyTaskView): void }) {
  return <article className={cn("rounded-xl border border-slate-800 bg-slate-900/30 p-5", task.status === "COMPLETED" && "border-emerald-500/20 bg-emerald-500/[0.025]")}><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge className={priorityClass(task.priority)}>{priorityLabel(task.priority)}</Badge><Badge>{task.knowledgeNode.name}</Badge><span className="inline-flex items-center gap-1 text-xs text-slate-600"><Clock3 className="size-3" />{task.estimatedMinutes} 分钟</span></div><h3 className="mt-3 text-base font-semibold text-slate-200">{task.title}</h3><p className="mt-2 text-sm leading-6 text-slate-500">{task.description}</p>{task.resources.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{task.resources.map((resource) => resource.url ? <a key={resource.title} href={resource.url} target="_blank" rel="noreferrer" className="text-xs font-medium text-violet-300 hover:text-violet-200">{resource.title} ↗</a> : <span key={resource.title} className="text-xs text-slate-600">{resource.title}</span>)}</div>}</div><div className="shrink-0">{task.status === "TODO" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void onUpdate(plan, task, "IN_PROGRESS")}><Play className="size-3.5" />开始任务</Button>}{task.status === "IN_PROGRESS" && <Button size="sm" onClick={onOpenRetest}><Target className="size-3.5" />进入复测</Button>}{task.status === "COMPLETED" && <div className="text-right"><Badge className="border-emerald-500/40 text-emerald-300"><Check className="size-3" />已完成</Badge>{task.retestScore !== null && <p className="mt-2 text-xs text-slate-500">复测 {task.retestScore} 分</p>}</div>}</div></div>{retestOpen && task.status === "IN_PROGRESS" && <form className="mt-5 rounded-lg border border-violet-500/20 bg-violet-500/5 p-4" onSubmit={(event) => onRetest(event, plan, task)}><p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-300">复测问题</p><p className="mt-2 text-sm leading-6 text-slate-300">{task.retestQuestion}</p><p className="mt-3 text-xs leading-5 text-slate-500">完成回答后对照学习资料自评。80 分及以上会验证技能并在相关任务全部通过后关闭知识漏洞。</p><div className="mt-4 flex flex-col gap-3 sm:flex-row"><Input type="number" min={0} max={100} step={1} required value={retestScore} onChange={(event) => onScoreChange(event.target.value)} placeholder="输入复测分数 0–100" /><Button disabled={busy}>{busy ? "正在提交…" : "完成任务并记录复测"}</Button></div></form>}</article>;
}

function CreatePlanCard({ interviews, selectedInterviewId, durationDays, creating, setSelectedInterviewId, setDurationDays, onSubmit }: { interviews: InterviewListItem[]; selectedInterviewId: string; durationDays: number; creating: boolean; setSelectedInterviewId(value: string): void; setDurationDays(value: number): void; onSubmit(event: FormEvent<HTMLFormElement>): void }) {
  return <Card><CardHeader><div className="flex items-center gap-2"><Sparkles className="size-4 text-violet-400" /><CardTitle>生成新计划</CardTitle></div><p className="text-xs leading-5 text-slate-500">Agent 会按知识漏洞严重度安排每日任务和复测问题。</p></CardHeader><CardContent>{interviews.length === 0 ? <div className="rounded-lg border border-dashed border-slate-800 p-5 text-center"><p className="text-sm text-slate-500">暂无可生成计划的面试</p><Button asChild variant="ghost" size="sm" className="mt-3"><Link to="/interviews/new">开始新面试</Link></Button></div> : <form className="space-y-4" onSubmit={onSubmit}><label className="block"><span className="mb-2 block text-xs font-semibold text-slate-400">来源面试</span><select className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-200 outline-none focus:border-violet-400" value={selectedInterviewId} onChange={(event) => setSelectedInterviewId(event.target.value)}>{interviews.map((interview) => <option key={interview.id} value={interview.id}>{interview.title ?? directionLabel(interview.direction)} · {interview._count.knowledgeGaps} 个漏洞</option>)}</select></label><label className="block"><span className="mb-2 block text-xs font-semibold text-slate-400">计划天数</span><Input type="number" min={1} max={30} required value={durationDays} onChange={(event) => setDurationDays(Number(event.target.value))} /></label><Button className="w-full" disabled={creating}>{creating ? <RefreshCw className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{creating ? "Agent 正在生成…" : "生成学习计划"}</Button></form>}</CardContent></Card>;
}

function WeakSkillsCard({ skills }: { skills: CandidateProfileResponse["skills"]["weakSkills"] }) {
  return <Card><CardHeader><div className="flex items-center gap-2"><TrendingDown className="size-4 text-rose-400" /><CardTitle>当前薄弱知识</CardTitle></div></CardHeader><CardContent>{skills.length === 0 ? <p className="text-sm leading-6 text-slate-500">当前画像中没有标记为薄弱的技能。</p> : <div className="space-y-3">{skills.slice(0, 8).map((skill) => <div key={skill.id} className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm text-slate-300">{skill.name}</p><p className="mt-1 text-[11px] text-slate-600">证据来源：{skill.source ?? "未记录"}</p></div><span className="text-xs font-semibold text-rose-300">{skill.confidence === null ? "—" : `${Math.round(skill.confidence * 100)}%`}</span></div>)}</div>}</CardContent></Card>;
}

function SkillTrendPanel({ trends }: { trends: SkillTrend[] }) {
  return <Card><CardHeader><div className="flex items-center gap-2"><TrendingUp className="size-4 text-emerald-400" /><CardTitle>跨场次技能变化</CardTitle></div><p className="text-xs text-slate-500">按最近完成的面试报告聚合知识领域评分</p></CardHeader><CardContent>{trends.length === 0 ? <div className="grid min-h-28 place-items-center rounded-lg border border-dashed border-slate-800 text-center"><p className="text-sm text-slate-500">至少完成一场有评价结果的面试后显示趋势。</p></div> : <div className="grid gap-4 lg:grid-cols-2">{trends.slice(0, 8).map((trend) => { const first = trend.points[0]!; const latest = trend.points.at(-1)!; const delta = Math.round((latest.score - first.score) * 10) / 10; return <div key={trend.name} className="rounded-xl border border-slate-800 bg-slate-900/30 p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-slate-200">{trend.name}</p><p className="mt-1 text-xs text-slate-600">{trend.points.length} 场记录 · 最近 {latest.score} 分</p></div><Badge className={latest.status === "VERIFIED" ? "border-emerald-500/40 text-emerald-300" : latest.status === "WEAK" ? "border-rose-500/40 text-rose-300" : ""}>{delta > 0 ? `↑ ${delta}` : delta < 0 ? `↓ ${Math.abs(delta)}` : "持平"}</Badge></div><div className="mt-4 flex h-12 items-end gap-1.5">{trend.points.map((point) => <div key={point.interviewId} title={`${point.score} 分 · ${formatDate(point.completedAt)}`} className={cn("min-w-3 flex-1 rounded-sm bg-violet-500/55", point.status === "VERIFIED" && "bg-emerald-400/70", point.status === "WEAK" && "bg-rose-400/65")} style={{ height: `${Math.max(8, point.score)}%` }} />)}</div></div>; })}</div>}</CardContent></Card>;
}

function Metric({ icon: Icon, label, value, tone = "violet" }: { icon: typeof BookOpenCheck; label: string; value: number; tone?: "violet" | "amber" | "emerald" | "rose" }) {
  const color = { violet: "bg-violet-500/10 text-violet-300", amber: "bg-amber-500/10 text-amber-300", emerald: "bg-emerald-500/10 text-emerald-300", rose: "bg-rose-500/10 text-rose-300" }[tone];
  return <Card className="p-5"><div className="flex items-start justify-between"><div><p className="text-xs text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold">{value}</p></div><span className={cn("grid size-9 place-items-center rounded-lg", color)}><Icon className="size-4" /></span></div></Card>;
}

function EmptyPlan() {
  return <div className="grid min-h-32 place-items-center rounded-lg border border-dashed border-slate-800 text-center"><div><CalendarDays className="mx-auto size-5 text-slate-700" /><p className="mt-3 text-sm text-slate-500">尚未生成学习计划</p></div></div>;
}

function CandidateRequired() {
  return <Card className="mx-auto max-w-xl"><CardContent className="py-12 text-center"><BookOpenCheck className="mx-auto size-6 text-violet-400" /><h1 className="mt-4 text-xl font-bold">请先建立候选人画像</h1><p className="mt-2 text-sm text-slate-500">学习计划和技能趋势按候选人隔离。</p><Button asChild className="mt-6"><Link to="/profile">前往求职画像</Link></Button></CardContent></Card>;
}

function buildSkillTrends(reports: InterviewReport[]): SkillTrend[] {
  const byName = new Map<string, SkillTrend>();
  for (const report of [...reports].sort((left, right) => (left.interview.completedAt ?? "").localeCompare(right.interview.completedAt ?? ""))) {
    for (const outcome of report.topicOutcomes) {
      const trend = byName.get(outcome.knowledgeArea) ?? { name: outcome.knowledgeArea, points: [] };
      trend.points.push({ interviewId: report.interview.id, score: outcome.averageScore, status: outcome.status, completedAt: report.interview.completedAt });
      byName.set(outcome.knowledgeArea, trend);
    }
  }
  return [...byName.values()].sort((left, right) => right.points.length - left.points.length || (right.points.at(-1)?.score ?? 0) - (left.points.at(-1)?.score ?? 0));
}

function completedCount(plan: StudyPlanView): number {
  return plan.tasks.filter((task) => task.status === "COMPLETED").length;
}

function planProgress(plan: StudyPlanView): number {
  return plan.tasks.length === 0 ? 0 : Math.round((completedCount(plan) / plan.tasks.length) * 100);
}

function priorityClass(priority: string): string {
  return priority === "HIGH" ? "border-rose-500/40 text-rose-300" : priority === "MEDIUM" ? "border-amber-500/40 text-amber-300" : "border-sky-500/40 text-sky-300";
}

function priorityLabel(priority: string): string {
  return { HIGH: "高优先级", MEDIUM: "中优先级", LOW: "低优先级" }[priority] ?? priority;
}

function directionLabel(direction: string): string {
  return { FRONTEND_INTERN: "前端开发", BACKEND_INTERN: "后端开发", AI_AGENT_INTERN: "AI Agent" }[direction] ?? direction;
}

function message(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
