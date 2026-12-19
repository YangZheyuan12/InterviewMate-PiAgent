import { useState, type FormEvent } from "react";
import type {
  CandidateProfileResponse,
  CandidateSkillView,
  JobDirection,
} from "@interview-mate/shared";
import {
  createJob,
  ensureCandidate,
  fetchCandidateProfile,
  reanalyzeCandidateProfile,
  uploadResume,
  type CandidateUser,
} from "../api/profile";

type ActionState =
  | { status: "idle" }
  | { status: "working"; message: string }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

const directionLabels: Record<JobDirection, string> = {
  FRONTEND_INTERN: "前端开发实习生",
  BACKEND_INTERN: "后端开发实习生",
  AI_AGENT_INTERN: "AI Agent 开发实习生",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "发生未知错误";
}

function SkillGroup({
  title,
  description,
  skills,
  tone,
}: {
  title: string;
  description: string;
  skills: CandidateSkillView[];
  tone: string;
}) {
  return (
    <section className={`skill-group skill-group--${tone}`}>
      <header>
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <span className="skill-count">{skills.length}</span>
      </header>
      <div className="skill-list">
        {skills.length === 0 ? (
          <span className="empty-text">暂无数据</span>
        ) : (
          skills.map((skill) => (
            <span className="skill-chip" key={skill.id}>
              {skill.name}
              {skill.category && <small>{skill.category}</small>}
            </span>
          ))
        )}
      </div>
    </section>
  );
}

export function ProfileWorkspace({
  onCandidateReady,
}: {
  onCandidateReady?: (candidate: CandidateUser) => void;
}) {
  const [candidate, setCandidate] = useState<CandidateUser | null>(null);
  const [profile, setProfile] = useState<CandidateProfileResponse | null>(null);
  const [action, setAction] = useState<ActionState>({ status: "idle" });
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [resumeTitle, setResumeTitle] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [jobTitle, setJobTitle] = useState("");
  const [company, setCompany] = useState("");
  const [direction, setDirection] =
    useState<JobDirection>("FRONTEND_INTERN");
  const [jobDescription, setJobDescription] = useState("");

  const refreshProfile = async (userId: string) => {
    const nextProfile = await fetchCandidateProfile(userId);
    setProfile(nextProfile);
  };

  const handleIdentity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAction({ status: "working", message: "正在准备候选人空间…" });
    try {
      const user = await ensureCandidate(email, displayName);
      setCandidate(user);
      onCandidateReady?.(user);
      await refreshProfile(user.id);
      setAction({ status: "success", message: "候选人空间已就绪" });
    } catch (error: unknown) {
      setAction({ status: "error", message: errorMessage(error) });
    }
  };

  const handleResume = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate || !resumeFile) {
      setAction({ status: "error", message: "请先选择候选人并上传 PDF" });
      return;
    }
    setAction({ status: "working", message: "Pi 正在解析简历…" });
    try {
      await uploadResume(candidate.id, resumeFile, resumeTitle);
      await refreshProfile(candidate.id);
      setAction({ status: "success", message: "简历已解析并加入画像" });
    } catch (error: unknown) {
      setAction({ status: "error", message: errorMessage(error) });
    }
  };

  const handleJob = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!candidate) {
      setAction({ status: "error", message: "请先准备候选人空间" });
      return;
    }
    setAction({ status: "working", message: "Pi 正在分析岗位要求…" });
    try {
      await createJob({
        userId: candidate.id,
        title: jobTitle,
        direction,
        description: jobDescription,
        ...(company.trim() ? { company: company.trim() } : {}),
      });
      await refreshProfile(candidate.id);
      setAction({ status: "success", message: "岗位要求已加入画像" });
    } catch (error: unknown) {
      setAction({ status: "error", message: errorMessage(error) });
    }
  };

  const handleReanalyze = async () => {
    if (!profile || (!profile.sources.resume && !profile.sources.job)) {
      setAction({ status: "error", message: "请先添加简历或岗位 JD" });
      return;
    }
    setAction({ status: "working", message: "Pi 正在重新分析画像来源…" });
    try {
      const nextProfile = await reanalyzeCandidateProfile(profile);
      setProfile(nextProfile);
      setAction({ status: "success", message: "画像已重新生成" });
    } catch (error: unknown) {
      setAction({ status: "error", message: errorMessage(error) });
    }
  };

  return (
    <section className="workspace" aria-labelledby="workspace-title">
      <div className="section-heading">
        <div>
          <p className="section-kicker">Day 6 · Candidate Profile</p>
          <h2 id="workspace-title">建立你的求职画像</h2>
          <p>简历中的技能只是声明，只有经过面试后才会变成已验证能力。</p>
        </div>
        {candidate && <span className="candidate-id">ID · {candidate.id}</span>}
      </div>

      <form className="identity-form" onSubmit={handleIdentity}>
        <label>
          邮箱
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="candidate@example.com"
            required
          />
        </label>
        <label>
          称呼
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="可选"
          />
        </label>
        <button type="submit" disabled={action.status === "working"}>
          准备候选人空间
        </button>
      </form>

      {action.status !== "idle" && (
        <div className={`action-message action-message--${action.status}`} aria-live="polite">
          {action.message}
        </div>
      )}

      <div className="input-grid">
        <form className="input-panel" onSubmit={handleResume}>
          <span className="panel-index">01</span>
          <h3>简历证据</h3>
          <p>上传含可选中文本的 PDF，系统会按页提取技术声明和项目深挖点。</p>
          <label>
            简历名称
            <input
              value={resumeTitle}
              onChange={(event) => setResumeTitle(event.target.value)}
              placeholder="例如：后端实习简历"
            />
          </label>
          <label className="file-field">
            PDF 文件
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => setResumeFile(event.target.files?.[0] ?? null)}
              required
            />
          </label>
          <button type="submit" disabled={!candidate || action.status === "working"}>
            上传并解析简历
          </button>
        </form>

        <form className="input-panel" onSubmit={handleJob}>
          <span className="panel-index">02</span>
          <h3>目标岗位</h3>
          <p>录入真实 JD，系统会识别岗位要求并补充尚未验证的技能。</p>
          <div className="field-row">
            <label>
              岗位名称
              <input
                value={jobTitle}
                onChange={(event) => setJobTitle(event.target.value)}
                placeholder="Frontend Intern"
                required
              />
            </label>
            <label>
              公司
              <input
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                placeholder="可选"
              />
            </label>
          </div>
          <label>
            岗位方向
            <select
              value={direction}
              onChange={(event) => setDirection(event.target.value as JobDirection)}
            >
              {Object.entries(directionLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            JD 内容
            <textarea
              value={jobDescription}
              onChange={(event) => setJobDescription(event.target.value)}
              rows={5}
              placeholder="粘贴岗位职责、必备技能和加分项…"
              required
            />
          </label>
          <button type="submit" disabled={!candidate || action.status === "working"}>
            保存并分析 JD
          </button>
        </form>
      </div>

      {profile && (
        <section className="profile-result" aria-labelledby="profile-title">
          <header className="profile-result__header">
            <div>
              <p className="section-kicker">Evidence-backed overview</p>
              <h2 id="profile-title">{profile.user.displayName ?? profile.user.email}</h2>
              <p>
                {profile.targetDirection
                  ? directionLabels[profile.targetDirection]
                  : "尚未设置目标岗位"}
              </p>
            </div>
            <button
              className="secondary-button"
              type="button"
              onClick={() => void handleReanalyze()}
              disabled={action.status === "working"}
            >
              重新分析来源
            </button>
          </header>

          <div className="source-line">
            <span>简历：{profile.sources.resume?.title ?? "未上传"}</span>
            <span>岗位：{profile.sources.job?.title ?? "未录入"}</span>
            <span>项目证据：{profile.projects.length}</span>
            <span>技术声明：{profile.technicalClaims.length}</span>
          </div>

          <div className="skill-grid">
            <SkillGroup
              title="简历声明"
              description="候选人声称掌握，等待面试验证"
              skills={profile.skills.claimedSkills}
              tone="claimed"
            />
            <SkillGroup
              title="已经验证"
              description="经过面试证据确认的能力"
              skills={profile.skills.verifiedSkills}
              tone="verified"
            />
            <SkillGroup
              title="薄弱技能"
              description="面试中已经暴露理解缺口"
              skills={profile.skills.weakSkills}
              tone="weak"
            />
            <SkillGroup
              title="待验证"
              description="岗位需要但尚未获得能力证据"
              skills={profile.skills.unverifiedSkills}
              tone="unverified"
            />
          </div>

          <div className="evidence-grid">
            <section>
              <h3>潜在深挖点</h3>
              {profile.potentialDeepDivePoints.length > 0 ? (
                <ul>
                  {profile.potentialDeepDivePoints.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              ) : (
                <p className="empty-text">上传简历后生成</p>
              )}
            </section>
            <section>
              <h3>岗位考察重点</h3>
              {profile.interviewFocusAreas.length > 0 ? (
                <ul>
                  {profile.interviewFocusAreas.map((area) => (
                    <li key={area}>{area}</li>
                  ))}
                </ul>
              ) : (
                <p className="empty-text">录入 JD 后生成</p>
              )}
            </section>
          </div>
        </section>
      )}
    </section>
  );
}
