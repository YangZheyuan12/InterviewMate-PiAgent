# InterviewMate 20 日开发计划

> 开发周期：20 个学习日，每日约 5 小时。
> 开发原则：按阶段推进，每天完成一个边界清晰、可以独立验证的开发主题。

## 第一阶段：工程基础与 Pi Runtime（Day 1–3）

### Day 1：Monorepo 与前后端工程初始化

当天内容：建立 InterviewMate 的基础工程和前后端通信链路。

具体步骤：

1. 初始化 pnpm workspace，划分 `apps/web`、`apps/server` 和 `packages/shared`。
2. 创建 React + Vite + TypeScript 前端工程。
3. 创建 Fastify + TypeScript 后端工程，实现 `/api/health`。
4. 配置 Vite Proxy，让前端通过 `/api` 请求后端。
5. 配置开发、构建、类型检查和测试脚本。
6. 启动前后端，验证健康检查和生产构建。

### Day 2：Pi SDK 核验与最小 AgentSession

当天内容：把现有 Pi Agent `1.5.0` 接入 InterviewMate 后端，跑通最小 AgentSession。

具体步骤：

1. 将 `@earendil-works/pi-coding-agent@1.5.0` 声明为后端项目依赖，不修改全局安装。
2. 阅读该版本安装包中的 SDK 文档、示例、CHANGELOG 和 TypeScript 类型定义。
3. 核对 `createAgentSession()`、模型配置、事件订阅和资源释放的实际 API。
4. 创建最小 AgentSession Demo，完成一次 prompt 调用。
5. 使用测试 Provider 验证基本流程；如需真实模型，再配置后端 API Key。
6. 确认 AgentSession 能正常创建、运行、中止和释放。

### Day 3：InterviewMate Agent Runtime 封装

当天内容：建立 Pi Runtime 与业务代码之间的稳定边界。

具体步骤：

1. 创建 `agent/runtime`、`agent/prompts`、`agent/extensions` 和 `agent/tools` 目录。
2. 封装 AgentSession 的创建、prompt、abort、dispose 和错误处理。
3. 覆盖 Pi 默认系统提示词，建立 InterviewMate 面试官基础提示词。
4. 禁用不需要的默认编码工具，为后续领域工具预留注册入口。
5. 使用适合 Web 服务的会话策略，避免直接依赖 CLI 默认会话目录。
6. 将 Pi 原始生命周期事件转换为内部 Agent 事件类型。

## 第二阶段：候选人画像（Day 4–6）

### Day 4：数据库与核心数据模型

当天内容：建立业务数据持久化基础。

具体步骤：

1. 安装 Prisma 和 SQLite，创建数据库配置。
2. 建立 User、Resume、Job、CandidateSkill 和 AgentSession 数据模型。
3. 设计主键、外键、唯一约束和常用查询索引。
4. 明确业务 AgentSession 与 Pi Session 标识之间的映射关系。
5. 创建首个数据库迁移和基础数据访问层。
6. 编写数据库连接与基础 CRUD 测试。

### Day 5：简历与岗位 JD 解析

当天内容：把用户提交的简历和岗位描述转成结构化信息。

具体步骤：

1. 实现简历 PDF 上传、文件类型校验和大小限制。
2. 使用 PDF.js 提取简历文本，并保留基础页码信息。
3. 实现岗位 JD 的文本录入和保存接口。
4. 定义简历与 JD 的结构化 Zod Schema。
5. 提取技术栈、项目经历、技术声明、岗位要求和潜在深挖点。
6. 对模型返回结果进行 Schema 校验后再写入数据库。

### Day 6：Candidate Profile 生成

当天内容：形成面试可使用的候选人求职画像。

具体步骤：

1. 聚合简历结构、岗位要求和用户目标方向。
2. 建立 `claimedSkills`、`verifiedSkills`、`weakSkills` 和 `unverifiedSkills` 分类。
3. 把简历中的项目描述转换为可追问的技术声明和证据点。
4. 生成与目标岗位相关的待验证技能清单。
5. 实现求职画像查询和重新分析接口。
6. 在前端提供简历上传、JD 录入和画像结果的基础展示。

## 第三阶段：动态面试核心闭环（Day 7–11）

### Day 7：面试数据模型与状态机

当天内容：建立由后端控制的面试流程。

具体步骤：

1. 建立 Interview、InterviewTurn 和 Evaluation 数据模型。
2. 实现 PENDING、RUNNING、WAITING_ANSWER、EVALUATING、FOLLOW_UP、COMPLETED、CANCELLED、FAILED 状态。
3. 定义每个状态允许执行的操作和合法转移方向。
4. 实现创建、开始、取消和查询面试的 REST API。
5. 加入同一场面试的并发请求保护。
6. 为状态转移编写单元测试。

### Day 8：面试上下文与问题生成工具

当天内容：让 Agent 能基于候选人证据生成针对性问题。

具体步骤：

1. 构建 Interview Context，包含画像、简历声明、岗位要求和面试模式。
2. 实现 `get_candidate_profile` 和 `get_job_requirements` 工具。
3. 实现 `get_question_history`，避免重复提问。
4. 实现 `generate_question`，支持前端、后端和 AI Agent 三个岗位方向。
5. 为工具定义明确参数 Schema、返回结构和异常结果。
6. 完成首道面试问题的生成与保存流程。

### Day 9：回答评价

当天内容：对用户回答进行结构化分析和评分。

具体步骤：

1. 定义 AnswerAnalysis Zod Schema。
2. 实现 `evaluate_answer` 工具。
3. 生成 Correctness、Completeness、Depth 和 Expression 四维评分。
4. 提取遗漏点、错误概念和表达问题。
5. 校验 `deepen`、`clarify`、`advance`、`finish` 等下一步动作。
6. 将通过校验的评价与对应 InterviewTurn 关联保存。

### Day 10：动态追问与面试编排

当天内容：根据回答质量决定追问、换题或结束面试。

具体步骤：

1. 创建 Interview Orchestrator，协调状态机、AgentSession 和业务工具。
2. 根据评价结果执行深入追问、澄清追问或进入下一知识点。
3. 设置单题追问次数、总题数和面试时长限制。
4. 维护已考察知识点和当前知识范围，减少重复问题。
5. 实现回答提交、追问生成和下一题生成接口。
6. 实现面试中止、Agent abort 和失败恢复逻辑。

### Day 11：SSE 与 Interview Room

当天内容：把面试过程实时推送到前端。

具体步骤：

1. 定义 InterviewMate 业务事件格式，不直接暴露 Pi 内部事件。
2. 实现 `interview.started`、`question.generated`、`answer.received` 和 `evaluation.completed`。
3. 实现 `followup.generated`、`interview.completed` 和 `interview.failed`。
4. 为事件生成递增 ID，并保存可补拉的事件历史。
5. 实现 SSE 断线重连、`Last-Event-ID` 和重复事件处理。
6. 创建最小 Interview Room，完成提问、回答、评价和追问联调。

## 第四阶段：知识库、知识漏洞与学习计划（Day 12–14）

### Day 12：知识库与检索

当天内容：建立可被 Agent 查询的技术知识库。

具体步骤：

1. 建立 Document、DocumentChunk、KnowledgeNode 和 KnowledgeRelation 数据模型。
2. 支持 PDF 和 Markdown 文档导入。
3. 按标题和段落切分文本，保存来源、章节和位置。
4. 创建 SQLite FTS5 索引和关键词检索接口。
5. 实现 `search_knowledge` 工具。
6. 返回带文档名称、章节位置和原文片段的检索结果。

### Day 13：知识漏洞与面试报告

当天内容：把回答中的问题转化为可追踪的能力数据。

具体步骤：

1. 建立 KnowledgeGap 及其与知识节点的关联关系。
2. 实现 `record_knowledge_gap` 工具。
3. 记录错误概念、遗漏知识点、理解深度不足和表达问题。
4. 根据多轮 Evaluation 汇总面试表现。
5. 生成包含评分、证据、薄弱点和改进建议的面试报告。
6. 根据本次结果更新 verifiedSkills、weakSkills 和 unverifiedSkills。

### Day 14：个性化学习计划

当天内容：根据知识漏洞生成学习与复测任务。

具体步骤：

1. 建立 StudyPlan 和 StudyTask 数据模型。
2. 实现 `generate_learning_plan` 工具。
3. 按优先级安排每日学习任务和推荐知识点。
4. 为每个薄弱知识点生成复测问题。
5. 提供学习任务状态更新和计划查询接口。
6. 将任务完成和复测结果反馈到个人技能画像。

## 第五阶段：前端核心体验与完整联调（Day 15–17）

### Day 15：Dashboard、求职画像与面试配置

当天内容：完成面试前的主要用户流程。

具体步骤：

1. 引入 Tailwind CSS、shadcn/ui、Zustand 和 React Router。
2. 建立统一布局、导航、颜色和基础组件规范。
3. 开发 Dashboard，展示近期面试、技能概况和学习任务。
4. 开发 Candidate Profile，展示简历、岗位和技能分类。
5. 开发 Interview Setup，选择岗位方向、面试模式和题目范围。
6. 联调画像读取和面试创建接口。

### Day 16：面试房间与面试报告

当天内容：完善面试过程和面试结束后的核心页面。

具体步骤：

1. 完善 Interview Room 的问题区、回答区和面试进度。
2. 接入 SSE，展示生成中、评价中、追问和完成状态。
3. 支持回答提交、请求中止和异常重试。
4. 开发 Interview Report，展示四维评分和各轮表现。
5. 展示知识漏洞、错误证据和技能变化。
6. 完成一次完整文本面试的端到端联调。

### Day 17：知识库与学习页面

当天内容：完成面试后的学习闭环。

具体步骤：

1. 开发 Knowledge Base 文档列表、上传和检索界面。
2. 开发 Learning Dashboard，展示学习计划和每日任务。
3. 支持任务完成状态更新和复测入口。
4. 展示跨场次技能变化和薄弱知识趋势。
5. 统一加载、空状态、错误提示和响应式布局。
6. 联调画像、面试、报告、知识库和学习计划的完整流程。

## 第六阶段：测试、安全与项目交付（Day 18–20）

### Day 18：自动化测试

当天内容：为核心业务建立可靠的回归测试。

具体步骤：

1. 补充状态机、Schema、业务服务和工具单元测试。
2. 为简历、画像、面试、评价和学习计划编写 API 集成测试。
3. 使用测试 Provider 验证 Agent Tool Calling 和事件转换。
4. 测试 SSE 事件顺序、断线重连和历史补拉。
5. 覆盖超时、无效模型输出、重复提交和中止流程。
6. 运行完整 typecheck、build 和 test。

### Day 19：安全与异常处理

当天内容：处理模型、文档和并发场景中的安全风险。

具体步骤：

1. 检查所有 API 的 Zod 校验、文件限制和权限边界。
2. 隔离简历、JD 和知识文档内容，防止 Prompt Injection 覆盖系统指令。
3. 检查模型输出写库前的 Schema 与业务规则校验。
4. 完善 Agent 超时、中止、重试和资源释放。
5. 检查同一 Interview 的并发访问和重复请求处理。
6. 清理敏感日志，确保 API Key 和用户隐私数据不被记录。

### Day 20：文档、演示与最终验收

当天内容：整理第一版交付物并完成项目演示。

具体步骤：

1. 完善 README、安装步骤、环境变量和启动命令。
2. 编写架构、数据库、API、Pi Runtime 和 SSE 文档。
3. 准备演示账号、示例简历、岗位 JD 和知识文档。
4. 演示从求职画像到面试、报告和学习计划的完整流程。
5. 在全新环境验证依赖安装、数据库迁移、构建和启动。
6. 运行最终类型检查、测试、安全检查和生产构建。
