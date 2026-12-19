import type {
  CandidateProfileResponse,
  CandidateSkillView,
  JobDirection,
} from "@interview-mate/shared";
import {
  BriefcaseBusiness,
  FileText,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserRoundPlus,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  createJob,
  ensureCandidate,
  fetchCandidateProfile,
  reanalyzeCandidateProfile,
  uploadResume,
} from "../api/profile";
import { ErrorState, LoadingState } from "../components/feedback";
import { PageHeader } from "../components/page-header";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Field, FieldHint, FieldLabel } from "../components/ui/field";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { cn } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";

const directionLabels: Record<JobDirection, string> = {
  FRONTEND_INTERN: "前端开发实习生",
  BACKEND_INTERN: "后端开发实习生",
  AI_AGENT_INTERN: "AI Agent 开发实习生",
};

type Notice = { type: "success" | "error"; message: string } | null;

export function CandidateProfilePage() {
  const candidate = useCandidateStore((state) => state.candidate);
  const setCandidate = useCandidateStore((state) => state.setCandidate);
  const [profile, setProfile] = useState<CandidateProfileResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(candidate));
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const refresh = async (userId: string) => {
    const next = await fetchCandidateProfile(userId);
    setProfile(next);
    return next;
  };

  useEffect(() => {
    if (!candidate) {
      setProfile(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchCandidateProfile(candidate.id)
      .then((next) => {
        if (active) setProfile(next);
      })
      .catch((error: unknown) => {
        if (active) setNotice({ type: "error", message: messageOf(error) });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [candidate]);

  const handleIdentity = async (email: string, displayName: string) => {
    setWorking(true);
    setNotice(null);
    try {
      const user = await ensureCandidate(email, displayName);
      setCandidate(user);
      await refresh(user.id);
      setNotice({ type: "success", message: "候选人空间已准备完成。" });
    } catch (error: unknown) {
      setNotice({ type: "error", message: messageOf(error) });
    } finally {
      setWorking(false);
    }
  };

  const run = async (operation: () => Promise<void>, success: string) => {
    if (!candidate) return;
    setWorking(true);
    setNotice(null);
    try {
      await operation();
      await refresh(candidate.id);
      setNotice({ type: "success", message: success });
    } catch (error: unknown) {
      setNotice({ type: "error", message: messageOf(error) });
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Candidate profile"
        title="求职画像"
        description="把简历声明和岗位要求整理成可验证的能力清单。简历中出现过，不代表已经掌握。"
        actions={
          profile ? (
            <Button
              variant="outline"
              disabled={working || (!profile.sources.resume && !profile.sources.job)}
              onClick={() =>
                void run(async () => {
                  setProfile(await reanalyzeCandidateProfile(profile));
                }, "画像来源已重新分析。")
              }
            >
              <RefreshCw className={cn("size-4", working && "animate-spin")} />
              重新分析
            </Button>
          ) : undefined
        }
      />

      {notice?.type === "error" && <div className="mb-5"><ErrorState message={notice.message} /></div>}
      {notice?.type === "success" && (
        <div className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-emerald-200">{notice.message}</div>
      )}

      {!candidate ? (
        <IdentityCard working={working} onSubmit={handleIdentity} />
      ) : loading ? (
        <LoadingState label="正在读取求职画像…" />
      ) : (
        <div className="space-y-7">
          <section className="grid gap-5 xl:grid-cols-2">
            <ResumeCard
              disabled={working}
              source={profile?.sources.resume ?? null}
              onSubmit={(file, title) =>
                run(
                  () => uploadResume(candidate.id, file, title),
                  "简历已解析并加入画像。",
                )
              }
            />
            <JobCard
              disabled={working}
              source={profile?.sources.job ?? null}
              onSubmit={(input) =>
                run(
                  () => createJob({ userId: candidate.id, ...input }),
                  "岗位要求已分析并加入画像。",
                )
              }
            />
          </section>

          {profile && <ProfileEvidence profile={profile} />}
        </div>
      )}
    </>
  );
}

function IdentityCard({ working, onSubmit }: { working: boolean; onSubmit(email: string, name: string): Promise<void> }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <span className="mb-3 grid size-10 place-items-center rounded-lg bg-violet-500/10 text-violet-300"><UserRoundPlus className="size-5" /></span>
        <CardTitle>准备候选人空间</CardTitle>
        <CardDescription>邮箱用于找到或创建你的本地候选人记录。</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void onSubmit(email, name); }}>
          <Field><FieldLabel htmlFor="candidate-email">邮箱</FieldLabel><Input id="candidate-email" type="email" required placeholder="candidate@example.com" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
          <Field><FieldLabel htmlFor="candidate-name">称呼</FieldLabel><Input id="candidate-name" placeholder="可选" value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Button className="sm:col-span-2 sm:justify-self-start" disabled={working}>进入候选人空间</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ResumeCard({ disabled, source, onSubmit }: { disabled: boolean; source: CandidateProfileResponse["sources"]["resume"]; onSubmit(file: File, title: string): Promise<void> }) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  return (
    <Card>
      <CardHeader><div className="flex items-start justify-between gap-4"><span className="grid size-10 place-items-center rounded-lg bg-sky-500/10 text-sky-300"><FileText className="size-5" /></span>{source && <Badge>已解析</Badge>}</div><CardTitle className="mt-3">简历证据</CardTitle><CardDescription>{source ? `当前：${source.title}` : "上传 PDF，提取技术栈、项目经历和待深挖声明。"}</CardDescription></CardHeader>
      <CardContent><form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (file) void onSubmit(file, title); }}><Field><FieldLabel htmlFor="resume-title">简历名称</FieldLabel><Input id="resume-title" placeholder="例如：后端实习简历" value={title} onChange={(event) => setTitle(event.target.value)} /></Field><Field><FieldLabel htmlFor="resume-file">PDF 文件</FieldLabel><Input id="resume-file" type="file" accept="application/pdf,.pdf" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} /><FieldHint>仅支持可读取文本的 PDF，文件内容会被视为不可信资料。</FieldHint></Field><Button className="justify-self-start" disabled={disabled || !file}><Upload className="size-4" />上传并解析</Button></form></CardContent>
    </Card>
  );
}

interface JobFormInput { title: string; company?: string; direction: JobDirection; description: string }

function JobCard({ disabled, source, onSubmit }: { disabled: boolean; source: CandidateProfileResponse["sources"]["job"]; onSubmit(input: JobFormInput): Promise<void> }) {
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [direction, setDirection] = useState<JobDirection>(source?.direction ?? "BACKEND_INTERN");
  const [description, setDescription] = useState("");
  return (
    <Card>
      <CardHeader><div className="flex items-start justify-between gap-4"><span className="grid size-10 place-items-center rounded-lg bg-amber-500/10 text-amber-300"><BriefcaseBusiness className="size-5" /></span>{source && <Badge>已分析</Badge>}</div><CardTitle className="mt-3">目标岗位</CardTitle><CardDescription>{source ? `当前：${source.title}` : "录入真实 JD，识别岗位技能要求和考察重点。"}</CardDescription></CardHeader>
      <CardContent><form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void onSubmit({ title, direction, description, ...(company.trim() ? { company: company.trim() } : {}) }); }}><div className="grid gap-4 sm:grid-cols-2"><Field><FieldLabel htmlFor="job-title">岗位名称</FieldLabel><Input id="job-title" required placeholder="Backend Intern" value={title} onChange={(event) => setTitle(event.target.value)} /></Field><Field><FieldLabel htmlFor="job-company">公司</FieldLabel><Input id="job-company" placeholder="可选" value={company} onChange={(event) => setCompany(event.target.value)} /></Field></div><Field><FieldLabel htmlFor="job-direction">岗位方向</FieldLabel><select id="job-direction" className="form-control" value={direction} onChange={(event) => setDirection(event.target.value as JobDirection)}>{Object.entries(directionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><Field><FieldLabel htmlFor="job-description">JD 内容</FieldLabel><Textarea id="job-description" required rows={5} placeholder="粘贴岗位职责、必备技能和加分项…" value={description} onChange={(event) => setDescription(event.target.value)} /></Field><Button className="justify-self-start" disabled={disabled}><ShieldCheck className="size-4" />保存并分析</Button></form></CardContent>
    </Card>
  );
}

function ProfileEvidence({ profile }: { profile: CandidateProfileResponse }) {
  return (
    <>
      <section>
        <div className="mb-4 flex items-end justify-between gap-4"><div><h2 className="text-xl font-bold">技能状态</h2><p className="mt-1 text-sm text-slate-500">四种状态不会互相混淆</p></div><Badge>{directionLabels[profile.targetDirection ?? "BACKEND_INTERN"]}</Badge></div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <SkillCard title="简历声明" note="等待面试验证" skills={profile.skills.claimedSkills} tone="violet" />
          <SkillCard title="已经验证" note="已有回答证据" skills={profile.skills.verifiedSkills} tone="emerald" />
          <SkillCard title="薄弱技能" note="优先复习与复测" skills={profile.skills.weakSkills} tone="rose" />
          <SkillCard title="待验证" note="岗位需要但未考察" skills={profile.skills.unverifiedSkills} tone="amber" />
        </div>
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
        <EvidenceList title="项目深挖点" items={profile.potentialDeepDivePoints} empty="上传简历后生成深挖点" />
        <EvidenceList title="岗位考察重点" items={profile.interviewFocusAreas} empty="录入岗位 JD 后生成重点" />
      </section>
      {profile.projects.length > 0 && <Card><CardHeader><CardTitle>项目证据</CardTitle><CardDescription>面试问题会从这些实际经历中选取追问依据。</CardDescription></CardHeader><CardContent className="grid gap-3 md:grid-cols-2">{profile.projects.map((project) => <div key={project.name} className="rounded-lg border border-slate-800 bg-slate-900/40 p-4"><p className="font-semibold">{project.name}</p><p className="mt-2 text-sm leading-6 text-slate-400">{project.summary}</p><div className="mt-3 flex flex-wrap gap-2">{project.technologies.map((technology) => <Badge key={technology}>{technology}</Badge>)}</div></div>)}</CardContent></Card>}
    </>
  );
}

function SkillCard({ title, note, skills, tone }: { title: string; note: string; skills: CandidateSkillView[]; tone: "violet" | "emerald" | "rose" | "amber" }) {
  const bar = { violet: "border-t-violet-400", emerald: "border-t-emerald-400", rose: "border-t-rose-400", amber: "border-t-amber-400" }[tone];
  return <Card className={cn("border-t-2 p-5", bar)}><div className="flex items-start justify-between"><div><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs text-slate-500">{note}</p></div><span className="text-2xl font-bold text-slate-500">{skills.length}</span></div><div className="mt-5 flex flex-wrap gap-2">{skills.length ? skills.map((skill) => <Badge key={skill.id}>{skill.name}</Badge>) : <p className="text-xs text-slate-600">暂无数据</p>}</div></Card>;
}

function EvidenceList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent>{items.length ? <ul className="space-y-3">{items.slice(0, 8).map((item) => <li className="flex gap-3 text-sm leading-6 text-slate-400" key={item}><span className="mt-2 size-1.5 shrink-0 rounded-full bg-violet-400" />{item}</li>)}</ul> : <p className="text-sm text-slate-600">{empty}</p>}</CardContent></Card>;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "发生未知错误";
}
