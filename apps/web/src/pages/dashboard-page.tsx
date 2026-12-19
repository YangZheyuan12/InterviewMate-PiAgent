import type { CandidateProfileResponse, InterviewStatus } from "@interview-mate/shared";
import {
  ArrowRight,
  BookOpenCheck,
  BrainCircuit,
  CircleAlert,
  CircleCheckBig,
  Clock3,
  Target,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { listInterviews, type InterviewListItem } from "../api/interview";
import { listStudyPlans, type StudyPlanView } from "../api/learning";
import { fetchCandidateProfile } from "../api/profile";
import { ErrorState, LoadingState } from "../components/feedback";
import { PageHeader } from "../components/page-header";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { cn, formatDate } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

interface DashboardData {
  profile: CandidateProfileResponse;
  interviews: InterviewListItem[];
  plans: StudyPlanView[];
}

const statusLabels: Record<InterviewStatus, string> = {
  PENDING: "待开始",
  RUNNING: "生成中",
  WAITING_ANSWER: "待回答",
  EVALUATING: "评价中",
  FOLLOW_UP: "追问中",
  COMPLETED: "已完成",
  CANCELLED: "已取消",
  FAILED: "失败",
};

const statusClasses: Record<InterviewStatus, string> = {
  PENDING: "border-slate-700 text-slate-300",
  RUNNING: "border-violet-500/40 text-violet-300",
  WAITING_ANSWER: "border-sky-500/40 text-sky-300",
  EVALUATING: "border-amber-500/40 text-amber-300",
  FOLLOW_UP: "border-indigo-500/40 text-indigo-300",
  COMPLETED: "border-emerald-500/40 text-emerald-300",
  CANCELLED: "border-slate-700 text-slate-500",
  FAILED: "border-rose-500/40 text-rose-300",
};

export function DashboardPage() {
  const candidate = useCandidateStore((state) => state.candidate);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!candidate) {
      setData(null);
      return;
    }
    let active = true;
    setError(null);
    void Promise.all([
      fetchCandidateProfile(candidate.id),
      listInterviews(candidate.id),
      listStudyPlans(candidate.id),
    ])
      .then(([profile, interviews, plans]) => {
        if (active) setData({ profile, interviews, plans });
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "总览加载失败");
      });
    return () => {
      active = false;
    };
  }, [candidate]);

  const pendingTasks = useMemo(
    () =>
      data?.plans
        .flatMap((plan) => plan.tasks.map((task) => ({ ...task, planTitle: plan.title })))
        .filter((task) => task.status !== "COMPLETED") ?? [],
    [data],
  );

  if (!candidate) return <WelcomeDashboard />;

  return (
    <>
      <PageHeader
        eyebrow="Dashboard"
        title={`你好，${candidate.displayName ?? "候选人"}`}
        description="从真实证据出发追踪面试表现、技能验证进度和接下来的学习任务。"
        actions={
          <Button asChild>
            <Link to="/interviews/new">
              配置新面试 <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      />
      {error && <ErrorState message={error} />}
      {!data && !error ? (
        <LoadingState label="正在汇总候选人数据…" />
      ) : data ? (
        <div className="space-y-7">
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard icon={BrainCircuit} label="面试场次" value={data.interviews.length} note="最近记录" />
            <MetricCard icon={CircleCheckBig} label="已验证技能" value={data.profile.skills.verifiedSkills.length} note="有面试证据" tone="emerald" />
            <MetricCard icon={CircleAlert} label="薄弱技能" value={data.profile.skills.weakSkills.length} note="需要优先复习" tone="rose" />
            <MetricCard icon={BookOpenCheck} label="待学习任务" value={pendingTasks.length} note="来自个性化计划" tone="amber" />
          </section>

          <section className="grid gap-5 xl:grid-cols-[1.5fr_0.8fr]">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>近期面试</CardTitle>
                  <p className="mt-1 text-xs text-slate-500">按创建时间倒序</p>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/interviews/new">新建面试</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.interviews.length === 0 ? (
                  <EmptyRow icon={Target} text="还没有面试记录，先创建第一场模拟面试。" />
                ) : (
                  <div className="divide-y divide-slate-800">
                    {data.interviews.slice(0, 6).map((interview) => (
                      <Link key={interview.id} to={interview.status === "COMPLETED" ? `/interviews/${interview.id}/report` : `/interviews/${interview.id}`} className="grid gap-3 py-4 transition-colors hover:bg-slate-900/40 sm:grid-cols-[1fr_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-200">
                            {interview.title ?? directionLabel(interview.direction)}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {modeLabel(interview.mode)} · {interview._count.turns} 轮 · {formatDate(interview.createdAt)}
                          </p>
                        </div>
                        <Badge className={statusClasses[interview.status]}>{statusLabels[interview.status]}</Badge>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>技能验证进度</CardTitle>
                <Button asChild variant="ghost" size="sm"><Link to="/learning">查看趋势</Link></Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <SkillProgress label="已验证" count={data.profile.skills.verifiedSkills.length} total={skillTotal(data.profile)} color="bg-emerald-400" />
                <SkillProgress label="简历声明" count={data.profile.skills.claimedSkills.length} total={skillTotal(data.profile)} color="bg-violet-400" />
                <SkillProgress label="薄弱技能" count={data.profile.skills.weakSkills.length} total={skillTotal(data.profile)} color="bg-rose-400" />
                <SkillProgress label="待验证" count={data.profile.skills.unverifiedSkills.length} total={skillTotal(data.profile)} color="bg-amber-400" />
                <Button asChild variant="outline" className="mt-2 w-full">
                  <Link to="/profile">查看完整画像</Link>
                </Button>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>接下来的学习任务</CardTitle>
                <p className="mt-1 text-xs text-slate-500">优先处理高优先级知识漏洞</p>
              </div>
              <Clock3 className="size-4 text-slate-600" />
            </CardHeader>
            <CardContent>
              {pendingTasks.length === 0 ? (
                <EmptyRow icon={BookOpenCheck} text="暂无待完成任务。完成面试后可生成个性化学习计划。" />
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {pendingTasks.slice(0, 6).map((task) => (
                    <div key={task.id} className="rounded-lg border border-slate-800 bg-slate-900/40 p-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <Badge className={cn(task.priority === "HIGH" && "border-rose-500/40 text-rose-300")}>Day {task.dayNumber}</Badge>
                        <span className="text-xs text-slate-600">{task.estimatedMinutes} 分钟</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-200">{task.title}</p>
                      <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{task.planTitle}</p>
                    </div>
                  ))}
                </div>
              )}
              <Button asChild variant="outline" className="mt-5"><Link to="/learning">打开学习 Dashboard<ArrowRight className="size-4" /></Link></Button>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </>
  );
}

function WelcomeDashboard() {
  return (
    <div className="grid min-h-[75vh] place-items-center">
      <div className="max-w-2xl text-center">
        <span className="mx-auto mb-6 grid size-14 place-items-center rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
          <BrainCircuit className="size-6" />
        </span>
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-violet-400">AI-powered interview training</p>
        <h1 className="text-4xl font-bold tracking-tight text-white sm:text-6xl">先理解你，再开始面试。</h1>
        <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-slate-400">上传简历、录入目标岗位，让 InterviewMate 用真实项目证据构建可验证的技术能力画像。</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link to="/profile">建立求职画像 <ArrowRight className="size-4" /></Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/interviews/new">查看面试配置</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, note, tone = "violet" }: { icon: typeof BrainCircuit; label: string; value: number; note: string; tone?: "violet" | "emerald" | "rose" | "amber" }) {
  const colors = { violet: "text-violet-300 bg-violet-500/10", emerald: "text-emerald-300 bg-emerald-500/10", rose: "text-rose-300 bg-rose-500/10", amber: "text-amber-300 bg-amber-500/10" };
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold tracking-tight">{value}</p><p className="mt-1 text-xs text-slate-600">{note}</p></div>
        <span className={cn("grid size-9 place-items-center rounded-lg", colors[tone])}><Icon className="size-4" /></span>
      </div>
    </Card>
  );
}

function SkillProgress({ label, count, total, color }: { label: string; count: number; total: number; color: string }) {
  const percentage = total === 0 ? 0 : Math.round((count / total) * 100);
  return <div><div className="mb-2 flex justify-between text-xs"><span className="text-slate-400">{label}</span><span className="text-slate-500">{count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className={cn("h-full rounded-full", color)} style={{ width: `${percentage}%` }} /></div></div>;
}

function EmptyRow({ icon: Icon, text }: { icon: typeof Target; text: string }) {
  return <div className="flex min-h-28 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-slate-800 text-center"><Icon className="size-5 text-slate-700" /><p className="max-w-md text-sm text-slate-500">{text}</p></div>;
}

function skillTotal(profile: CandidateProfileResponse) {
  return Object.values(profile.skills).reduce((total, group) => total + group.length, 0);
}

function directionLabel(direction: string) {
  return { FRONTEND_INTERN: "前端开发实习生", BACKEND_INTERN: "后端开发实习生", AI_AGENT_INTERN: "AI Agent 开发实习生" }[direction] ?? direction;
}

function modeLabel(mode: string) {
  return { COMPREHENSIVE: "综合模拟", FUNDAMENTALS: "基础专项", PROJECT_DEEP_DIVE: "项目深挖" }[mode] ?? mode;
}
