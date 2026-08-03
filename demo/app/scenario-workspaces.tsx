"use client";

import { useState } from "react";

type Goal = { id: string; title: string; current: number; target: number; unit: string };
type Action = { id: string; title: string; statusId: string; date: string };
type Note = { id: string; title: string; body: string; updatedAt: string; kind: "folder" | "document"; parentId: string | null };
type ScenarioProject = {
  id: string;
  name: string;
  description: string;
  icon: string;
  accent: string;
  goals: Goal[];
  actions: Action[];
  budget: Array<{ id: string; name: string; amount: number }>;
  notes: Note[];
};

type Props = {
  project: ScenarioProject;
  onAddNote: () => void;
};

type SectionTitleProps = { icon: string; title: string; subtitle: string; action?: string };

const creatorTabs = ["创作总览", "选题与素材库", "爆款研究室", "写作室", "内容库", "发布记录", "数据中心", "周度分析"] as const;
const examTabs = ["战况总览", "阶段计划", "今日训练", "模块地图", "错题中心", "模考复盘"] as const;

const creatorContent = [
  ["SM-044", "提高执行力的邪修方式：忘掉结果", "已完稿", "抖音 / 小红书", "本周已更新", "等待周度分析"],
  ["SM-045", "AI给了我越来越多选题，我反而拍不出来", "写作中", "待确认", "尚无数据", "确认最终稿"],
  ["SM-043", "既要又要，太贪心不会有好结果", "已完稿", "抖音", "抖音已更新", "补发小红书"],
  ["SM-046", "想得越多越做不好：过度分析是行动陷阱", "待写", "—", "尚无数据", "开始写作"],
  ["SM-042", "长期坚持的真相，是允许自己中断", "已完稿", "双平台", "7月28日快照", "已进入周报"],
  ["SM-041", "为什么越努力，反而越容易失去方向", "写作中", "—", "尚无数据", "继续编辑"],
];

const ideas = [
  ["为什么“想太多”常常不是真正的思考？", "日记反思", "认知成长", "可写"],
  ["你不是不自律，只是目标太模糊", "观点卡片", "行动方法", "可写"],
  ["成年人为什么越来越害怕被看见？", "概念卡片", "自我表达", "待整理"],
  ["方向错误时，努力为什么会放大消耗？", "日记反思", "认知重建", "创作中"],
  ["如何判断一件事值得长期坚持？", "日记问题", "长期主义", "待整理"],
  ["停止解释自己，真的等于成熟吗？", "评论问题", "人际关系", "可写"],
];

const viralSamples = [
  ["越努力越迷茫的人，往往忽略了这一步", "抖音", "186万", "已完成"],
  ["真正让人停止内耗的，不是想通", "抖音", "132万", "已完成"],
  ["我不再逼自己努力以后，状态反而变好了", "小红书", "84万", "已完成"],
  ["为什么越懂事的人，越容易忽略自己？", "抖音", "73万", "待拆解"],
  ["普通人变清醒，是从停止证明自己开始", "抖音", "61万", "已完成"],
];

const releaseRows = [
  ["小红书", "为什么选题越多，反而越写不出来？", "7月26日", "待周报导入", "已发布"],
  ["抖音", "#45 AI给的选题越多，为什么越写不出来", "7月24日", "待周报导入", "已发布"],
  ["小红书", "真正拖垮执行力的，可能是你太在意结果", "7月23日", "本周已更新", "已发布"],
  ["抖音", "#44 提高执行力的邪修方式：忘掉结果", "7月19日", "7月28日快照", "进入周报"],
  ["小红书", "过度分析，正在偷走你的行动力", "7月18日", "7月28日快照", "进入周报"],
];

function SectionTitle({ icon, title, subtitle, action }: SectionTitleProps) {
  return <div className="scenario-section-title"><span>{icon}</span><div><h2>{title}</h2><p>{subtitle}</p></div>{action && <button>{action}</button>}</div>;
}

function Metric({ label, value, note, tone = "sage" }: { label: string; value: string; note: string; tone?: string }) {
  return <article className={`scenario-metric ${tone}`}><small>{label}</small><strong>{value}</strong><p>{note}</p></article>;
}

function StatusPill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`status-pill ${tone}`}>{children}</span>;
}

function ScenarioHeader({ project, title, subtitle, action, syncLabel, tabs, activeTab, onTab }: {
  project: ScenarioProject;
  title: string;
  subtitle: string;
  action: string;
  syncLabel: string;
  tabs: readonly string[];
  activeTab: string;
  onTab: (tab: string) => void;
}) {
  return <>
    <header className="scenario-header">
      <div className="scenario-title"><span className={`scenario-title-mark ${project.accent}`}>{project.icon}</span><div><h1>{title}</h1><p>{subtitle}</p></div></div>
      <div className="scenario-header-actions"><StatusPill>{syncLabel}</StatusPill><button className="scenario-soft-button">↻ 同步</button><button className="scenario-primary">{action}</button></div>
    </header>
    <nav className="scenario-tabs" aria-label={`${project.name}页面`}>
      {tabs.map((tab) => <button className={activeTab === tab ? "active" : ""} onClick={() => onTab(tab)} key={tab}>{tab}</button>)}
    </nav>
  </>;
}

export function ScenarioProjectWorkspace({ project, onAddNote }: Props) {
  if (project.id === "content-growth") return <CreatorWorkspace project={project} onAddNote={onAddNote} />;
  if (project.id === "exam-2027") return <ExamWorkspace project={project} />;
  return null;
}

function CreatorWorkspace({ project, onAddNote }: Props) {
  const [tab, setTab] = useState<(typeof creatorTabs)[number]>("创作总览");
  const headers: Record<(typeof creatorTabs)[number], [string, string, string]> = {
    创作总览: ["个人创作室", "把创作留在 Obsidian，把进展与节奏留在这里", "⇧ 上传本周数据"],
    选题与素材库: ["个人创作室", "选题与素材库 · 把日常灵感慢慢沉淀成可以创作的内容", "＋ 新建选题"],
    爆款研究室: ["个人创作室", "爆款研究室 · 研究市场已经验证过的表达机制", "＋ 新建样本"],
    写作室: ["个人创作室", "写作室 · 在同一份母稿里完成观点、结构与口播表达", "保存版本"],
    内容库: ["内容库", "在这里查看状态，在 Obsidian 里继续写作", "打开 Obsidian"],
    发布记录: ["发布记录", "分别看清抖音与小红书的发布节奏", "＋ 记录一次发布"],
    数据中心: ["数据中心", "每周批量导入一次，看清两个平台真实发生了什么", "生成周度分析"],
    周度分析: ["周度分析", "把平台数据转成下一周真正能执行的内容决策", "保存到 Obsidian"],
  };
  const [title, subtitle, action] = headers[tab];
  return <div className="page scenario-page">
    <ScenarioHeader project={project} title={title} subtitle={subtitle} action={action} syncLabel="Obsidian 已同步 · 2分钟前" tabs={creatorTabs} activeTab={tab} onTab={(next) => setTab(next as typeof tab)} />
    {tab === "创作总览" && <CreatorOverview />}
    {tab === "选题与素材库" && <IdeaLibrary />}
    {tab === "爆款研究室" && <ViralLab />}
    {tab === "写作室" && <WritingRoom />}
    {tab === "内容库" && <ContentLibrary />}
    {tab === "发布记录" && <PublishingCenter />}
    {tab === "数据中心" && <DataCenter />}
    {tab === "周度分析" && <WeeklyReview />}
    <button className="scenario-floating-note" onClick={onAddNote}>＋ 新建项目笔记</button>
  </div>;
}

function CreatorOverview() {
  return <>
    <section className="scenario-metrics four"><Metric label="认知重建百日计划" value="44 / 100期" note="按独立内容正式发布计数" /><Metric label="年底粉丝目标" value="1,004 / 10,000" note="仅统计抖音单平台" tone="rose" /><Metric label="当前内容库存" value="18 条" note="待写12 · 写作中3 · 已完稿3" tone="peach" /><Metric label="最近7天" value="3 条已发布" note="完成稿件4 · 新增选题6" tone="blue" /></section>
    <div className="scenario-dashboard-grid">
      <div>
        <section className="scenario-card"><SectionTitle icon="▱" title="内容库存" subtitle="来自 Obsidian 稿件状态，不需要重复维护" action="查看全部内容" /><div className="inventory-grid">{[["12","待写选题"],["3","写作中"],["3","已完稿"],["5","待补发"]].map(([n,l],i)=><div key={l} className={`tone-${i}`}><strong>{n}</strong><span>{l}</span><small>{i===0?"储备充足":i===1?"2条本周更新":i===2?"等待安排发布":"单平台尚未发布"}</small></div>)}</div></section>
        <section className="scenario-card"><SectionTitle icon="▦" title="最近14天创作节奏" subtitle="只看有没有慢慢向前走，不做每日绩效考核" action="本周稳定" /><div className="rhythm-bars">{[42,55,48,88,58,51,65,60,86,54,57,52,67,92].map((h,i)=><div key={i}><i style={{height:`${h}%`}} className={i===3||i===8||i===13?"published":i%3===1?"finished":"writing"}/><small>{16+i}</small></div>)}</div></section>
        <section className="scenario-card"><SectionTitle icon="◫" title="最近内容" subtitle="一眼看清稿件状态和双平台发布情况" action="按最近更新排序" /><ScenarioTable headers={["内容","创作状态","平台发布","数据更新","下一步"]} rows={creatorContent.slice(0,3).map((row)=><>{row.slice(1).map((cell,index)=><span key={index}>{index===1?<StatusPill tone={cell==="写作中"?"peach":"sage"}>{cell}</StatusPill>:cell}</span>)}</>)} /></section>
      </div>
      <aside>
        <section className="scenario-card"><SectionTitle icon="▤" title="本周数据同步" subtitle="2026年第31周" action="处理中" /><div className="sync-list"><div><b>抖音</b><span>10 / 10</span><small>全部内容已成功匹配</small></div><div><b>小红书</b><span>8 / 10</span><small>2条标题需要确认</small></div><div><b>最近完成同步</b><span>7月28日 22:14</span><small>原始截图、识别结果与数据快照均已保留</small></div></div><button className="scenario-wide-button">处理2条异常数据</button></section>
        <section className="scenario-card"><SectionTitle icon="◉" title="本周观察" subtitle="来自最新周度数据" /><Insight label="事实" text="本周发布3条内容，完成4篇稿件，百日计划推进至第44期。"/><Insight label="观察" text="个人经历类内容的收藏表现高于方法类，但样本仍然较少。"/><Insight label="下周验证" text="继续发布2条个人经历内容，观察收藏率是否持续提高。"/></section>
        <section className="scenario-card"><SectionTitle icon="△" title="需要关注" subtitle="只展示真正影响推进的事项" /><Numbered items={["5条内容只发布了一个平台","1篇稿件已连续7天没有更新","小红书有2条数据尚未匹配"]}/></section>
      </aside>
    </div>
  </>;
}

function IdeaLibrary() {
  const [selected, setSelected] = useState(0);
  return <>
    <section className="scenario-card capture-bar"><span>💡</span><input aria-label="记录灵感" defaultValue="刚刚想到什么？先记下一句话，稍后再整理成选题……"/><button>保存灵感</button></section>
    <div className="filter-row">{["全部 24","待整理 8","可写 6","已进入创作 3","已使用 7","来源：日记","来源：卡片","来源：用户问题"].map((item,i)=><button className={i===0?"active":""} key={item}>{item}</button>)}</div>
    <div className="scenario-split">
      <section className="scenario-card"><SectionTitle icon="＝" title="选题库" subtitle="选中一条后，在右侧补全创作判断" action="按最近更新"/><div className="idea-list">{ideas.map((item,i)=><button className={i===selected?"active":""} onClick={()=>setSelected(i)} key={item[0]}><div><strong>{item[0]}</strong><small>{i===0?"真正的思考会产生下一步，而反刍只会重复消耗":i===1?"从一次拖延复盘中提炼":"待补充一句判断"}</small></div><span>{item[1]}</span><span>{item[2]}</span><StatusPill tone={item[3]==="可写"?"sage":"neutral"}>{item[3]}</StatusPill></button>)}</div></section>
      <aside className="scenario-card idea-detail"><StatusPill tone="sage">{ideas[selected][3]}</StatusPill><h2>{ideas[selected][0]}</h2><p>认知成长 · 来源于7月27日日记</p><hr/><small>它在回答什么问题？</small><strong>为什么有些人每天思考很多，却始终没有产生行动和改变？</strong><small>核心观点</small><strong>真正的思考会缩小问题、形成判断并导向下一步；反复想同一件事但没有新信息，更多是一种情绪反刍。</strong><small>适合讲给谁？</small><p>容易内耗、长期纠结，却不知道如何把想法转化为行动的人。</p><small>已关联素材</small><div className="tag-row"><span>[[2026-07-27 日记]]</span><span>[[反刍思维]]</span><span>[[把问题写具体]]</span></div><button className="scenario-primary align-right">→ 进入写作室</button></aside>
    </div>
    <section className="scenario-card"><SectionTitle icon="◇" title="素材库" subtitle="素材保持原始来源，选题只建立关联，不复制多份" action="查看全部素材"/><div className="material-grid">{[["日记片段","12条可用素材","7月27日 · 关于反复思考","7月24日 · 拖延后的觉察"],["卡片盒","18张相关卡片","观点卡片 · 努力的方向","方法卡片 · 把问题写具体"],["用户问题","7条待回应问题","知道很多却做不到怎么办？","总怕自己选错方向怎么办？"],["案例与参考","9条外部参考","个人经历案例 · 方向选择","书籍摘录 · 思考与行动"]].map(item=><div key={item[0]}><strong>{item[0]}</strong><b>{item[1]}</b><p>{item[2]}</p><p>{item[3]}</p></div>)}</div></section>
  </>;
}

function ViralLab() {
  return <>
    <section className="scenario-card viral-import"><label>平台<select aria-label="平台" defaultValue="抖音"><option>抖音</option><option>小红书</option></select></label><label>视频链接或作品地址<input defaultValue="粘贴链接，保存原作品信息……" aria-label="样本链接"/></label><button className="scenario-soft-button">上传逐字稿</button><button className="scenario-primary">导入并拆解</button></section>
    <div className="filter-row">{["全部样本 128","抖音 76","小红书 52","有逐字稿 96","已完成拆解 74","认知成长","女性成长","自我提升"].map((x,i)=><button className={i===0?"active":""} key={x}>{x}</button>)}</div>
    <div className="scenario-split viral-split"><section className="scenario-card"><SectionTitle icon="▤" title="爆款样本库" subtitle="保存原链接、数据、逐字稿与结构分析" action="按播放排序"/><div className="viral-list">{viralSamples.map((x,i)=><div className={i===0?"active":""} key={x[0]}><strong>{x[0]}</strong><small>{i===0?"认知成长 · 92秒 · 有逐字稿":"自我提升 · 有逐字稿"}</small><span>{x[1]}</span><b>{x[2]}</b><StatusPill>{x[3]}</StatusPill></div>)}</div></section><aside className="scenario-card sample-detail"><SectionTitle icon="♞" title="样本拆解" subtitle="只提取可复用机制，不复用原句" action="已分析"/><h2>越努力越迷茫的人，往往忽略了这一步</h2><p>反常识认知型口播，通过“努力却没有结果”的矛盾切入，再提供一个判断标准。</p><div className="sample-stats"><span>播放<strong>186万</strong></span><span>点赞<strong>12.8万</strong></span><span>时长<strong>92秒</strong></span></div><h3>结构指纹</h3><div className="fingerprint">{["反常识矛盾","熟悉生活场景","解释错误归因","给出判断动作"].map((x,i)=><span key={x}><small>0{i+1} · {i===0?"3秒":i===1?"20秒":i===2?"42秒":"27秒"}</small><strong>{x}</strong></span>)}</div><blockquote>逐字稿摘要：开头先制造“努力本应带来结果，却让人更迷茫”的矛盾；中段用忙碌场景建立代入；最后把问题落到“先确认问题，再增加行动”。</blockquote></aside></div>
    <section className="scenario-card"><SectionTitle icon="⌘" title="拿选题匹配爆款" subtitle="先筛选最相关样本，再比较结构与差异化空间" action="匹配3条"/><div className="match-input">当前选题：越努力，为什么反而越容易失去方向？<button>重新匹配</button></div><div className="match-grid">{["样本A · 反常识认知型","样本B · 个人经历型","样本C · 方法解决型"].map((x,i)=><div key={x}><span>{x}</span><strong>{viralSamples[i][0]}</strong><p>{i===0?"矛盾钩子 → 生活场景 → 错误归因 → 判断标准":i===1?"失败经历 → 情绪低点 → 认知转折 → 新选择":"痛点提问 → 常见错误 → 三个问题 → 立即行动"}</p></div>)}</div></section>
  </>;
}

function WritingRoom() {
  return <>
    <section className="scenario-card writing-banner"><div><strong>认知重建百日计划 #45 · 越努力，为什么反而越容易失去方向？</strong><small>来自选题库 · 写作中 · 已自动保存于14:26</small></div><button className="scenario-soft-button">预览口播稿</button><button className="scenario-primary">完成并送入生产</button></section>
    <div className="writing-layout"><aside className="scenario-card outline"><SectionTitle icon="☷" title="内容结构" subtitle="点击定位到对应段落"/>{["开头钩子","具体场景","核心观点","解释机制","行动建议","结尾收束"].map((x,i)=><button className={i===0?"active":""} key={x}><span>{i+1}</span>{x}</button>)}<div className="outline-progress"><span>结构完成度 <b>4 / 6</b></span><div><i/></div></div></aside><article className="scenario-card editor-paper"><div className="editor-toolbar">B　H　“ ”　☷　🔗 <small>母稿 · 自动保存开启</small></div><h1>越努力，为什么反而越容易失去方向？</h1>{[["开头钩子","你有没有发现，有时候你越努力，反而越容易觉得自己走错了方向？不是因为你不够自律，而是因为你可能把“努力”放在了“确认问题”之前。"],["具体场景","我们很容易在迷茫的时候给自己安排更多事情：看更多书、学更多课程、列更长的计划。每天都很忙，可一停下来，还是不知道这些事情究竟要把自己带到哪里。"],["核心观点","方向没有被确认时，增加努力只会放大消耗。真正有效的行动，不是先问“我今天还能做多少”，而是先问“我现在真正想解决的是什么问题”。"],["解释机制","当问题模糊时，大脑会把所有可能有用的事情都当成任务。于是注意力不断切换，完成感很低，却持续消耗精力。"],["行动建议","在这里写下观众可以立刻执行的一个动作……"],["结尾收束","在这里完成观点回扣与结尾……"]].map(([h,p])=><section key={h}><span>{h}</span><p>{p}</p></section>)}</article><aside className="writing-side"><section className="scenario-card"><SectionTitle icon="⌕" title="关联素材" subtitle="从原始笔记中引用"/><Insight label="日记" text="7月27日日记 · 关于方向与努力的反思片段"/><Insight label="观点卡片" text="努力的方向 · 解决问题才是真正行动"/><Insight label="方法卡片" text="把问题写具体 · 从模糊焦虑落到可执行问题"/></section><section className="scenario-card"><SectionTitle icon="✣" title="Codex协作" subtitle="需要时再调用分析"/><button className="assist-button">检查逻辑跳跃　→</button><button className="assist-button">改得更像口语　→</button><button className="assist-button">生成3个开头　→</button><button className="assist-button">找出重复表达　→</button></section><section className="scenario-card"><SectionTitle icon="↗" title="稿件状态" subtitle="用于口播预估"/><div className="draft-stats"><span>字数<b>386</b></span><span>时长<b>1′32″</b></span><span>结构<b>4/6</b></span><span>版本<b>V3</b></span></div></section></aside></div>
  </>;
}

function ContentLibrary() {
  const [selected, setSelected] = useState(0);
  return <><section className="scenario-metrics four"><Metric label="全部内容" value="67" note="包含选题、稿件和已发布作品" tone="blue"/><Metric label="等待写作" value="12" note="最近7天新增6条" tone="peach"/><Metric label="写作中" value="3" note="其中1篇超过7天未更新" tone="rose"/><Metric label="已完稿" value="44" note="5篇仍需补发另一个平台"/></section><section className="scenario-card library-toolbar"><input aria-label="搜索内容" placeholder="⌕ 搜索标题、系列或内容编号"/><button>全部状态</button><button>全部系列</button><button>平台状态</button><span>视图　<b>☷ 列表</b>　▥ 阶段</span></section><div className="library-layout"><section className="scenario-card"><SectionTitle icon="▥" title="全部内容" subtitle="创作状态与平台发布状态分开记录" action="按最近更新排序"/><div className="content-table">{creatorContent.map((row,i)=><button className={i===selected?"active":""} onClick={()=>setSelected(i)} key={row[0]}><span><strong>{row[1]}</strong><small>{row[0]} · 认知重建百日计划</small></span><span>{row[2]}</span><span>{row[3]}</span><span>{row[4]}</span><span>{row[5]}</span></button>)}</div></section><aside className="scenario-card content-detail"><StatusPill>{creatorContent[selected][0]}</StatusPill><h2>{creatorContent[selected][1]}</h2><p>认知重建百日计划 · 第44期</p><hr/><dl><div><dt>创作状态</dt><dd>{creatorContent[selected][2]}</dd></div><div><dt>最近修改</dt><dd>2026-07-19</dd></div><div><dt>正文长度</dt><dd>1,286字</dd></div><div><dt>所属系列</dt><dd>认知重建</dd></div></dl><h3>Obsidian 来源</h3><div className="source-path">▤　01-稿件库/已发布/2026-W29-05｜{creatorContent[selected][1]}.md</div><button className="scenario-wide-button">在 Obsidian 中打开</button><h3>平台发布</h3><dl><div><dt>抖音</dt><dd>已发布 · 第44期</dd></div><div><dt>小红书</dt><dd>已发布 · 图文</dd></div></dl><div className="snapshot-grid"><span><b>2,860</b><small>播放</small></span><span><b>186</b><small>点赞</small></span><span><b>74</b><small>收藏</small></span></div></aside></div></>;
}

function PublishingCenter() {
  const days = Array.from({length:35},(_,i)=>i<2?29+i:i-1>31?i-33:i-1);
  return <><section className="scenario-metrics four"><Metric label="本月抖音发布" value="6条" note="最近一次：7月24日"/><Metric label="本月小红书发布" value="5篇" note="最近一次：7月26日" tone="rose"/><Metric label="本月发布天数" value="9天" note="两个平台合并去重" tone="blue"/><Metric label="明确计划待发布" value="3条" note="只统计主动安排的版本" tone="peach"/></section><section className="scenario-card filter-line"><div><button className="active">2026年7月</button><button>全部平台</button><button>全部系列</button><button>全部状态</button></div><span>平台版本独立记录 · 同源内容只做关联，不要求同步发布</span></section><div className="scenario-dashboard-grid publish-grid"><div><section className="scenario-card"><SectionTitle icon="▦" title="7月发布日历" subtitle="平台做成小标签；标题过长自动省略"/><div className="calendar-week">{["一","二","三","四","五","六","日"].map(x=><span key={x}>{x}</span>)}</div><div className="calendar-grid">{days.map((d,i)=><div className={i===19?"selected":""} key={i}><small>{d}</small>{[2,5,8,11,15,18,20,23,25].includes(i)&&<p><StatusPill tone={i%2?"rose":"sage"}>{i%2?"红":"抖"}</StatusPill> #{37+i} {i%2?"停止内耗…":"方向与努力…"}</p>}</div>)}</div></section><section className="scenario-card"><SectionTitle icon="☷" title="最近发布记录" subtitle="每个平台版本单独一行，保留同源关系" action="按发布时间倒序"/><ScenarioTable headers={["平台","平台标题","内容关系","发布时间","数据状态","记录状态"]} rows={releaseRows.map(r=><>{r.map((c,i)=><span key={i}>{i===0?<StatusPill tone={c==="抖音"?"sage":"rose"}>{c}</StatusPill>:c}</span>)}</>)}/></section></div><aside><section className="scenario-card"><SectionTitle icon="◴" title="已明确的待发布计划" subtitle="没有主动安排的平台，不会自动列入" action="3条"/><Numbered items={["抖音 #46 先做起来，方向才会出现","小红书 做得越多，方向反而越清晰","小红书 恢复行动力的三个小练习"]}/><button className="scenario-wide-button">管理发布计划</button></section><section className="scenario-card"><SectionTitle icon="〽" title="最近4周平台节奏" subtitle="分平台看，不合并成‘同步率’"/><div className="platform-rhythm"><span>抖音</span>{[3,2,2,1].map((x,i)=><b key={i}>{x}</b>)}<span>小红书</span>{[1,2,1,2].map((x,i)=><b className="rose" key={i}>{x}</b>)}</div></section><section className="scenario-card"><SectionTitle icon="☷" title="记录原则" subtitle="平台差异保留下来，数据仍保持轻量"/><Numbered items={["抖音与小红书分别记录标题、发布日期与链接。","同一选题可以关联为同源，但不要求同时发布。","只有明确创建的发布计划，才会出现待发布提醒。","播放与互动数据统一在每周数据中心批量导入。"]}/></section></aside></div></>;
}

function DataCenter() {
  return <><section className="scenario-card filter-line"><div><button className="active">7月20日—7月26日</button><button>全部平台</button><button>本周发布内容</button></div><span>最近导入：7月28日 21:10 · 已写入 Obsidian 数据快照</span></section><section className="scenario-metrics four"><Metric label="本周发布" value="抖 2 · 红 2" note="抖比上周−1 · 红比上周＋1"/><Metric label="播放 / 阅读" value="12.8k / 6.4k" note="分别较上周＋18% / ＋32%" tone="blue"/><Metric label="互动总量" value="686 / 423" note="互动率5.4% / 6.6%" tone="peach"/><Metric label="净增粉丝" value="＋52 / ＋24" note="当前抖音粉丝1,004" tone="rose"/></section><div className="scenario-dashboard-grid data-grid"><div><section className="scenario-card"><SectionTitle icon="↗" title="最近6周表现趋势" subtitle="两个平台使用各自的指标与刻度，不做错误横向比较" action="播放 / 阅读量"/><Trend title="抖音播放量" value="12.8k" tone="sage" points={[18,45,31,61,78,66]}/><Trend title="小红书阅读量" value="6.4k" tone="rose" points={[14,29,42,51,77,65]}/></section><section className="scenario-card"><SectionTitle icon="☷" title="本周内容表现" subtitle="按平台版本分别记录，避免把同源内容误合并" action="查看全部内容"/><ScenarioTable headers={["平台","内容","发布日期","播放/阅读","赞","评","藏","涨粉","表现"]} rows={releaseRows.slice(0,4).map((r,i)=><><span><StatusPill tone={r[0]==="抖音"?"sage":"rose"}>{r[0]}</StatusPill></span><span>{r[1]}</span><span>{r[2]}</span><span>{["8,620","4,180","2,220","4,180"][i]}</span><span>{[426,238,126,192][i]}</span><span>{[38,21,17,30][i]}</span><span>{[92,156,83,41][i]}</span><span>+{[31,18,6,21][i]}</span><span>{["播放最高","收藏最高","互动稳定","涨粉较好"][i]}</span></>)}/></section></div><aside><section className="scenario-card"><SectionTitle icon="♙" title="本周亮点" subtitle="只提炼最值得继续观察的信号"/><Numbered items={["“选题越多越写不出”成为本周最强主题","小红书的收藏意图明显高于评论意图","#44 的抖音涨粉效率优于播放排名"]}/></section><section className="scenario-card"><SectionTitle icon="◫" title="数据完整度" subtitle="Codex 导入后核对，再写入正式快照" action="11 / 12"/><Numbered items={["已自动匹配11条平台记录","1条记录需要你确认","没有覆盖历史数据"]}/><button className="scenario-wide-button">处理待确认记录</button></section><section className="scenario-card"><SectionTitle icon="↶" title="最近导入" subtitle="原始文件保留，方便回查"/><Insight label="抖" text="抖音数据截图 · 6张 · 已识别并匹配"/><Insight label="红" text="小红书数据表 · 1份 · 1条待确认"/><Insight label="归档" text="本周数据快照已归档：Data/Snapshots/2026-W31"/></section></aside></div></>;
}

function WeeklyReview() {
  return <><section className="scenario-card filter-line"><div><button className="active">2026年第31周</button><button>上一周</button><button>下一周</button></div><span>分析区间：7月20日—7月26日 · 数据完整度 11 / 12</span></section><div className="scenario-dashboard-grid review-grid"><div><section className="scenario-card conclusion"><SectionTitle icon="〃" title="本周核心结论" subtitle="先看结论，再决定是否深入证据" action="置信度：较高"/><blockquote>本周最值得继续投入的是<span>“执行力障碍”</span>主题。抖音更容易带来关注，小红书更容易产生收藏；下一周不必增加选题数量，而应围绕同一问题做平台差异化表达。</blockquote><div className="evidence-list"><p><b>数据证据</b> ST-021 同源内容在两个平台均高于各自近4周平均表现</p><p><b>行为证据</b> 抖音版本涨粉＋31，小红书版本收藏156，受众反应方向不同</p><p><b>限制条件</b> 本周样本只有4条，结论适合继续验证，不宜直接固化为长期策略</p></div></section><section className="scenario-card"><SectionTitle icon="↗" title="分平台拆解" subtitle="同一个选题，在两个平台回答不同的问题"/><div className="platform-analysis"><div><h3>抖音 <small>本周涨粉＋52</small></h3><b>有效的地方</b><p>“痛点＋反常识结论”的开头更容易带来停留；执行力主题的关注转化优于单纯播放排名。</p><b>下周假设</b><p>如果开头直接指出“你不是懒，而是在意结果”，完播与关注转化可能同时提高。</p></div><div><h3>小红书 <small>本周收藏239</small></h3><b>有效的地方</b><p>问题型标题更容易被点击；带有步骤和方法的正文，收藏明显高于情绪表达型内容。</p><b>下周假设</b><p>将同一主题改写成“原因＋3个练习”的图文结构，可能继续提高收藏率。</p></div></div></section><section className="scenario-card"><SectionTitle icon="▦" title="主题信号" subtitle="不是给内容打分，而是判断值得继续、观察还是暂停"/><ScenarioTable headers={["主题","抖音信号","小红书信号","判断","下周处理"]} rows={[["执行力障碍","涨粉较强","收藏较强","双平台均有信号","继续做2条"],["自我解释","播放一般","互动待看","样本不足","保留1条测试"],["坚持与中断","完播偏低","收藏稳定","平台差异明显","暂只做小红书"]].map(r=><>{r.map((c,i)=><span key={i}>{i===1||i===2?<StatusPill>{c}</StatusPill>:c}</span>)}</>)}/></section></div><aside><section className="scenario-card"><SectionTitle icon="⚑" title="下周内容决策" subtitle="把分析压缩成少量明确选择"/><Numbered items={["围绕‘执行力障碍’继续做2个角度","抖音开头从解释改为直接抛冲突","小红书增加一篇‘3个练习’清单型内容"]}/></section><section className="scenario-card"><SectionTitle icon="☷" title="下周行动" subtitle="确认后同步到内容库与今日任务"/><Numbered items={["确定‘执行力障碍’系列的2个新选题","为抖音准备2种不同开头","完成1篇小红书方法清单"]}/><button className="scenario-primary scenario-wide-button">确认并加入下周计划</button></section><section className="scenario-card"><SectionTitle icon="▤" title="分析依据" subtitle="所有结论都能回到原始数据"/><div className="analysis-facts"><span>数据快照<b>2026-W31</b></span><span>平台记录<b>11条已匹配</b></span><span>对比周期<b>最近4周</b></span><span>待确认<b>1条未纳入结论</b></span></div></section></aside></div></>;
}

function ExamWorkspace({ project }: { project: ScenarioProject }) {
  const [tab, setTab] = useState<(typeof examTabs)[number]>("战况总览");
  const header: Record<(typeof examTabs)[number], [string,string,string]> = {
    战况总览:["上岸作战室","不追赶旧计划，从真实状态重新建立连续性","▷ 开始今日训练"], 阶段计划:["阶段计划","计划从第一次真实行动开始，而不是从一张过期日历开始","生成恢复周期"], 今日训练:["今日训练","完成、记录、写回，一次训练形成完整闭环","开始训练"], 模块地图:["模块地图","按模块记录课程、题量、正确率和真实卡点","记录模块进展"], 错题中心:["错题中心","保存真正需要再次判断的错误，而不是堆积题目","＋ 新增错题"], 模考复盘:["模考复盘","把得分拆成时间、顺序、模块和决策问题","＋ 记录模考"]
  };
  const [title,subtitle,action]=header[tab];
  return <div className="page scenario-page"><ScenarioHeader project={project} title={title} subtitle={subtitle} action={action} syncLabel="Obsidian 数据待更新" tabs={examTabs} activeTab={tab} onTab={(next)=>setTab(next as typeof tab)}/>{tab==="战况总览"&&<ExamOverview/>}{tab==="阶段计划"&&<ExamPlan/>}{tab==="今日训练"&&<ExamTraining/>}{tab==="模块地图"&&<ExamModules/>}{tab==="错题中心"&&<MistakeCenter/>}{tab==="模考复盘"&&<MockReview/>}</div>;
}

function ExamOverview() {
  return <><section className="scenario-metrics four"><Metric label="目标考试" value="2027 广东省考" note="考试日期等待官方公布"/><Metric label="当前阶段" value="Phase 0" note="恢复周期尚未实际启动" tone="peach"/><Metric label="当前主攻" value="资料分析" note="完成后进入判断推理" tone="rose"/><Metric label="真实基线" value="待建立" note="暂无有效正确率与用时记录" tone="blue"/></section><div className="scenario-dashboard-grid exam-grid"><div><section className="scenario-card exam-status"><StatusPill>状态：待启动</StatusPill><small>当前作战状态</small><h2>等待重新启动，而不是继续追赶旧进度</h2><p>恢复周基本没有执行，因此暂不进入六周基础重建。下一步只需要完成一次真实学习记录，让系统获得第一个可用基线，再决定后续负荷。</p><footer>进入 Phase 1 的门槛仍保留：学习≥5天、累计≥12小时、资料分析≥60题、完成2次诊断。</footer></section><section className="scenario-card"><SectionTitle icon="⌘" title="备考阶段路线" subtitle="恢复连续性后，再逐步增加强度" action="当前停留在第1步"/><div className="stage-route">{[["恢复启动","建立连续性与真实基线"],["一轮基础","资料·判断·数量优先重建"],["二轮专项","模块刷题正确率80%"],["三轮限时","90分钟稳定手感"],["冲刺调整","错题·热点·政治·作息"]].map((x,i)=><div className={i===0?"active":""} key={x[0]}><i/><strong>{x[0]}</strong><small>{x[1]}</small></div>)}</div></section><section className="scenario-card"><SectionTitle icon="◫" title="模块进度" subtitle="图形推理归入判断推理，不单独作为一级模块" action="进入模块地图"/><div className="module-progress">{[["资料分析","课程 1 / 36 · 当前主攻",8],["判断推理","课程 1 / 46 · 高优先级",5],["数量关系","课程 0 / 25 · 待启动",1],["其他行测模块","后续逐步加入",1],["申论","并行轻量训练 · 尚未形成记录",1]].map(x=><div key={x[0] as string}><span><strong>{x[0]}</strong><small>{x[1]}</small></span><div><i style={{width:`${x[2]}%`}}/></div><div className="tag-row"><b>诊断题 0</b><b>正确率待建立</b></div></div>)}</div></section></div><aside><section className="scenario-card"><SectionTitle icon="▷" title="今天重新开始" subtitle="今天的目标不是补进度，而是留下第一条记录"/><div className="training-levels"><button>标准版<small>3小时</small></button><button>忙碌版<small>90分钟</small></button><button className="active">保底版<small>30分钟</small></button></div><Numbered items={["完成资料分析5道题","深度复盘其中1道","记录5个字段"]}/><button className="scenario-primary scenario-wide-button">开始30分钟训练</button></section><section className="scenario-card"><SectionTitle icon="♢" title="恢复阶段门槛" subtitle="达到后才进入六周基础重建"/><ProgressRows rows={[["学习天数","0 / 5天",0],["累计学时","0 / 12h",0],["资料题量","0 / 60题",0],["诊断测试","0 / 2次",0]]}/><div className="weekday-row">{["一","二","三","四","五","六","日"].map(x=><span key={x}>{x}</span>)}</div></section><section className="scenario-card"><SectionTitle icon="△" title="数据待补录" subtitle="这些空缺会影响后续自动安排" action="3项"/><Numbered items={["恢复周复盘尚未填写","正确率与用时基线为空","新恢复周期尚未生成"]}/></section></aside></div></>;
}

function ExamPlan() {
  return <><section className="scenario-card plan-banner"><div><small>当前计划状态</small><h2>启动日尚未确定 · 等待第一条真实训练记录</h2><p>第一次完成训练后，该日期自动记为 D1；系统据此生成7天恢复周期。只有恢复门槛达成，后续六周基础重建才会获得具体日期。</p></div><button className="scenario-primary">先完成一次30分钟训练</button></section><div className="scenario-dashboard-grid plan-grid"><div><section className="scenario-card"><SectionTitle icon="⚑" title="完整备考路线" subtitle="每个阶段有明确的进入条件与完成标志" action="当前：恢复启动"/><div className="phase-cards">{[["PHASE 0","恢复启动","D1—D7","连续5天 · 12小时\n资料60题 · 诊断2次"],["PHASE 1","基础重建","6周滚动","资料 → 判断 → 数量\n不计时正确率达标"],["PHASE 2","专项训练","日期待定","各模块稳定刷题\n不计时正确率80%"],["PHASE 3","限时模考","日期待定","行测90分钟\n形成稳定做题手感"],["FINAL","冲刺调整","考前阶段","错题 · 热点 · 政治\n作息与心态保持"]].map((x,i)=><div className={i===0?"active":""} key={x[0]}><small>{x[0]}</small><strong>{x[1]}</strong><span>{x[2]}</span><p>{x[3]}</p></div>)}</div></section><section className="scenario-card"><SectionTitle icon="▦" title="Phase 1 · 六周基础重建" subtitle="不提前排每天；每周只确定一个主模块与少量保温任务" action="未解锁"/><div className="week-cards">{[["W1","资料分析","建立题型识别与计算基础"],["W2","资料分析","20题逐步压缩至30分钟"],["W3","判断推理","图形推理作为子模块穿插"],["W4","判断推理","加强弱势高频题型"],["W5","数量关系","优先掌握高收益题型"],["W6","数量＋数字推理","形成模块小测"]].map(x=><div key={x[0]}><small>{x[0]}　待定</small><strong>{x[1]}</strong><p>{x[2]}</p><footer>保温：申论小题 1次</footer></div>)}</div></section><section className="scenario-card"><SectionTitle icon="▱" title="后续模块与申论并行线" subtitle="前三个高收益模块稳定后再加入，避免同时铺开"/><ScenarioTable headers={["内容","加入时机","第一阶段安排","进入条件"]} rows={[["言语理解","Phase 1 后段或下一周期","专项基础＋15题小测","前三模块节奏稳定"],["政治理论","平时轻量，考前强化","每周少量关注广东时政","不挤占主模块时间"],["科学推理","判断推理稳定后","受力、浮力、电路等重点","主线完成度≥80%"],["常识判断","后期集中","广东时政＋基础法律","高收益模块已达标"],["申论","全程并行","每周1次小题，之后增至2次","从轻量接触开始"]].map(r=><>{r.map(c=><span key={c}>{c}</span>)}</>)}/></section></div><aside><section className="scenario-card"><SectionTitle icon="♢" title="Phase 0 解锁条件" subtitle="满足后才为后续六周填入具体日期" action="0 / 4"/><Numbered items={["学习至少5天","累计至少12小时","资料分析至少60题","完成2次20题诊断"]}/></section><section className="scenario-card"><SectionTitle icon="☷" title="计划运行规则" subtitle="计划适应生活，而不是越积越多"/><Numbered items={["每天只安排一个主模块","未完成任务不自动滚入次日","每周根据真实数据滚动计划"]}/></section><section className="scenario-card"><SectionTitle icon="◴" title="每日执行档位" subtitle="三档都算执行，不因状态差而整天放弃"/><div className="training-levels"><button>标准版<small>3小时</small></button><button>忙碌版<small>90分钟</small></button><button>保底版<small>30分钟</small></button></div></section><section className="scenario-card"><SectionTitle icon="↶" title="计划调整记录" subtitle="保留历史，但不继续执行过期日程"/><Insight label="7/29" text="确认恢复周基本未执行 · 阶段保持 Phase 0"/><Insight label="7/18" text="制定重启计划 · 调整为一次一个主模块"/><Insight label="7/07" text="九周日程表转为历史基线"/></section></aside></div></>;
}

function ExamTraining() {
  const [level,setLevel]=useState("保底版"); const [done,setDone]=useState<number[]>([]);
  return <><section className="scenario-card training-banner"><div><small>2026年7月29日 · 第一次恢复训练</small><h2>今天的唯一结果：留下第一条真实备考记录</h2><p>不补旧任务，不追赶课程。完成资料分析5题并复盘1道，就算今天成功。</p></div><div className="tag-row"><span>主模块：资料分析</span><span>{level}：{level==="标准版"?"3小时":level==="忙碌版"?"90分钟":"30分钟"}</span></div></section><div className="scenario-dashboard-grid training-grid"><div><section className="scenario-card timer-card"><SectionTitle icon="◴" title="本次训练计时" subtitle="未开始 · 完成后自动记录实际时长"/><strong>30:00</strong><button className="scenario-primary">开始</button><button className="scenario-soft-button">重置</button><div className="timer-parts"><span>5分钟 · 准备</span><span>15分钟 · 做题</span><span>10分钟 · 复盘记录</span></div></section><section className="scenario-card"><SectionTitle icon="☷" title="训练流程" subtitle="按顺序单线程完成，不同时打开其他模块" action={`${done.length} / 3`}/><div className="training-steps">{[["打开资料分析题目并完成5道","先不计时，独立完成；不会的题先标记，不立即看答案。","15分钟"],["选择其中1道进行深度复盘","写清题型识别、错误原因、正确方法，以及下一次如何避免。","10分钟"],["完成本次训练记录","填写时长、题量、正确数和最大卡点，系统自动计算正确率。","5分钟"]].map((x,i)=><button className={done.includes(i)?"done":""} onClick={()=>setDone(d=>d.includes(i)?d.filter(n=>n!==i):[...d,i])} key={x[0]}><span>{done.includes(i)?"✓":i+1}</span><div><strong>{x[0]}</strong><small>{x[1]}</small></div><b>{x[2]}</b></button>)}</div></section><section className="scenario-card"><SectionTitle icon="▤" title="训练结果记录" subtitle="只填必要数据，其余字段自动计算" action="尚未填写"/><div className="training-form"><label>实际学习时长<input placeholder="计时器结束后自动填写"/></label><label>学习内容<input defaultValue="资料分析 · 恢复训练"/></label><label>完成题量<input placeholder="例如 5"/></label><label>正确数量<input placeholder="例如 3"/></label><label className="wide">最大卡点<textarea placeholder="用一句话描述：卡在哪里，为什么会卡？"/></label></div><div className="record-summary">正确率：填写后自动计算　·　训练档位：{level}　·　复盘错题：1道</div></section></div><aside><section className="scenario-card"><SectionTitle icon="◇" title="选择今天的档位" subtitle="按真实可用时间选择，三档都算完成"/><div className="training-levels">{[["标准版","3小时"],["忙碌版","90分钟"],["保底版","30分钟"]].map(x=><button className={level===x[0]?"active":""} onClick={()=>setLevel(x[0])} key={x[0]}>{x[0]}<small>{x[1]}</small></button>)}</div></section><section className="scenario-card"><SectionTitle icon="↗" title="完成后自动写回" subtitle="点击一次完成，不再重复整理记录"/><Numbered items={["新增备考日志","更新恢复阶段进度","保存典型错题","将今天记为 D1"]}/><button className="scenario-primary scenario-wide-button">完成训练并保存</button></section><section className="scenario-card gentle"><SectionTitle icon="♡" title="如果还是很难开始" subtitle="继续缩小，不把一天判定为失败"/><p>切换成「5分钟启动」：只做1道资料分析题，并说出自己卡在哪里。完成后仍会留下记录，但不会计入60题目标中的完整训练。</p><button className="scenario-soft-button">切换为5分钟启动</button></section><section className="scenario-card"><SectionTitle icon="✓" title="今日完成标准" subtitle="满足这三项即可结束，不临时加任务"/><div className="tag-row"><span>完成5道题</span><span>深度复盘1道</span><span>保存训练记录</span></div></section></aside></div></>;
}

function ExamModules() {
  const modules=[["资料分析","当前主攻","课程1/36","诊断题0/20","正确率待建立",8],["判断推理","高优先级","课程1/46","图形推理已入门","正确率待建立",5],["数量关系","待启动","课程0/25","数学运算未启动","数字推理待启动",1],["言语理解","后续加入","课程待确认","片段阅读待测","逻辑填空待测",0],["申论","轻量并行","归纳概括","综合分析","提出对策",2]]; return <><section className="scenario-card filter-line"><div><button className="active">全部模块</button><button>当前主攻</button><button>高优先级</button><button>待启动</button></div><span>图形推理归入判断推理，不单独作为一级模块</span></section><div className="module-map-grid">{modules.map((m,i)=><section className="scenario-card" key={m[0] as string}><SectionTitle icon={["▥","◇","#","A","✎"][i]} title={m[0] as string} subtitle={m[1] as string} action={m[2] as string}/><div className="big-module-progress"><i style={{width:`${m[5]}%`}}/></div><div className="module-facts"><span>{m[3]}</span><span>{m[4]}</span><span>最近训练：{i===0?"待建立":"暂无记录"}</span></div><button className="scenario-wide-button">查看模块详情</button></section>)}</div><section className="scenario-card"><SectionTitle icon="↗" title="模块之间的进入关系" subtitle="先建立主攻模块的真实基线，再逐步增加并行内容"/><div className="module-route"><span>资料分析<small>恢复启动主攻</small></span><b>→</b><span>判断推理<small>资料节奏稳定后</small></span><b>→</b><span>数量关系<small>前两模块形成基线后</small></span><b>→</b><span>限时整合<small>专项正确率达标后</small></span></div></section></>;
}

function MistakeCenter() {
  const mistakes=[["资料分析","增长率比较","忽略基期量差异","重新写出比较式","待复习"],["判断推理","位置规律","只观察元素数量","先判断移动方向与步长","已掌握"],["资料分析","两期比重","公式顺序记反","用现期比重和增长率判断","待复习"],["数量关系","工程问题","没有统一工作量","先设总量为最小公倍数","新记录"]]; return <><section className="scenario-metrics four"><Metric label="错题总数" value="4题" note="只保存有复习价值的错误"/><Metric label="待复习" value="2题" note="进入最近一次复习队列" tone="peach"/><Metric label="本周新增" value="1题" note="来自第一次训练示例" tone="rose"/><Metric label="已掌握" value="1题" note="经过两次独立复现" tone="blue"/></section><div className="scenario-split"><section className="scenario-card"><SectionTitle icon="☷" title="错题队列" subtitle="按复习价值排序，不按录入数量制造压力" action="全部模块"/><ScenarioTable headers={["模块","题型","错误原因","正确动作","状态"]} rows={mistakes.map(r=><>{r.map((c,i)=><span key={i}>{i===4?<StatusPill tone={c==="已掌握"?"sage":"peach"}>{c}</StatusPill>:c}</span>)}</>)}/></section><aside className="scenario-card mistake-detail"><StatusPill tone="peach">待复习</StatusPill><h2>增长率比较：忽略基期量差异</h2><p>资料分析 · 第一次恢复训练</p><hr/><small>当时怎么错的</small><p>直接比较增长量，没有先判断两个对象的基期量和增长率关系。</p><small>正确判断路径</small><strong>先写出增长量比较式，再判断基期量与增长率哪个因素占主导。</strong><small>下次看到什么信号要停下来？</small><p>题目出现“增长最多/最少”且选项基期差异明显时，不能只比较增长率。</p><button className="scenario-primary scenario-wide-button">开始一次独立复现</button></aside></div></>;
}

function MockReview() {
  return <><section className="scenario-card plan-banner"><div><small>模考状态</small><h2>当前阶段尚未进入限时模考</h2><p>恢复阶段先建立资料分析的正确率与用时基线。这里保留模考复盘结构，不用演示成绩冒充真实结果。</p></div><StatusPill>Phase 3 解锁</StatusPill></section><section className="scenario-metrics four"><Metric label="有效模考" value="0次" note="暂无真实模考记录"/><Metric label="目标时长" value="90分钟" note="进入 Phase 3 后使用" tone="peach"/><Metric label="当前基线" value="待建立" note="不生成虚假总分" tone="blue"/><Metric label="下一步" value="完成恢复阶段" note="先达到 Phase 0 四项门槛" tone="rose"/></section><div className="scenario-split"><section className="scenario-card"><SectionTitle icon="▦" title="模考记录" subtitle="完成真实模考后，按时间倒序显示"/><div className="empty-scenario"><span>◎</span><h3>还没有有效模考记录</h3><p>进入 Phase 3 后，第一次90分钟限时训练会出现在这里。</p></div></section><aside className="scenario-card"><SectionTitle icon="☷" title="复盘结构" subtitle="未来每次模考都回答相同的关键问题"/><Numbered items={["总分与各模块得分是否来自真实记录","时间分配在哪里出现拥堵","做题顺序是否放大了焦虑或失误","哪些错题属于知识、识别、计算或决策问题","下一次只改变哪一项策略"]}/></aside></div></>;
}

function ScenarioTable({ headers, rows }: { headers: string[]; rows: React.ReactNode[] }) {
  return <div className="scenario-table" style={{"--columns":headers.length} as React.CSSProperties}><div className="scenario-table-head">{headers.map(h=><span key={h}>{h}</span>)}</div>{rows.map((row,i)=><div className="scenario-table-row" key={i}>{row}</div>)}</div>;
}

function Insight({ label, text }: { label: string; text: string }) { return <div className="scenario-insight"><small>{label}</small><p>{text}</p></div>; }
function Numbered({ items }: { items: string[] }) { return <div className="scenario-numbered">{items.map((item,i)=><div key={item}><span>{String(i+1).padStart(2,"0")}</span><p>{item}</p></div>)}</div>; }
function ProgressRows({ rows }: { rows: Array<[string,string,number]> }) { return <div className="scenario-progress-rows">{rows.map(([label,value,n])=><div key={label}><span>{label}</span><div><i style={{width:`${n}%`}}/></div><b>{value}</b></div>)}</div>; }
function Trend({ title, value, tone, points }: { title: string; value: string; tone: string; points: number[] }) { return <div className={`trend ${tone}`}><header><strong>{title}</strong><span>{value} <small>本周</small></span></header><div className="trend-chart">{points.map((p,i)=><i style={{height:`${p}%`}} key={i}><b/></i>)}</div><footer>{points.map((_,i)=><small key={i}>W{26+i}</small>)}</footer></div>; }
