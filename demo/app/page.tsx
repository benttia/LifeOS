"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { ScenarioProjectWorkspace } from "./scenario-workspaces";

type Capability = "actions" | "budget" | "notes";
type Goal = {
  id: string;
  title: string;
  current: number;
  target: number;
  unit: string;
};
type Action = {
  id: string;
  title: string;
  statusId: string;
  date: string;
};
type Note = {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
  kind: "folder" | "document";
  parentId: string | null;
};
type BudgetLine = {
  id: string;
  name: string;
  amount: number;
};
type Project = {
  id: string;
  name: string;
  description: string;
  icon: string;
  accent: string;
  workflowId: string;
  statusId: string;
  capabilities: Capability[];
  goals: Goal[];
  actions: Action[];
  budget: BudgetLine[];
  notes: Note[];
};
type Transaction = {
  id: string;
  projectId: string | null;
  budgetLineId: string | null;
  title: string;
  amount: number;
  account: string;
  date: string;
};
type TimeEntry = {
  id: string;
  projectId: string;
  title: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart?: string;
  actualEnd?: string;
};
type WorkflowStage = { id: string; name: string; tone: "neutral" | "sage" | "peach" | "blue" | "rose" };
type Workflow = { id: string; name: string; stages: WorkflowStage[] };
type AppState = { projects: Project[]; transactions: Transaction[]; timeEntries: TimeEntry[]; workflows: Workflow[] };
type Screen = "overview" | "goals" | "time" | "habits" | "project" | "finance" | "documents" | "workflow";

const today = new Date().toISOString().slice(0, 10);

const initialState: AppState = {
  projects: [
    {
      id: "content-growth",
      name: "个人创作室",
      description: "建立稳定表达，完成百日内容计划并提升抖音影响力",
      icon: "✦",
      accent: "sage",
      workflowId: "project-standard",
      statusId: "active",
      capabilities: ["actions", "budget", "notes"],
      goals: [
        { id: "g-content", title: "认知重建百日计划", current: 44, target: 100, unit: "期" },
        { id: "g-followers", title: "年底粉丝目标", current: 887, target: 10000, unit: "人" },
      ],
      actions: [
        { id: "a-1", title: "完成第 45 期口播稿", statusId: "doing", date: today },
        { id: "a-2", title: "整理本周 3 个选题", statusId: "done", date: today },
        { id: "a-3", title: "复盘上周内容数据", statusId: "ready", date: today },
      ],
      budget: [
        { id: "b-tools", name: "创作工具", amount: 500 },
        { id: "b-learning", name: "学习资料", amount: 300 },
      ],
      notes: [
        { id: "folder-creator-manage", title: "创作管理", body: "", updatedAt: "今天 14:26", kind: "folder", parentId: null },
        { id: "n-creator-overview", title: "创作总览", body: "目标\n认知重建百日计划：44 / 100期\n年底粉丝目标：887 / 10,000\n\n内容库存\n待写12条 · 写作中3条 · 已完稿3条 · 待补发5条\n\n最近14天创作节奏\n本周已发布3条，完成稿件4篇，新增选题6个。个人经历类内容的收藏表现高于方法类内容，下周继续验证2条。\n\n需要关注\n5条内容只发布了一个平台；1篇稿件连续7天未更新；小红书有2条数据尚未匹配。", updatedAt: "今天 14:26", kind: "document", parentId: "folder-creator-manage" },
        { id: "folder-creator-production", title: "内容生产", body: "", updatedAt: "今天 14:26", kind: "folder", parentId: null },
        { id: "n-topic-library", title: "选题与素材库", body: "选题状态\n全部24 · 待整理8 · 可写6 · 已进入创作3 · 已使用7\n\n当前选题\n为什么“想太多”常常不是真正的思考？\n真正的思考会缩小问题、形成判断并导向下一步；反复想同一件事但没有新信息，更多是一种情绪反刍。\n\n可采用结构\n生活场景 → 区分思考与反刍 → 一个判断标准 → 一个可执行动作\n\n关联素材\n7月27日日记 · 反刍思维 · 把问题写具体", updatedAt: "今天 13:50", kind: "document", parentId: "folder-creator-production" },
        { id: "n-viral-research", title: "爆款研究室", body: "样本库\n全部样本128 · 抖音76 · 小红书52 · 有逐字稿96 · 已拆解74\n\n当前样本\n《越努力越迷茫的人，往往忽略了这一步》\n播放186万 · 点赞12.8万 · 时长92秒\n\n结构指纹\n反常识矛盾 → 熟悉生活场景 → 解释错误归因 → 给出判断动作\n\n创作建议\n保留“努力却更迷茫”的矛盾，用个人日程越排越满的经历形成差异化，不复用原句。", updatedAt: "昨天 22:10", kind: "document", parentId: "folder-creator-production" },
        { id: "n-writing-room", title: "写作室 · 第45期", body: "越努力，为什么反而越容易失去方向？\n\n开头钩子\n你有没有发现，有时候你越努力，反而越容易觉得自己走错了方向？不是因为你不够自律，而是因为你可能把“努力”放在了“确认问题”之前。\n\n具体场景\n迷茫时给自己安排更多事情：看更多书、学更多课程、列更长的计划。每天都很忙，一停下来却不知道这些事情要把自己带到哪里。\n\n核心观点\n方向没有被确认时，增加努力只会放大消耗。真正有效的行动，是先问“我现在真正想解决的是什么问题”。\n\n结构完成度：4 / 6 · 字数386 · 预计时长1分32秒 · 版本V3", updatedAt: "今天 14:26", kind: "document", parentId: "folder-creator-production" },
        { id: "n-content-library", title: "内容库", body: "全部内容67 · 等待写作12 · 写作中3 · 已完稿44\n\n最近内容\nSM-044 提高执行力的邪修方式：忘掉结果｜已完稿｜双平台已发布\nSM-045 AI给了我越来越多选题，我反而拍不出来｜写作中｜确认最终稿\nSM-043 既要又要，太贪心是不会有好结果的｜已完稿｜补发小红书\nSM-046 想得越多越做不好：过度分析是行动陷阱｜待写｜开始写作\nSM-042 长期坚持的真相，是允许自己中断｜已完稿｜已进入周报", updatedAt: "今天 12:00", kind: "document", parentId: "folder-creator-production" },
        { id: "folder-creator-review", title: "发布与复盘", body: "", updatedAt: "今天 21:10", kind: "folder", parentId: null },
        { id: "n-publish-calendar", title: "发布记录", body: "2026年7月\n抖音发布6条 · 小红书发布5篇 · 发布天数9天 · 明确计划待发布3条\n\n最近发布\n7月24日 抖音 #45 AI给的选题越多，为什么越写不出来\n7月26日 小红书 为什么选题越多，反而越写不出来？\n\n记录原则\n每个平台版本独立记录；同源内容只建立关联，不要求同步发布。", updatedAt: "7月28日", kind: "document", parentId: "folder-creator-review" },
        { id: "n-data-center", title: "数据中心", body: "本周数据｜7月20日—7月26日\n抖音发布2条，播放12.8k，互动686，净增粉丝52\n小红书发布2篇，阅读6.4k，互动423，净增粉丝24\n\n本周亮点\n抖音 #45 播放8,620、涨粉31，为播放最高内容。\n小红书同源版本阅读4,180、收藏156，为收藏最高内容。\n\n数据完整度\n最近导入：7月28日21:10，已写入项目数据快照。", updatedAt: "7月28日 21:10", kind: "document", parentId: "folder-creator-review" },
        { id: "n-weekly-review", title: "第31周内容复盘", body: "核心结论\n本周最值得继续投入的是“执行力障碍”主题。抖音更容易带来关注，小红书更容易产生收藏。下一周不增加选题数量，而围绕同一问题做平台差异化表达。\n\n下周决策\n1. 围绕执行力障碍继续做2个角度：结果焦虑、启动困难。\n2. 抖音前2秒直接抛冲突，再补充原因。\n3. 小红书增加一篇“3个练习”清单型内容。\n\n限制条件\n本周样本只有4条，结论适合继续验证，不固化为长期策略。", updatedAt: "7月28日", kind: "document", parentId: "folder-creator-review" },
      ],
    },
    {
      id: "exam-2027",
      name: "上岸作战室",
      description: "按阶段和模块记录真实训练，不使用没有依据的整体百分比",
      icon: "◎",
      accent: "blue",
      workflowId: "exam-roadmap",
      statusId: "phase0",
      capabilities: ["actions", "budget", "notes"],
      goals: [{ id: "g-exam", title: "完成 Phase 0 恢复启动", current: 0, target: 4, unit: "项门槛" }],
      actions: [
        { id: "a-4", title: "图形推理训练 90 分钟", statusId: "doing", date: today },
        { id: "a-5", title: "整理 5 道错题", statusId: "ready", date: today },
      ],
      budget: [
        { id: "b-course", name: "课程", amount: 1200 },
        { id: "b-books", name: "资料", amount: 400 },
      ],
      notes: [
        { id: "folder-exam-command", title: "备考指挥", body: "", updatedAt: "今天 09:00", kind: "folder", parentId: null },
        { id: "n-exam-overview", title: "战况总览", body: "目标考试\n2027广东省考，考试日期等待官方公布。\n\n当前阶段\nPhase 0 恢复启动 · 当前主攻资料分析 · 真实基线待建立。\n恢复周基本没有执行，因此暂不进入六周基础重建。下一步只完成一次真实学习记录，让系统获得第一个可用基线。\n\n进入 Phase 1 门槛\n学习至少5天 · 累计至少12小时 · 资料分析至少60题 · 完成2次20题诊断。\n\n模块状态\n资料分析：课程1/36，当前主攻\n判断推理：课程1/46，高优先级\n数量关系：课程0/25，待启动\n申论：并行轻量训练，尚未形成记录", updatedAt: "今天 09:00", kind: "document", parentId: "folder-exam-command" },
        { id: "folder-exam-plan", title: "计划与训练", body: "", updatedAt: "今天 09:00", kind: "folder", parentId: null },
        { id: "n-exam-stage", title: "阶段计划", body: "当前计划状态\n启动日尚未确定，等待第一条真实训练记录。第一次完成训练后自动记为D1，并生成7天恢复周期。\n\n完整路线\nPhase 0 恢复启动：D1—D7，连续5天、12小时、资料60题、诊断2次\nPhase 1 基础重建：6周滚动，资料 → 判断 → 数量\nPhase 2 专项训练：各模块稳定刷题，不计时正确率80%\nPhase 3 限时模考：行测90分钟，形成稳定做题手感\nFinal 冲刺调整：错题、热点、政治、作息与心态\n\n六周基础重建\nW1—W2 资料分析；W3—W4 判断推理；W5 数量关系；W6 数量与数字推理。申论全程轻量并行。", updatedAt: "昨天 21:15", kind: "document", parentId: "folder-exam-plan" },
        { id: "n-exam-today", title: "今日训练", body: "2026年7月29日 · 第一次恢复训练\n\n今天的唯一结果\n留下第一条真实备考记录。不补旧任务，不追赶课程；完成资料分析5题并复盘1道，就算今天成功。\n\n保底版30分钟\n1. 5分钟准备：打开资料分析题目\n2. 15分钟做题：独立完成5道，不会的先标记\n3. 10分钟复盘：选择1道深度复盘并保存训练记录\n\n需要记录\n实际时长、学习内容、完成题量、正确数量、最大卡点。填写后自动计算正确率。\n\n完成后写回\n新增备考日志、更新恢复阶段进度、保存典型错题，并将今天记为D1。", updatedAt: "今天 09:00", kind: "document", parentId: "folder-exam-plan" },
        { id: "folder-exam-material", title: "模块资料", body: "", updatedAt: "昨天 21:15", kind: "folder", parentId: null },
        { id: "folder-exam-logic", title: "判断推理", body: "", updatedAt: "昨天 21:15", kind: "folder", parentId: "folder-exam-material" },
        { id: "n-exam-logic", title: "图形推理记录", body: "位置规律已完成基础学习。后续按题型记录课程进度、诊断题量、正确率、用时与主要错因，不将图形推理单列为一级模块。", updatedAt: "昨天 21:15", kind: "document", parentId: "folder-exam-logic" },
      ],
    },
    {
      id: "health-growth",
      name: "变美训练营",
      description: "从 38.5 kg 稳定提升至 45 kg，持续记录训练与身体反馈",
      icon: "◇",
      accent: "rose",
      workflowId: "project-growth",
      statusId: "maintaining",
      capabilities: ["actions", "budget", "notes"],
      goals: [{ id: "g-weight", title: "体重", current: 38.5, target: 45, unit: "kg" }],
      actions: [
        { id: "a-6", title: "完成 20 分钟体态训练", statusId: "ready", date: today },
        { id: "a-7", title: "记录今日饮食与体重", statusId: "backlog", date: today },
      ],
      budget: [
        { id: "b-food", name: "营养饮食", amount: 800 },
        { id: "b-sport", name: "运动", amount: 300 },
      ],
      notes: [
        { id: "folder-health", title: "健康日志", body: "", updatedAt: "7 月 31 日", kind: "folder", parentId: null },
        {
          id: "n-health-log",
          title: "身体状态记录",
          body: "本周先保持规律饮食和低强度力量训练，观察睡眠与胃口变化。",
          updatedAt: "7 月 31 日",
          kind: "document",
          parentId: "folder-health",
        },
      ],
    },
    {
      id: "growth-archive",
      name: "成长档案馆",
      description: "保存晚间记录、阶段复盘与值得长期留下的人生资料",
      icon: "▱",
      accent: "peach",
      workflowId: "project-growth",
      statusId: "maintaining",
      capabilities: ["actions", "budget", "notes"],
      goals: [],
      actions: [{ id: "a-8", title: "完成晚间记录", statusId: "ready", date: today }],
      budget: [],
      notes: [
        { id: "folder-growth", title: "晚间记录", body: "", updatedAt: "今天 21:30", kind: "folder", parentId: null },
        { id: "n-growth-today", title: "今天值得留下的事", body: "记录今天真正推进的事情，以及需要带到明天的提醒。", updatedAt: "今天 21:30", kind: "document", parentId: "folder-growth" },
      ],
    },
  ],
  transactions: [
    {
      id: "t-1",
      projectId: "content-growth",
      budgetLineId: "b-tools",
      title: "剪辑工具会员",
      amount: 128,
      account: "信用卡",
      date: "2026-07-27",
    },
    {
      id: "t-2",
      projectId: "exam-2027",
      budgetLineId: "b-books",
      title: "判断推理资料",
      amount: 86.5,
      account: "银行卡",
      date: "2026-07-28",
    },
    {
      id: "t-3",
      projectId: "health-growth",
      budgetLineId: "b-sport",
      title: "羽毛球场地",
      amount: 60,
      account: "信用卡",
      date: "2026-07-30",
    },
  ],
  timeEntries: [
    { id: "time-1", projectId: "exam-2027", title: "图形推理训练", plannedStart: "09:00", plannedEnd: "11:15", actualStart: "09:00", actualEnd: "11:05" },
    { id: "time-2", projectId: "content-growth", title: "口播稿创作", plannedStart: "11:50", plannedEnd: "13:50", actualStart: "12:10", actualEnd: "14:05" },
    { id: "time-3", projectId: "health-growth", title: "体态训练", plannedStart: "16:15", plannedEnd: "17:00", actualStart: "16:25", actualEnd: "17:00" },
    { id: "time-4", projectId: "growth-archive", title: "晚间记录", plannedStart: "20:45", plannedEnd: "21:30" },
  ],
  workflows: [
    {
      id: "project-standard",
      name: "通用项目流程",
      stages: [
        { id: "idea", name: "想法", tone: "neutral" },
        { id: "active", name: "推进中", tone: "blue" },
        { id: "waiting", name: "等待中", tone: "peach" },
        { id: "completed", name: "已完成", tone: "sage" },
      ],
    },
    {
      id: "project-growth",
      name: "长期成长流程",
      stages: [
        { id: "planning", name: "规划中", tone: "neutral" },
        { id: "maintaining", name: "持续推进", tone: "sage" },
        { id: "reviewing", name: "阶段复盘", tone: "peach" },
      ],
    },
    {
      id: "exam-roadmap",
      name: "备考阶段路线",
      stages: [
        { id: "phase0", name: "恢复启动", tone: "peach" },
        { id: "phase1", name: "基础重建", tone: "blue" },
        { id: "phase2", name: "专项训练", tone: "sage" },
        { id: "phase3", name: "限时模考", tone: "rose" },
        { id: "final", name: "冲刺调整", tone: "neutral" },
      ],
    },
  ],
};

const capabilityLabel: Record<Capability, string> = {
  actions: "目标与行动",
  budget: "预算",
  notes: "笔记规划",
};

const money = (value: number) =>
  new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(value);

const percent = (current: number, target: number) =>
  target <= 0 ? 0 : Math.min(100, Math.round((current / target) * 100));

const minutesBetween = (start?: string, end?: string) => {
  if (!start || !end) return 0;
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  return Math.max(0, endHour * 60 + endMinute - startHour * 60 - startMinute);
};

const durationLabel = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours} 小时${rest ? ` ${rest} 分钟` : ""}` : `${rest} 分钟`;
};

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function Home() {
  const [state, setState] = useState<AppState>(initialState);
  const [hydrated, setHydrated] = useState(false);
  const [screen, setScreen] = useState<Screen>("overview");
  const [activeProjectId, setActiveProjectId] = useState(initialState.projects[0].id);
  const [dialog, setDialog] = useState<"project" | "expense" | "note" | null>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem("lifeos-design-v3");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Partial<AppState>;
        const savedWorkflows = (parsed.workflows ?? []) as Array<Workflow & { target?: string }>;
        const workflows = savedWorkflows.length && savedWorkflows.every((workflow) => !workflow.target)
          ? savedWorkflows
          : initialState.workflows;
        // Restoring a browser-only snapshot necessarily updates client state after mount.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setState({
          projects: (parsed.projects ?? initialState.projects).map((project) => ({
            ...project,
            workflowId: project.workflowId && workflows.some((workflow) => workflow.id === project.workflowId) ? project.workflowId : workflows[0].id,
            statusId: project.statusId && workflows.flatMap((workflow) => workflow.stages).some((stage) => stage.id === project.statusId) ? project.statusId : workflows[0].stages[1]?.id ?? workflows[0].stages[0].id,
            actions: project.actions.map((action) => ({
              ...action,
              statusId: action.statusId ?? ((action as Action & { done?: boolean }).done ? "done" : "ready"),
            })),
            notes: project.notes.map((note) => ({
              ...note,
              kind: note.kind ?? "document",
              parentId: note.parentId ?? null,
            })),
          })),
          transactions: parsed.transactions ?? initialState.transactions,
          timeEntries: parsed.timeEntries ?? initialState.timeEntries,
          workflows,
        });
      } catch {
        window.localStorage.removeItem("lifeos-design-v3");
      }
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) window.localStorage.setItem("lifeos-design-v3", JSON.stringify(state));
  }, [hydrated, state]);

  const activeProject =
    state.projects.find((project) => project.id === activeProjectId) ?? state.projects[0];

  const projectSpent = (projectId: string, lineId?: string) =>
    state.transactions
      .filter(
        (transaction) =>
          transaction.projectId === projectId && (!lineId || transaction.budgetLineId === lineId),
      )
      .reduce((sum, transaction) => sum + transaction.amount, 0);

  const totalBudget = (project: Project) =>
    project.budget.reduce((sum, line) => sum + line.amount, 0);

  const summary = useMemo(() => {
    const actions = state.projects.flatMap((project) => project.actions);
    return {
      activeProjects: state.projects.length,
      pendingActions: actions.filter((action) => action.statusId !== "done").length,
      completedActions: actions.filter((action) => action.statusId === "done").length,
      totalSpent: state.transactions.reduce((sum, item) => sum + item.amount, 0),
      notes: state.projects.reduce((sum, project) => sum + project.notes.filter((note) => note.kind === "document").length, 0),
    };
  }, [state]);

  const selectProject = (id: string) => {
    setActiveProjectId(id);
    setScreen("project");
  };

  const toggleAction = (projectId: string, actionId: string) => {
    const stages = ["backlog", "ready", "doing", "done"];
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              actions: project.actions.map((action) =>
                action.id === actionId
                  ? { ...action, statusId: stages[Math.min(Math.max(0, stages.findIndex((stage) => stage === action.statusId) + 1), stages.length - 1)] }
                  : action,
              ),
            }
          : project,
      ),
    }));
  };

  const addAction = (title: string) => {
    if (!title.trim()) return;
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === activeProject.id
          ? {
              ...project,
              actions: [...project.actions, { id: uid("action"), title: title.trim(), statusId: "ready", date: today }],
            }
          : project,
      ),
    }));
  };

  const updateProject = (projectId: string, patch: Partial<Project>) => {
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) => project.id === projectId ? { ...project, ...patch } : project),
    }));
  };

  const resetDemo = () => {
    setState(initialState);
    setScreen("overview");
    setActiveProjectId(initialState.projects[0].id);
    window.localStorage.removeItem("lifeos-design-v3");
  };

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">◒</span>
          <div><strong>LifeOS</strong><small>个人生活工作台</small></div>
        </div>

        <span className="nav-label">日常管理</span>
        <nav className="main-nav" aria-label="日常管理">
          <button className={screen === "overview" ? "active" : ""} onClick={() => setScreen("overview")}>
            <span>⌘</span>今日工作台
          </button>
          <button className={screen === "goals" ? "active" : ""} onClick={() => setScreen("goals")}>
            <span>◎</span>目标管理
          </button>
          <button className={screen === "time" ? "active" : ""} onClick={() => setScreen("time")}>
            <span>◷</span>时间管理
          </button>
          <button className={screen === "finance" ? "active" : ""} onClick={() => setScreen("finance")}>
            <span>▤</span>金钱管理
          </button>
          <button className={screen === "habits" ? "active" : ""} onClick={() => setScreen("habits")}>
            <span>⌁</span>习惯追踪
          </button>
        </nav>

        <div className="sidebar-section">
          <div className="section-heading"><span>我的工作区</span><button aria-label="新建项目" onClick={() => setDialog("project")}>＋</button></div>
          <div className="project-list">
            {state.projects.map((project) => (
              <button
                key={project.id}
                className={screen === "project" && activeProject.id === project.id ? "active" : ""}
                onClick={() => selectProject(project.id)}
              >
                <span className={`project-icon ${project.accent}`}>{project.icon}</span>
                <span>{project.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="sidebar-section system-section">
          <div className="section-heading"><span>系统</span></div>
          <nav className="main-nav" aria-label="系统">
            <button className={screen === "documents" ? "active" : ""} onClick={() => setScreen("documents")}><span>□</span>文档索引</button>
            <button className={screen === "workflow" ? "active" : ""} onClick={() => setScreen("workflow")}><span>⌁</span>工作流设置</button>
          </nav>
        </div>

        <div className="sidebar-footer">
          <button onClick={resetDemo}>↺ 恢复初始数据</button>
          <p>数据保存在当前浏览器</p>
        </div>
      </aside>

      <section className="workspace">
        {screen === "overview" && (
          <Overview
            state={state}
            summary={summary}
            projectSpent={projectSpent}
            totalBudget={totalBudget}
            onSelectProject={selectProject}
            onNewProject={() => setDialog("project")}
          />
        )}
        {screen === "project" && activeProject && (
          <ProjectWorkspace
            project={activeProject}
            transactions={state.transactions}
            timeEntries={state.timeEntries.filter((entry) => entry.projectId === activeProject.id)}
            workflows={state.workflows}
            spent={projectSpent(activeProject.id)}
            totalBudget={totalBudget(activeProject)}
            onToggleAction={(id) => toggleAction(activeProject.id, id)}
            onAddAction={addAction}
            onAddExpense={() => setDialog("expense")}
            onAddNote={() => setDialog("note")}
            onUpdateProject={(patch) => updateProject(activeProject.id, patch)}
          />
        )}
        {screen === "goals" && <GoalsView state={state} onSelectProject={selectProject} />}
        {screen === "time" && <TimeView state={state} onChange={(timeEntries) => setState((current) => ({ ...current, timeEntries }))} />}
        {screen === "finance" && (
          <FinanceView state={state} onAddExpense={() => setDialog("expense")} />
        )}
        {screen === "habits" && <HabitsView />}
        {screen === "documents" && (
          <DocumentsView state={state} onSelectProject={selectProject} />
        )}
        {screen === "workflow" && (
          <WorkflowView
            workflows={state.workflows}
            projects={state.projects}
            onChange={(workflows) => setState((current) => ({ ...current, workflows }))}
            onApply={(projectId, workflowId, statusId) => updateProject(projectId, { workflowId, statusId })}
          />
        )}
      </section>

      {dialog === "project" && (
        <ProjectDialog
          onClose={() => setDialog(null)}
          onCreate={(project) => {
            setState((current) => ({ ...current, projects: [...current.projects, project] }));
            setActiveProjectId(project.id);
            setScreen("project");
            setDialog(null);
          }}
        />
      )}
      {dialog === "expense" && (
        <ExpenseDialog
          projects={state.projects}
          defaultProjectId={screen === "project" ? activeProject.id : state.projects[0]?.id}
          onClose={() => setDialog(null)}
          onCreate={(transaction) => {
            setState((current) => ({ ...current, transactions: [transaction, ...current.transactions] }));
            setDialog(null);
          }}
        />
      )}
      {dialog === "note" && activeProject && (
        <NoteDialog
          projectName={activeProject.name}
          notes={activeProject.notes}
          onClose={() => setDialog(null)}
          onCreate={(note) => {
            setState((current) => ({
              ...current,
              projects: current.projects.map((project) =>
                project.id === activeProject.id ? { ...project, notes: [...project.notes, note] } : project,
              ),
            }));
            setDialog(null);
          }}
        />
      )}
    </main>
  );
}

function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  const icons: Record<string, string> = { "目标管理": "◎", "时间管理": "◷", "金钱管理": "▤", "习惯追踪": "⌁", "文档索引": "□", "项目工作流": "⌁" };
  return (
    <header className="page-header">
      <div className="page-title-group"><span className="page-title-icon">{icons[title] ?? eyebrow.slice(0, 3)}</span><div><h1>{title}</h1><p>{description}</p></div></div>
      {action}
    </header>
  );
}

function Overview({ state, summary, projectSpent, totalBudget, onSelectProject, onNewProject }: {
  state: AppState;
  summary: { activeProjects: number; pendingActions: number; completedActions: number; totalSpent: number; notes: number };
  projectSpent: (id: string) => number;
  totalBudget: (project: Project) => number;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
}) {
  const goals = state.projects.flatMap((project) => project.goals.map((goal) => ({ ...goal, project })));
  const pendingActions = state.projects.flatMap((project) => project.actions.filter((action) => action.statusId !== "done").map((action) => ({ ...action, project })));
  const coreTasks = ["a-4", "a-1", "a-6"].map((id) => pendingActions.find((action) => action.id === id)).filter(Boolean) as Array<Action & { project: Project }>;
  const plannedMinutes = state.timeEntries.reduce((sum, entry) => sum + minutesBetween(entry.plannedStart, entry.plannedEnd), 0);
  const actualMinutes = state.timeEntries.reduce((sum, entry) => sum + minutesBetween(entry.actualStart, entry.actualEnd), 0);
  const todaySpent = state.transactions.filter((transaction) => transaction.date === today).reduce((sum, transaction) => sum + transaction.amount, 0);
  const recentNotes = state.projects.flatMap((project) => project.notes.filter((note) => note.kind === "document").map((note) => ({ ...note, project }))).slice(0, 3);
  return (
    <div className="page">
      <PageHeader
        eyebrow="AUG"
        title="2026年8月1日 · 周六"
        description="愿今天的每一步，都落在真正重要的地方。"
        action={<button className="primary-button" onClick={onNewProject}>＋ 新建项目</button>}
      />

      <section className="life-cards"><article className="life-card green"><div><span className="life-icon">♡</span><span>已经生活</span></div><strong>10,586<small>天</small></strong><p>从1997年8月7日起</p></article><article className="life-card peach"><div><span className="life-icon">☼</span><span>今天的位置</span></div><strong>213<small>/ 365</small></strong><p>这是今年的第213天</p></article><article className="life-card rose"><div><span className="life-icon">⌛</span><span>年度倒计时</span></div><strong>152<small>天</small></strong><p>距离2026年结束</p></article></section>

      <section className="section-block"><div className="block-title"><div><span className="kicker">KEY GOALS</span><h2>关键目标进展</h2><p>直接读取每个项目的目标属性。</p></div><span className="quiet-chip">{goals.length} 个进行中目标</span></div><div className="dashboard-goals">{goals.map((goal) => <button onClick={() => onSelectProject(goal.project.id)} key={goal.id}><span className={`goal-accent ${goal.project.accent}`} /><small>{goal.project.name}</small><strong>{goal.title}</strong><div><b>{goal.current}</b><span>/ {goal.target} {goal.unit}</span><em>{percent(goal.current, goal.target)}%</em></div><div className="progress"><i style={{ width: `${percent(goal.current, goal.target)}%` }} /></div></button>)}</div></section>

      <section className="two-column dashboard-main-grid">
        <article className="section-block compact">
          <div className="block-title"><div><span className="kicker">TODAY</span><h2>今日三个核心任务</h2><p>只允许三件事进入这里。</p></div><span className="quiet-chip">0 / 3</span></div>
          <div className="today-task-list">{coreTasks.map((item, index) => { const entry = state.timeEntries.find((time) => time.projectId === item.project.id); return <button key={item.id} onClick={() => onSelectProject(item.project.id)}><span className="task-rank">{index + 1}</span><div><strong>{item.title}</strong><small>{item.project.name} · {entry ? durationLabel(minutesBetween(entry.plannedStart, entry.plannedEnd)) : "待安排"}</small></div><span className="task-circle" /></button>; })}</div>
        </article>
        <article className="section-block compact">
          <div className="block-title"><div><span className="kicker">TIME</span><h2>今日时间线</h2><p>计划与实际记录在同一处对照。</p></div><span className="quiet-chip">{state.timeEntries.length} 段</span></div>
          <div className="dashboard-timeline">{state.timeEntries.map((entry) => { const project = state.projects.find((item) => item.id === entry.projectId); return <div key={entry.id}><time>{entry.plannedStart}</time><span className={`timeline-mark ${project?.accent ?? "sage"}`} /><div><strong>{entry.title}</strong><small>{entry.plannedStart}—{entry.plannedEnd} · {project?.name}</small>{entry.actualStart && <em>实际 {entry.actualStart}—{entry.actualEnd}</em>}</div></div>; })}</div>
        </article>
      </section>

      <section className="section-block habit-footprint"><div className="block-title"><div><span className="kicker">LAST 30 DAYS</span><h2>最近30天习惯足迹</h2><p>累计坚持不会因某一天中断而清零。</p></div><span className="quiet-chip">累计坚持天数</span></div><HabitFootprints compact /></section><section className="dashboard-footer-row"><article><span className="section-orb">◷</span><div><strong>时间记录</strong><small>还有1段待确认</small></div></article><article><span className="section-orb">▤</span><div><strong>今日账目</strong><small>{todaySpent ? `已记录 ${money(todaySpent)}` : "尚未完成确认"}</small></div></article><article><span className="section-orb">□</span><div><strong>晚间记录</strong><small>{recentNotes.find((note) => note.project.id === "growth-archive")?.title ?? "写下今天值得留下的事"}</small></div></article></section>
    </div>
  );
}

function ProjectWorkspace({ project, transactions, timeEntries, workflows, spent, totalBudget, onToggleAction, onAddAction, onAddExpense, onAddNote, onUpdateProject }: {
  project: Project;
  transactions: Transaction[];
  timeEntries: TimeEntry[];
  workflows: Workflow[];
  spent: number;
  totalBudget: number;
  onToggleAction: (id: string) => void;
  onAddAction: (title: string) => void;
  onAddExpense: () => void;
  onAddNote: () => void;
  onUpdateProject: (patch: Partial<Project>) => void;
}) {
  const [actionTitle, setActionTitle] = useState("");
  if (project.id === "content-growth" || project.id === "exam-2027") {
    return <ScenarioProjectWorkspace project={project} onAddNote={onAddNote} />;
  }
  const mainGoal = project.goals[0];
  const projectTransactions = transactions.filter((item) => item.projectId === project.id);
  const workflow = workflows.find((item) => item.id === project.workflowId) ?? workflows[0];
  const currentStage = workflow?.stages.find((stage) => stage.id === project.statusId) ?? workflow?.stages[0];
  return (
    <div className="page">
      <PageHeader
        eyebrow={`${workflow?.name ?? "项目工作流"} · ${currentStage?.name ?? "未设置状态"}`}
        title={project.name}
        description={project.description}
        action={<button className="primary-button" onClick={onAddNote}>＋ 新建笔记</button>}
      />
      <div className="project-content-layout"><div className="project-primary"><NotesTab project={project} onAddNote={onAddNote} /></div><aside className="project-properties"><div className="property-heading"><span className="kicker">PROJECT PROPERTIES</span><h2>项目属性</h2><p>这些字段服务于笔记与项目，不是独立内容模块。</p></div><section className="property-card"><header><span>⌁</span><strong>工作流</strong></header><label>应用流程<select value={workflow?.id ?? ""} onChange={(event) => { const next = workflows.find((item) => item.id === event.target.value); if (next) onUpdateProject({ workflowId: next.id, statusId: next.stages[0]?.id ?? "" }); }}>{workflows.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>项目状态<select value={currentStage?.id ?? ""} onChange={(event) => onUpdateProject({ statusId: event.target.value })}>{workflow?.stages.map((stage) => <option value={stage.id} key={stage.id}>{stage.name}</option>)}</select></label></section><section className="property-card"><header><span>◎</span><strong>目标与行动</strong></header>{mainGoal && <><div className="property-value"><b>{mainGoal.title}</b><span>{mainGoal.current} / {mainGoal.target} {mainGoal.unit}</span></div><div className="progress"><i style={{ width: `${percent(mainGoal.current, mainGoal.target)}%` }} /></div></>}<ActionList project={project} onToggle={onToggleAction} limit={3} /><form className="property-add" onSubmit={(event) => { event.preventDefault(); onAddAction(actionTitle); setActionTitle(""); }}><input value={actionTitle} onChange={(event) => setActionTitle(event.target.value)} placeholder="添加行动…" /><button type="submit">＋</button></form></section><section className="property-card"><header><span>¥</span><strong>预算</strong><button onClick={onAddExpense}>记一笔</button></header><div className="property-stat"><div><span>预算</span><b>{money(totalBudget)}</b></div><div><span>已用</span><b>{money(spent)}</b></div></div><BudgetBars project={project} transactions={projectTransactions} /></section><section className="property-card"><header><span>◷</span><strong>时间</strong></header><div className="property-stat"><div><span>计划</span><b>{durationLabel(timeEntries.reduce((sum, entry) => sum + minutesBetween(entry.plannedStart, entry.plannedEnd), 0))}</b></div><div><span>已记录</span><b>{timeEntries.filter((entry) => entry.actualStart).length} 项</b></div></div>{timeEntries.slice(0, 3).map((entry) => <div className="property-time" key={entry.id}><span>{entry.title}</span><small>{entry.plannedStart}—{entry.plannedEnd}</small></div>)}</section></aside></div>
    </div>
  );
}

function ActionList({ project, onToggle, limit }: { project: Project; onToggle: (id: string) => void; limit?: number }) {
  const labels: Record<string, string> = { backlog: "收集箱", ready: "待处理", doing: "进行中", done: "已完成" };
  return <div className="action-list compact-actions">{project.actions.filter((action) => action.statusId !== "done").slice(0, limit).map((action) => <label key={action.id}><input type="checkbox" checked={false} onChange={() => onToggle(action.id)} /><span className="checkmark">✓</span><div><strong>{action.title}</strong><small>{labels[action.statusId] ?? "待处理"} · {action.date}</small></div></label>)}</div>;
}

function BudgetBars({ project, transactions }: { project: Project; transactions: Transaction[] }) {
  return <div className="budget-bars">{project.budget.map((line) => { const used = transactions.filter((item) => item.budgetLineId === line.id).reduce((sum, item) => sum + item.amount, 0); return <div key={line.id}><div><span>{line.name}</span><strong>{money(used)} / {money(line.amount)}</strong></div><div className="progress"><i style={{ width: `${percent(used, line.amount)}%` }} /></div></div>; })}</div>;
}

function BudgetTab({ project, transactions, onAddExpense }: { project: Project; transactions: Transaction[]; onAddExpense: () => void }) {
  const total = project.budget.reduce((sum, line) => sum + line.amount, 0);
  const used = transactions.reduce((sum, item) => sum + item.amount, 0);
  return <><section className="metric-grid budget-metrics"><article className="metric-card green"><span>项目总预算</span><strong>{money(total)}</strong></article><article className="metric-card peach"><span>实际使用</span><strong>{money(used)}</strong></article><article className="metric-card blue"><span>剩余预算</span><strong>{money(total - used)}</strong></article><article className="metric-card rose"><span>预算执行率</span><strong>{percent(used, total)}%</strong></article></section><section className="two-column"><article className="section-block compact"><div className="block-title"><div><span className="kicker">PLAN</span><h2>预算明细</h2></div><button className="primary-button small" onClick={onAddExpense}>＋ 记实际支出</button></div><BudgetBars project={project} transactions={transactions} /></article><article className="section-block compact"><div className="block-title"><div><span className="kicker">ACTUAL</span><h2>关联流水</h2></div></div><div className="transaction-list">{transactions.length ? transactions.map((item) => <div key={item.id}><span className="transaction-icon">¥</span><div><strong>{item.title}</strong><small>{item.date} · {item.account}</small></div><b>-{money(item.amount)}</b></div>) : <Empty text="还没有关联到这个项目的实际支出" />}</div></article></section></>;
}

function NoteGrid({ notes }: { notes: Note[] }) {
  const documents = notes.filter((note) => note.kind === "document");
  return documents.length ? <div className="note-grid">{documents.map((note) => <article className="note-card" key={note.id}><span className="note-fold" /><small>{note.updatedAt}</small><h3>{note.title}</h3><p>{note.body}</p><button>打开文档 ↗</button></article>)}</div> : <Empty text="这个目录还没有文档" />;
}

function NotesTab({ project, onAddNote }: { project: Project; onAddNote: () => void }) {
  const documents = project.notes.filter((note) => note.kind === "document");
  const [selectedId, setSelectedId] = useState(documents[0]?.id ?? "");
  const selected = project.notes.find((note) => note.id === selectedId && note.kind === "document") ?? documents[0];
  const pathFor = (note: Note) => { const path = [note.title]; let parentId = note.parentId; while (parentId) { const parent = project.notes.find((item) => item.id === parentId); if (!parent) break; path.unshift(parent.title); parentId = parent.parentId; } return path.join(" / "); };
  return <section className="section-block"><div className="block-title"><div><span className="kicker">PROJECT KNOWLEDGE TREE</span><h2>项目笔记</h2><p>专用页面已整理为多级目录和结构化文档，目标、时间与预算仍从项目属性读取。</p></div><button className="primary-button" onClick={onAddNote}>＋ 新建目录或文档</button></div><div className="notes-workspace"><aside className="note-tree"><div className="note-tree-root"><span className={`project-icon ${project.accent}`}>{project.icon}</span><div><strong>{project.name}</strong><small>{documents.length} 份文档 · 项目根目录</small></div></div><div className="tree-children"><NoteTree notes={project.notes} parentId={null} selectedId={selected?.id} onSelect={setSelectedId} /></div></aside><article className="note-reader">{selected ? <><span className="note-path">{pathFor(selected)}</span><h2>{selected.title}</h2><div className="note-reader-meta">最后更新：{selected.updatedAt} · 项目内部文档</div><NoteBody body={selected.body} /></> : <Empty text="先在这个项目中建立一份文档" />}</article></div></section>;
}

function NoteBody({ body }: { body: string }) {
  return <div className="note-body">{body.split("\n").map((line, index) => { if (!line.trim()) return <span className="note-space" key={index} />; const heading = line.length <= 18 && !/[：，。；·]/.test(line) && !/^\d/.test(line); return heading ? <h3 key={index}>{line}</h3> : <p key={index}>{line}</p>; })}</div>;
}

function NoteTree({ notes, parentId, selectedId, onSelect }: { notes: Note[]; parentId: string | null; selectedId?: string; onSelect: (id: string) => void }) {
  const children = notes.filter((note) => note.parentId === parentId);
  return <>{children.map((note) => note.kind === "folder" ? <details className="tree-folder" open key={note.id}><summary><span>▾</span><b>▰</b>{note.title}</summary><div className="tree-children"><NoteTree notes={notes} parentId={note.id} selectedId={selectedId} onSelect={onSelect} /></div></details> : <button className={`tree-document ${selectedId === note.id ? "active" : ""}`} onClick={() => onSelect(note.id)} key={note.id}><span>□</span>{note.title}</button>)}</>;
}

function GoalsView({ state, onSelectProject }: { state: AppState; onSelectProject: (id: string) => void }) {
  const creator = state.projects.find((project) => project.id === "content-growth")!;
  const health = state.projects.find((project) => project.id === "health-growth")!;
  const exam = state.projects.find((project) => project.id === "exam-2027")!;
  const weight = health.goals[0];
  const modules = [{ name: "言语理解", value: 36 }, { name: "判断推理", value: 42 }, { name: "数量关系", value: 18 }, { name: "资料分析", value: 25 }, { name: "常识判断", value: 12 }];
  return <div className="page"><PageHeader eyebrow="GOAL BOARD" title="目标管理" description="让每一个目标都能连接到项目、任务与真实投入。" action={<div className="header-actions"><button className="secondary-button">↺ 目标回顾</button><button className="primary-button">＋ 新增目标</button></div>} /><section className="goal-focus"><div><span className="kicker">2026 下半年 · 当前阶段重点</span><h2>保持少量目标稳定推进，不让所有愿望同时争夺注意力</h2><p>聚焦稳定创作、公考第一期复习、增重与体质改善。</p><div><span>稳定创作</span><span>公考第一期复习</span><span>增重与体质改善</span></div></div><strong>4<small>个进行中目标</small></strong></section><div className="design-goal-grid"><section className="section-block goal-showcase"><div className="block-title"><div><span className="kicker">个人创作室</span><h2>自媒体项目的两个核心结果</h2></div><span className="quiet-chip">事业与创作</span></div>{creator.goals.map((goal, index) => <article key={goal.id}><div><div><strong>{goal.title}</strong><small>{index === 0 ? "累计发布100条内容" : "抖音与小红书内容增长"}</small></div><b>{goal.current}<small>/ {goal.target}{goal.unit}</small></b></div><div className="progress"><i style={{ width: `${percent(goal.current, goal.target)}%` }} /></div><footer><span>{index === 0 ? "下一节点：第50期" : "截止：2026年12月31日"}</span><span>{index === 0 ? "已完成44%" : "还差9,113"}</span></footer></article>)}</section><section className="section-block weight-goal"><div className="block-title"><div><span className="kicker">增重与体质改善</span><h2>不使用虚假的完成百分比</h2></div><span className="quiet-chip">变美训练营</span></div><div className="weight-display"><strong>{weight.current}<small>kg</small></strong><span>当前体重</span></div><div className="weight-line"><i /><b /><span>现在 38.5kg</span><span>目标 45kg</span></div><footer><span>距离目标</span><strong>还差6.5kg</strong></footer></section></div><section className="section-block exam-goal"><div className="block-title"><div><span className="kicker">上岸作战室</span><h2>公考第一期复习</h2><p>总进度由各模块完成情况自动汇总。</p></div><span className="quiet-chip">当前综合进度 29%</span></div><div className="exam-overview"><div className="exam-total"><span>第一期综合进度</span><strong>29%</strong><small>按模块权重汇总</small></div><div className="exam-modules">{modules.map((module) => <div key={module.name}><strong>{module.name}</strong><div className="progress"><i style={{ width: `${module.value}%` }} /></div><span>{module.value}%{module.name === "判断推理" ? " · 进行中" : ""}</span></div>)}</div></div><div className="exam-detail"><div><strong>判断推理</strong><small>展开后查看子模块</small></div>{[{ name: "图形推理", value: 62 }, { name: "定义判断", value: 30 }, { name: "类比推理", value: 45 }, { name: "逻辑判断", value: 28 }].map((item) => <span key={item.name}><b>{item.name}</b>{item.value}%</span>)}</div></section><section className="section-block"><div className="block-title"><div><span className="kicker">GOAL PATH</span><h2>本周如何推进目标</h2><p>从长期结果直接落到本周和今天。</p></div><span className="quiet-chip">当前目标：百日计划</span></div><div className="design-goal-path"><div><span>长期目标 · 当前44/100期</span><strong>完成认知重建百日计划</strong></div><b>→</b><div><span>本周结果 · 从44期推进至47期</span><strong>完成并发布第45—47期</strong></div><b>→</b><div><span>今日任务 · 推进1期</span><strong>完成第45期口播稿并发布</strong></div></div></section></div>;
}

function TimeView({ state, onChange }: { state: AppState; onChange: (entries: TimeEntry[]) => void }) {
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState(state.projects[0]?.id ?? "");
  const [plannedStart, setPlannedStart] = useState("09:00");
  const [plannedEnd, setPlannedEnd] = useState("10:00");
  const plannedMinutes = state.timeEntries.reduce((sum, entry) => sum + minutesBetween(entry.plannedStart, entry.plannedEnd), 0);
  const actualMinutes = state.timeEntries.reduce((sum, entry) => sum + minutesBetween(entry.actualStart, entry.actualEnd), 0);
  const recorded = state.timeEntries.filter((entry) => entry.actualStart && entry.actualEnd).length;
  const submit = (event: FormEvent) => { event.preventDefault(); if (!title.trim() || !projectId || minutesBetween(plannedStart, plannedEnd) <= 0) return; onChange([...state.timeEntries, { id: uid("time"), projectId, title: title.trim(), plannedStart, plannedEnd }]); setTitle(""); };
  const recordActual = (id: string) => onChange(state.timeEntries.map((entry) => entry.id === id ? { ...entry, actualStart: entry.plannedStart, actualEnd: entry.plannedEnd } : entry));
  const domainTotals = [{ name: "学习与考试", value: 135, tone: "blue" }, { name: "事业与创作", value: 115, tone: "sage" }, { name: "身体与健康", value: 35, tone: "rose" }, { name: "生活与关系", value: 175, tone: "peach" }];
  return <div className="page"><PageHeader eyebrow="TIME BOARD" title="时间管理" description="看见计划，也看见时间真实去了哪里。" action={<div className="header-actions"><button className="secondary-button">＋ 补记时间</button><button className="primary-button">◉ 开始计时</button></div>} /><section className="time-summary"><article className="green"><span>今日已记录</span><strong>{durationLabel(actualMinutes)}</strong></article><article className="peach"><span>计划与实际偏差</span><strong>{actualMinutes - plannedMinutes >= 0 ? "+" : ""}{actualMinutes - plannedMinutes} 分钟</strong></article><article className="rose"><span>需要晚间确认</span><strong>{state.timeEntries.length - recorded}<small> 个时段</small></strong></article></section><div className="time-focus-grid"><section className="section-block time-compare"><div className="block-title"><div><span className="kicker">05:00—24:00</span><h2>今日时间轴</h2><p>计划与实际并排对照。</p></div><span className="quiet-chip">真实记录</span></div><div className="time-compare-head"><span>计划</span><span>实际</span></div>{state.timeEntries.map((entry) => { const project = state.projects.find((item) => item.id === entry.projectId); return <div className="time-compare-row" key={entry.id}><article className={`tone-${project?.accent ?? "sage"}`}><strong>{entry.title}</strong><small>{entry.plannedStart}—{entry.plannedEnd}</small></article>{entry.actualStart ? <article className={`tone-${project?.accent ?? "sage"}`}><strong>{entry.title}</strong><small>{entry.actualStart}—{entry.actualEnd}</small></article> : <button onClick={() => recordActual(entry.id)}>去确认实际时间</button>}</div>; })}<form className="time-add" onSubmit={submit}><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="新增时间块" /><select value={projectId} onChange={(event) => setProjectId(event.target.value)}>{state.projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select><input type="time" value={plannedStart} onChange={(event) => setPlannedStart(event.target.value)} /><input type="time" value={plannedEnd} onChange={(event) => setPlannedEnd(event.target.value)} /><button className="primary-button" type="submit">加入计划</button></form></section><aside className="time-side"><section className="section-block"><div className="block-title"><div><span className="kicker">DOMAINS</span><h2>今日时间去向</h2><p>按生活领域汇总。</p></div></div><div className="domain-stack">{domainTotals.map((item) => <span className={item.tone} style={{ flex: item.value }} key={item.name} />)}</div><div className="domain-list">{domainTotals.map((item) => <div key={item.name}><span className={`dot ${item.tone}`} />{item.name}<strong>{durationLabel(item.value)}</strong></div>)}</div></section><section className="section-block"><div className="block-title"><div><span className="kicker">CONFIRM</span><h2>待确认时间</h2><p>忘记记录时，晚上统一补齐。</p></div><span className="quiet-chip">{state.timeEntries.length - recorded} 段</span></div>{state.timeEntries.filter((entry) => !entry.actualStart).map((entry) => <div className="unconfirmed-time" key={entry.id}><div><strong>{entry.plannedStart}—现在</strong><small>{entry.title}尚未确认</small></div><button onClick={() => recordActual(entry.id)}>去确认</button></div>)}<p className="confirm-note">系统只提出建议，最终由你确认时间属于哪个领域或项目。</p></section></aside></div><section className="section-block weekly-time"><div className="block-title"><div><span className="kicker">THIS WEEK</span><h2>本周时间分配</h2><p>每天的实际投入与计划时长对照。</p></div><span className="quiet-chip">7月27日—8月2日</span></div><div>{[82,76,61,88,69,54,42].map((height, index) => <article key={index}><div className="weekly-plan" style={{ bottom: `${height + 8}%` }} /><div className="weekly-bar" style={{ height: `${height}%` }}><span className="blue" style={{ flex: 2 }} /><span className="sage" style={{ flex: 2 }} /><span className="rose" style={{ flex: 1 }} /><span className="peach" style={{ flex: 2 }} /></div><small>{["周一","周二","周三","周四","周五","周六","周日"][index]}</small></article>)}</div></section></div>;
}

function WorkflowView({ workflows, projects, onChange, onApply }: { workflows: Workflow[]; projects: Project[]; onChange: (workflows: Workflow[]) => void; onApply: (projectId: string, workflowId: string, statusId: string) => void }) {
  const [selectedId, setSelectedId] = useState(workflows[0]?.id ?? "");
  const selected = workflows.find((workflow) => workflow.id === selectedId) ?? workflows[0];
  if (!selected) return <div className="page"><Empty text="还没有工作流" /></div>;
  const updateSelected = (next: Workflow) => onChange(workflows.map((workflow) => workflow.id === next.id ? next : workflow));
  const renameStage = (stageId: string, name: string) => updateSelected({ ...selected, stages: selected.stages.map((stage) => stage.id === stageId ? { ...stage, name } : stage) });
  const moveStage = (index: number, direction: -1 | 1) => { const target = index + direction; if (target < 0 || target >= selected.stages.length) return; const stages = [...selected.stages]; [stages[index], stages[target]] = [stages[target], stages[index]]; updateSelected({ ...selected, stages }); };
  const addStage = () => updateSelected({ ...selected, stages: [...selected.stages, { id: uid("stage"), name: "新阶段", tone: "neutral" }] });
  const removeStage = (stageId: string) => { if (selected.stages.length <= 2) return; updateSelected({ ...selected, stages: selected.stages.filter((stage) => stage.id !== stageId) }); };
  const addWorkflow = () => { const workflow: Workflow = { id: uid("workflow"), name: "新的项目流程", stages: [{ id: uid("stage"), name: "待开始", tone: "neutral" }, { id: uid("stage"), name: "推进中", tone: "blue" }, { id: uid("stage"), name: "已完成", tone: "sage" }] }; onChange([...workflows, workflow]); setSelectedId(workflow.id); };
  return <div className="page"><PageHeader eyebrow="PROJECT WORKFLOW" title="项目工作流" description="工作流直接应用到项目；阶段表达项目整体状态，不再绑定目标、行动或文档。" action={<button className="primary-button" onClick={addWorkflow}>＋ 新建工作流</button>} /><div className="workflow-layout"><aside className="workflow-list"><span className="kicker">WORKFLOWS</span>{workflows.map((workflow) => <button className={workflow.id === selected.id ? "active" : ""} onClick={() => setSelectedId(workflow.id)} key={workflow.id}><span>{workflow.name}</span><small>{projects.filter((project) => project.workflowId === workflow.id).length} 个项目 · {workflow.stages.length} 个阶段</small></button>)}</aside><section className="workflow-editor"><div className="workflow-editor-head"><div><span className="target-chip">应用对象：项目</span><input className="workflow-name" value={selected.name} onChange={(event) => updateSelected({ ...selected, name: event.target.value })} aria-label="工作流名称" /></div><button className="text-button" onClick={addStage}>＋ 添加阶段</button></div><div className="stage-editor-grid">{selected.stages.map((stage, index) => <article className={`stage-editor-card tone-${stage.tone}`} key={stage.id}><header><span>{String(index + 1).padStart(2, "0")}</span><small>项目阶段</small></header><input value={stage.name} onChange={(event) => renameStage(stage.id, event.target.value)} aria-label={`第 ${index + 1} 阶段名称`} /><select value={stage.tone} onChange={(event) => updateSelected({ ...selected, stages: selected.stages.map((item) => item.id === stage.id ? { ...item, tone: event.target.value as WorkflowStage["tone"] } : item) })} aria-label="阶段颜色"><option value="neutral">中性</option><option value="blue">蓝色</option><option value="peach">橙色</option><option value="sage">绿色</option><option value="rose">红色</option></select><div className="stage-actions"><button disabled={index === 0} onClick={() => moveStage(index, -1)}>←</button><button disabled={index === selected.stages.length - 1} onClick={() => moveStage(index, 1)}>→</button><button disabled={selected.stages.length <= 2} onClick={() => removeStage(stage.id)}>删除</button></div></article>)}</div><p className="workflow-note">阶段属于流程定义；项目通过“应用流程＋当前状态”引用它。删除仍被项目使用的阶段时，项目会在看板中暂归第一列。</p><section className="workflow-apply"><div><span className="kicker">APPLY TO PROJECT</span><h3>应用到项目</h3><p>点击项目即可直接应用当前流程，并从第一个阶段开始。</p></div><div>{projects.map((project) => <button className={project.workflowId === selected.id ? "active" : ""} onClick={() => onApply(project.id, selected.id, selected.stages[0]?.id ?? "")} key={project.id}><span className={`project-icon ${project.accent}`}>{project.icon}</span><span><strong>{project.name}</strong><small>{project.workflowId === selected.id ? "已应用当前流程" : "点击应用"}</small></span></button>)}</div></section><div className="workflow-logic"><div><span>流程</span><strong>{selected.name}</strong></div><b>→</b><div><span>应用对象</span><strong>整个项目</strong></div><b>→</b><div><span>项目属性</span><strong>当前阶段</strong></div></div></section></div></div>;
}

const habitGroups = [
  { title: "身体与养护", habits: [["23:00睡觉", 68, "111101111011111011101111011110"], ["泡脚", 54, "111110111101111011111011110111"], ["服药", 83, "111111111111111111111111111111"], ["护肤", 71, "111111011111101111110111111011"], ["健身", 29, "100100100100100100100100100100"], ["羽毛球", 12, "001000010000010000100001000010"]] },
  { title: "成长与行动", habits: [["公考复习", 46, "111011110111101111011110111101"], ["自媒体推进", 57, "111101111011110111101111011110"], ["账目确认", 39, "110111111011110111101111011111"]] },
] as const;

function HabitFootprints({ compact = false }: { compact?: boolean }) {
  return <div className={`habit-groups ${compact ? "compact" : ""}`}>{habitGroups.map((group) => <section key={group.title}><h3>{group.title}</h3>{group.habits.map(([name, total, seed]) => <div className="habit-row" key={name}><span>{name}</span><div>{seed.split("").map((value, index) => <i className={value === "1" ? "done" : ""} key={index} />)}</div><b>{total}<small>天</small></b></div>)}</section>)}</div>;
}

function HabitsView() {
  const [checked, setChecked] = useState(["服药", "护肤", "公考复习", "自媒体推进", "账目确认"]);
  const habits = habitGroups.flatMap((group) => group.habits.map(([name, total]) => ({ name, total, group: group.title })));
  return <div className="page"><PageHeader eyebrow="HABITS" title="习惯追踪" description="让重复的小事慢慢塑造生活；累计坚持不会因某一天中断而清零。" action={<div className="header-actions"><button className="secondary-button">＋ 补记</button><button className="primary-button">＋ 新增习惯</button></div>} /><section className="habit-summary"><article><span>今日打卡</span><strong>{checked.length} / {habits.length}<small>项</small></strong></article><article><span>本月累计记录</span><strong>187<small>次</small></strong></article><article><span>坚持最久的习惯</span><strong>83<small>天 · 服药</small></strong></article></section><div className="habit-focus"><section className="section-block"><div className="block-title"><div><span className="kicker">TODAY</span><h2>今日打卡</h2><p>直接点击方框完成记录。</p></div><span className="quiet-chip">还差 {habits.length - checked.length} 项</span></div><div className="habit-check-list">{habits.map((habit) => <button className={checked.includes(habit.name) ? "checked" : ""} onClick={() => setChecked((current) => current.includes(habit.name) ? current.filter((item) => item !== habit.name) : [...current, habit.name])} key={habit.name}><span>{checked.includes(habit.name) ? "✓" : ""}</span><div><strong>{habit.name}</strong><small>{habit.group} · 累计 {habit.total} 天</small></div></button>)}</div></section><section className="section-block"><div className="block-title"><div><span className="kicker">STREAK</span><h2>坚持概览</h2><p>按历史累计天数排序。</p></div></div><div className="habit-rank">{[...habits].sort((a,b) => b.total - a.total).slice(0,6).map((habit, index) => <div key={habit.name}><span>{index + 1}</span><strong>{habit.name}</strong><div><i style={{ width: `${habit.total}%` }} /></div><b>{habit.total}天</b></div>)}</div></section></div><section className="section-block"><div className="block-title"><div><span className="kicker">LAST 30 DAYS</span><h2>最近30天习惯足迹</h2><p>绿色方块表示当天有记录。</p></div><span className="quiet-chip">右侧为最近30天</span></div><HabitFootprints /></section></div>;
}

function FinanceView({ state, onAddExpense }: { state: AppState; onAddExpense: () => void }) {
  const rows = [{ date: "7月29日", title: "晚餐", category: "餐饮", account: "信用卡", project: "生活与关系", amount: "-¥128.00" }, { date: "7月28日", title: "调理药品", category: "健康", account: "信用卡", project: "身体与健康", amount: "-¥86.50" }, { date: "7月27日", title: "剪辑工具会员", category: "创作工具", account: "信用卡", project: "个人创作室", amount: "-¥128.00" }, { date: "7月26日", title: "羽毛球场地", category: "健康", account: "信用卡", project: "身体与健康", amount: "-¥60.00" }, { date: "6月29日", title: "信用卡还款", category: "账户转账", account: "转入信用卡", project: "不计入支出", amount: "¥1,420.00" }];
  const categories = [{ name: "餐饮", value: 860, width: 100, tone: "peach" }, { name: "健康", value: 620, width: 72, tone: "rose" }, { name: "创作工具", value: 486.5, width: 57, tone: "sage" }, { name: "交通", value: 380, width: 44, tone: "blue" }, { name: "其他", value: 500, width: 58, tone: "gold" }];
  return <div className="page"><PageHeader eyebrow="GLOBAL FINANCE" title="金钱管理" description="2026年7月 · 先把每一笔钱看清楚，再慢慢建立自己的财务节奏。" action={<button className="primary-button" onClick={onAddExpense}>＋ 记一笔</button>} /><section className="metric-grid"><article className="metric-card green"><span>本月收入</span><strong>¥6,800.00</strong></article><article className="metric-card peach"><span>本月支出</span><strong>¥2,846.50</strong></article><article className="metric-card blue"><span>本月结余</span><strong>¥3,953.50</strong></article><article className="metric-card rose"><span>信用卡本期消费</span><strong>¥1,680.00</strong></article></section><section className="section-block quick-money"><div className="block-title"><div><span className="kicker">QUICK ENTRY</span><h2>快速记一笔</h2><p>金额、收支类型和分类必填，其余信息可以稍后补充。</p></div><span className="quiet-chip">手动记录</span></div><div className="money-entry"><div className="money-type"><button className="active">支出</button><button>收入</button></div><label>金额<input value="¥ 128.00" readOnly /></label><label>分类<input value="餐饮" readOnly /></label><label>账户<input value="信用卡" readOnly /></label><label>生活领域<input value="生活与关系" readOnly /></label><label>备注<input value="晚餐" readOnly /></label><button className="primary-button" onClick={onAddExpense}>保存记录</button></div></section><div className="finance-focus"><section className="section-block"><div className="block-title"><div><span className="kicker">JULY</span><h2>本月支出去向</h2><p>这里只按消费分类统计。</p></div><span className="quiet-chip">7月</span></div><div className="expense-bars">{categories.map((item) => <div key={item.name}><strong>{item.name}</strong><div><i className={item.tone} style={{ width: `${item.width}%` }} /></div><span>{money(item.value)}</span></div>)}</div><footer className="finance-explain"><span>分类回答“钱花在什么东西上”</span><span>领域回答“这笔钱服务于哪部分生活”</span></footer></section><section className="section-block credit-card"><div className="block-title"><div><span className="kicker">ACCOUNT</span><h2>唯一信用卡</h2><p>账期和还款日单独管理。</p></div></div><div className="card-visual"><strong>我的信用卡</strong><b>¥1,680.00</b><span>当前账期累计消费</span></div><div className="card-dates"><div><span>当前账期</span><strong>7月11日—8月10日</strong></div><div><span>本期还款日</span><strong>8月29日</strong></div></div><p>信用卡消费发生时计入支出；还款时只记录账户转账，不重复计算支出。</p></section></div><section className="section-block"><div className="block-title"><div><span className="kicker">TRANSACTIONS</span><h2>最近流水</h2><p>每一笔只保存一份事实，同时关联分类、账户和生活领域。</p></div><span className="quiet-chip">查看全部</span></div><div className="finance-table design-finance-table"><div className="table-head"><span>日期</span><span>事项</span><span>分类</span><span>账户</span><span>领域 / 项目</span><span>金额</span></div>{rows.map((row) => <div className="table-row" key={`${row.date}-${row.title}`}><span>{row.date}</span><strong>{row.title}</strong><span>{row.category}</span><span>{row.account}</span><span>{row.project}</span><b>{row.amount}</b></div>)}</div></section></div>;
}

function DocumentsView({ state, onSelectProject }: { state: AppState; onSelectProject: (id: string) => void }) {
  const notes = state.projects.flatMap((project) => project.notes.filter((note) => note.kind === "document").map((note) => ({ ...note, project })));
  return <div className="page"><PageHeader eyebrow="DOCUMENT INDEX" title="文档索引" description="这里只提供跨项目检索入口；每份笔记仍保存在所属项目的多级目录树中。" /><section className="section-block"><div className="block-title"><div><span className="kicker">RECENT</span><h2>最近更新</h2></div><span className="quiet-chip">共 {notes.length} 份</span></div><div className="note-grid">{notes.map((note) => <article className="note-card" key={note.id}><span className="note-fold" /><small>{note.updatedAt} · {note.project.name}</small><h3>{note.title}</h3><p>{note.body}</p><button onClick={() => onSelectProject(note.project.id)}>进入项目目录 ↗</button></article>)}</div></section></div>;
}

function DialogShell({ title, description, children, onClose }: { title: string; description: string; children: React.ReactNode; onClose: () => void }) {
  return <div className="dialog-backdrop" onMouseDown={onClose}><section className="dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}><button className="dialog-close" onClick={onClose} aria-label="关闭">×</button><span className="kicker">QUICK CREATE</span><h2>{title}</h2><p>{description}</p>{children}</section></div>;
}

function ProjectDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (project: Project) => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const submit = (event: FormEvent) => { event.preventDefault(); if (!name.trim()) return; onCreate({ id: uid("project"), name: name.trim(), description: description.trim() || "一个刚刚开始的新项目", icon: "○", accent: "sage", workflowId: initialState.workflows[0].id, statusId: initialState.workflows[0].stages[0].id, capabilities: ["actions", "budget", "notes"], goals: [{ id: uid("goal"), title: "第一个目标", current: 0, target: 100, unit: "%" }], actions: [], budget: [{ id: uid("budget"), name: "项目预算", amount: 1000 }], notes: [] }); };
  return <DialogShell title="新建项目" description="项目以笔记为主要内容，并默认应用通用项目流程；目标、预算和时间作为属性附着在项目上。" onClose={onClose}><form className="dialog-form" onSubmit={submit}><label>项目名称<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：云南旅行" /></label><label>项目说明<textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="这个项目希望完成什么？" /></label><div className="project-scope-preview"><span>主体：多级笔记</span><span>属性：目标行动</span><span>属性：项目预算</span><span>属性：时间记录</span></div><button className="primary-button wide" type="submit">创建并进入项目</button></form></DialogShell>;
}

function ExpenseDialog({ projects, defaultProjectId, onClose, onCreate }: { projects: Project[]; defaultProjectId?: string; onClose: () => void; onCreate: (transaction: Transaction) => void }) {
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("信用卡");
  const project = projects.find((item) => item.id === projectId);
  const [budgetLineId, setBudgetLineId] = useState(project?.budget[0]?.id ?? "");
  const changeProject = (id: string) => { setProjectId(id); setBudgetLineId(projects.find((item) => item.id === id)?.budget[0]?.id ?? ""); };
  const submit = (event: FormEvent) => { event.preventDefault(); const number = Number(amount); if (!title.trim() || number <= 0) return; onCreate({ id: uid("transaction"), projectId: projectId || null, budgetLineId: budgetLineId || null, title: title.trim(), amount: number, account, date: today }); };
  return <DialogShell title="登记实际支出" description="流水保存在全局财务中，同时分配给项目预算。" onClose={onClose}><form className="dialog-form" onSubmit={submit}><div className="form-row"><label>事项<input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：购买学习资料" /></label><label>金额<input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></label></div><label>关联项目<select value={projectId} onChange={(e) => changeProject(e.target.value)}>{projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><div className="form-row"><label>预算项<select value={budgetLineId} onChange={(e) => setBudgetLineId(e.target.value)}>{project?.budget.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}</select></label><label>支付账户<select value={account} onChange={(e) => setAccount(e.target.value)}><option>信用卡</option><option>银行卡</option><option>现金</option></select></label></div><button className="primary-button wide" type="submit">保存全局流水</button></form></DialogShell>;
}

function NoteDialog({ projectName, notes, onClose, onCreate }: { projectName: string; notes: Note[]; onClose: () => void; onCreate: (note: Note) => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<Note["kind"]>("document");
  const [parentId, setParentId] = useState("");
  const folders = notes.filter((note) => note.kind === "folder");
  const folderDepth = (folder: Note) => { let depth = 0; let current = folder; while (current.parentId) { const parent = notes.find((note) => note.id === current.parentId); if (!parent) break; depth += 1; current = parent; } return depth; };
  const submit = (event: FormEvent) => { event.preventDefault(); if (!title.trim()) return; onCreate({ id: uid(kind === "folder" ? "folder" : "note"), title: title.trim(), body: kind === "folder" ? "" : body.trim() || "开始记录这个项目的想法与计划。", updatedAt: "刚刚", kind, parentId: parentId || null }); };
  return <DialogShell title="新建项目笔记" description={`内容只保存在「${projectName}」内部，可放在任意层级目录下。`} onClose={onClose}><form className="dialog-form" onSubmit={submit}><div className="type-switch"><button type="button" className={kind === "document" ? "active" : ""} onClick={() => setKind("document")}>文档</button><button type="button" className={kind === "folder" ? "active" : ""} onClick={() => setKind("folder")}>目录</button></div><label>{kind === "folder" ? "目录名称" : "文档标题"}<input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "folder" ? "例如：每周复盘" : "例如：本周计划"} /></label><label>上级目录<select value={parentId} onChange={(event) => setParentId(event.target.value)}><option value="">项目根目录</option>{folders.map((folder) => <option value={folder.id} key={folder.id}>{"　".repeat(folderDepth(folder))}{folder.title}</option>)}</select></label>{kind === "document" && <label>正文<textarea className="large" value={body} onChange={(e) => setBody(e.target.value)} placeholder="写下计划、记录或复盘…" /></label>}<button className="primary-button wide" type="submit">保存{kind === "folder" ? "目录" : "文档"}</button></form></DialogShell>;
}

function Empty({ text }: { text: string }) { return <div className="empty-state"><span>○</span><p>{text}</p></div>; }
