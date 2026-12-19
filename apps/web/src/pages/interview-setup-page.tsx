import type {
  CandidateProfileResponse,
  InterviewMode,
  JobDirection,
} from "@interview-mate/shared";
import {
  ArrowLeft,
  Check,
  Code2,
  Layers3,
  ListChecks,
  MessageSquareMore,
  SearchCode,
  Sparkles,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  createInterview,
  type InterviewView,
} from "../api/interview";
import { fetchCandidateProfile } from "../api/profile";
import { ErrorState, LoadingState } from "../components/feedback";
import { PageHeader } from "../components/page-header";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Field, FieldHint, FieldLabel } from "../components/ui/field";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { cn } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

const directions: Array<{
  value: JobDirection;
  title: string;
  description: string;
  icon: typeof Code2;
}> = [
  { value: "FRONTEND_INTERN", title: "前端开发", description: "浏览器、框架、工程化与性能", icon: Code2 },
  { value: "BACKEND_INTERN", title: "后端开发", description: "语言基础、数据库、网络与系统设计", icon: Layers3 },
  { value: "AI_AGENT_INTERN", title: "AI Agent", description: "Agent Loop、工具、上下文与评估", icon: Sparkles },
];

const modes: Array<{
  value: InterviewMode;
  title: string;
  description: string;
  icon: typeof ListChecks;
}> = [
  { value: "COMPREHENSIVE", title: "综合模拟", description: "结合岗位要求、项目经历与基础知识", icon: ListChecks },
  { value: "FUNDAMENTALS", title: "基础专项", description: "集中验证核心概念和原理理解", icon: MessageSquareMore },
  { value: "PROJECT_DEEP_DIVE", title: "项目深挖", description: "从简历声明出发连续追问设计取舍", icon: SearchCode },
];

export function InterviewSetupPage() {
  const candidate = useCandidateStore((state) => state.candidate);
  const [profile, setProfile] = useState<CandidateProfileResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(candidate));
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<InterviewView | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [direction, setDirection] = useState<JobDirection>("BACKEND_INTERN");
  const [mode, setMode] = useState<InterviewMode>("COMPREHENSIVE");
  const [title, setTitle] = useState("");
  const [maxQuestions, setMaxQuestions] = useState(8);
  const [maxFollowUps, setMaxFollowUps] = useState(2);
  const [duration, setDuration] = useState(45);
  const [knowledgeAreas, setKnowledgeAreas] = useState("");

  useEffect(() => {
    if (!candidate) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchCandidateProfile(candidate.id)
      .then((next) => {
        if (!active) return;
        setProfile(next);
        if (next.targetDirection) setDirection(next.targetDirection);
        setKnowledgeAreas(next.interviewFocusAreas.slice(0, 5).join("，"));
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "画像读取失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [candidate]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate) return;
    setSubmitting(true);
    setError(null);
    try {
      const areas = knowledgeAreas
        .split(/[，,\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 20);
      const interview = await createInterview({
        userId: candidate.id,
        direction,
        mode,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(profile?.sources.resume ? { resumeId: profile.sources.resume.id } : {}),
        ...(profile?.sources.job?.direction === direction
          ? { jobId: profile.sources.job.id }
          : {}),
        config: {
          maxQuestions,
          maxFollowUpsPerQuestion: maxFollowUps,
          durationMinutes: duration,
          knowledgeAreas: areas,
        },
      });
      setCreated(interview);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "面试创建失败");
    } finally {
      setSubmitting(false);
    }
  };

  if (!candidate) {
    return (
      <>
        <PageHeader eyebrow="Interview setup" title="面试配置" description="选择岗位方向、面试模式和考察边界。" />
        <Card className="mx-auto max-w-xl text-center"><CardContent className="py-12"><p className="text-base font-semibold">请先建立候选人画像</p><p className="mt-2 text-sm text-slate-500">面试问题需要候选人身份作为数据归属边界。</p><Button asChild className="mt-6"><Link to="/profile">前往求职画像</Link></Button></CardContent></Card>
      </>
    );
  }

  if (loading) return <LoadingState label="正在准备面试上下文…" />;

  if (created) return <CreatedInterview interview={created} onReset={() => setCreated(null)} />;

  return (
    <>
      <PageHeader eyebrow="Interview setup" title="配置一场针对性面试" description="后端控制面试状态和边界，Agent 根据画像证据生成问题并决定追问建议。" />
      {error && <div className="mb-5"><ErrorState message={error} /></div>}
      <form className="grid gap-6" onSubmit={handleSubmit}>
        <Card>
          <CardHeader><div className="flex items-center justify-between"><CardTitle>01 · 岗位方向</CardTitle><Badge>{profile?.sources.job ? `JD：${profile.sources.job.title}` : "未关联 JD"}</Badge></div></CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            {directions.map((item) => <ChoiceCard key={item.value} selected={direction === item.value} title={item.title} description={item.description} icon={item.icon} onClick={() => setDirection(item.value)} />)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>02 · 面试模式</CardTitle></CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            {modes.map((item) => <ChoiceCard key={item.value} selected={mode === item.value} title={item.title} description={item.description} icon={item.icon} onClick={() => setMode(item.value)} />)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>03 · 执行边界</CardTitle></CardHeader>
          <CardContent className="grid gap-5">
            <Field><FieldLabel htmlFor="interview-title">面试名称</FieldLabel><Input id="interview-title" placeholder={`${directions.find((item) => item.value === direction)?.title ?? "技术"}模拟面试`} value={title} onChange={(event) => setTitle(event.target.value)} /><FieldHint>可选，用于在 Dashboard 中快速识别本场面试。</FieldHint></Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField id="max-questions" label="最多题目" value={maxQuestions} min={1} max={50} onChange={setMaxQuestions} />
              <NumberField id="max-follow-ups" label="单题最多追问" value={maxFollowUps} min={0} max={5} onChange={setMaxFollowUps} />
              <NumberField id="duration" label="面试时长（分钟）" value={duration} min={5} max={180} onChange={setDuration} />
            </div>
            <Field><FieldLabel htmlFor="knowledge-areas">重点知识范围</FieldLabel><Textarea id="knowledge-areas" rows={3} placeholder="例如：事件循环，数据库索引，缓存一致性" value={knowledgeAreas} onChange={(event) => setKnowledgeAreas(event.target.value)} /><FieldHint>使用逗号或换行分隔，最多 20 项。Agent 会优先覆盖这些范围但仍受画像证据约束。</FieldHint></Field>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-3 border-t border-slate-800 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2 text-xs text-slate-500"><Badge>{profile?.sources.resume ? `简历：${profile.sources.resume.title}` : "无简历"}</Badge><Badge>{profile?.sources.job?.direction === direction ? `岗位：${profile.sources.job.title}` : "当前方向未匹配岗位 JD"}</Badge></div>
          <Button size="lg" disabled={submitting}>{submitting ? "正在创建…" : "创建面试"}<Check className="size-4" /></Button>
        </div>
      </form>
    </>
  );
}

function ChoiceCard({ selected, title, description, icon: Icon, onClick }: { selected: boolean; title: string; description: string; icon: typeof Code2; onClick(): void }) {
  return <button type="button" aria-pressed={selected} onClick={onClick} className={cn("relative rounded-xl border p-4 text-left transition-colors", selected ? "border-violet-400 bg-violet-500/8" : "border-slate-800 bg-slate-900/30 hover:border-slate-700")}><span className={cn("mb-4 grid size-9 place-items-center rounded-lg bg-slate-800 text-slate-400", selected && "bg-violet-500/15 text-violet-300")}><Icon className="size-4" /></span><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>{selected && <Check className="absolute right-4 top-4 size-4 text-violet-300" />}</button>;
}

function NumberField({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange(value: number): void }) {
  return <Field><FieldLabel htmlFor={id}>{label}</FieldLabel><Input id={id} type="number" value={value} min={min} max={max} required onChange={(event) => onChange(Number(event.target.value))} /></Field>;
}

function CreatedInterview({ interview, onReset }: { interview: InterviewView; onReset(): void }) {
  return <div className="grid min-h-[70vh] place-items-center"><Card className="w-full max-w-2xl"><CardContent className="py-10 text-center"><span className="mx-auto grid size-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-300"><Check className="size-5" /></span><p className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-emerald-400">Interview ready</p><h1 className="mt-2 text-2xl font-bold">面试配置已保存</h1><p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-400">面试仍处于 PENDING 状态，进入面试房间后再开始调用 Agent 生成第一题。</p><div className="mx-auto mt-6 grid max-w-md grid-cols-2 gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4 text-left text-xs"><span className="text-slate-500">面试 ID</span><span className="truncate text-right font-mono text-slate-300">{interview.id}</span><span className="text-slate-500">当前状态</span><span className="text-right text-slate-300">{interview.status}</span><span className="text-slate-500">目标方向</span><span className="text-right text-slate-300">{interview.direction}</span></div><div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row"><Button asChild><Link to={`/interviews/${interview.id}`}>进入面试房间<ArrowLeft className="size-4 rotate-180" /></Link></Button><Button variant="outline" onClick={onReset}>再创建一场</Button></div></CardContent></Card></div>;
}
