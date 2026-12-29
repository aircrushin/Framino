// @ts-check
/**
 * Trilingual (en / zh-CN / ja) localization dictionary for all 10 verified Showcase films.
 * Keyed strictly by canonical showcase slot ID from apps/web/src/catalog/showcase.mjs.
 */

/** @typedef {'en' | 'zh-CN' | 'ja'} Locale */

/**
 * @typedef {object} ShowcaseCopyEntry
 * @property {string} title
 * @property {string} category
 * @property {string} summary
 * @property {string} productionNotes
 * @property {string} renderCostLabel
 */

/** @type {Readonly<Record<string, Record<Locale, ShowcaseCopyEntry>>>} */
export const SHOWCASE_COPY = Object.freeze({
  'framino-launch-16x9': {
    en: {
      title: 'Framino Launch Kit Overview (16:9)',
      category: 'Product Launch',
      summary: 'Six-scene widescreen product film generated natively from Framino Launch Kit v0.1 with real Studio UI capture and zero paid model calls.',
      productionNotes: 'Built with launch.mjs create and rendered locally via openfilm render (24 fps, 720 frames, H.264 yuv420p). Placeholder metric clearly marked inside scene 4.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: 'Framino Launch Kit 总览短片（16:9）',
      category: '产品发布',
      summary: '基于 Framino Launch Kit v0.1 原生生成的 6 镜头横屏产品发布短片，嵌入真实 Studio 界面截图，全程零付费模型调用。',
      productionNotes: '由 launch.mjs create 生成并通过 openfilm render 本地渲染（24 fps、720 帧、H.264 yuv420p）。第 4 镜头中的示例指标已作清晰标注。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'Framino Launch Kit 概要ムービー（16:9）',
      category: 'プロダクトローンチ',
      summary: 'Framino Launch Kit v0.1 と実際の Studio 画面キャプチャから生成した 6 シーン構成の横長紹介動画。有料モデル呼び出しゼロ。',
      productionNotes: 'launch.mjs create で生成し、openfilm render（24 fps・720 フレーム・H.264 yuv420p）でローカル書き出し。シーン 4 のサンプル指標は明示ラベル付き。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'framino-vertical-9x16': {
    en: {
      title: 'Framino Agent Workspace Cut (9:16)',
      category: 'Social Vertical',
      summary: 'Vertical 1080x1920 launch cut built from the same six-scene Launch Kit template featuring Framino Studio and live agent context.',
      productionNotes: 'Rendered from native OpenFilm motion pages in portrait 9:16 orientation via openfilm render and verified with ffprobe.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: 'Framino Agent 工作区竖屏剪辑（9:16）',
      category: '社媒竖屏',
      summary: '由同一套 6 镜头 Launch Kit 模板生成的 1080x1920 竖屏发布版本，展示 Framino Studio 与编程 Agent 协作工作流。',
      productionNotes: '由原生 OpenFilm 动效页面以 9:16 竖屏规格通过 openfilm render 本地渲染，并经 ffprobe 校验通过。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'Framino エージェント作業画面カット（9:16）',
      category: '縦型ショート',
      summary: '同じ 6 シーン Launch Kit テンプレートから出力した 1080x1920 縦長カット。Framino Studio とエージェント連携を紹介。',
      productionNotes: 'ネイティブ OpenFilm モーションページを 9:16 縦画面で openfilm render 出力し、ffprobe で検証済み。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'livedrop-product-launch': {
    en: {
      title: 'LiveDrop Launch Film',
      category: 'Product Launch',
      summary: 'Five-scene 16:9 product launch film for LiveDrop showcasing real-time QR event photo walls, zero-app browser guest uploads, and host moderation.',
      productionNotes: 'Built with Framino free Launch Kit components using verified LiveDrop product copy and real Playwright homepage capture; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p) and verified with ffprobe.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: 'LiveDrop 产品发布短片',
      category: '产品发布',
      summary: '为 LiveDrop 打造的 5 镜头 16:9 发布短片，呈现活动现场扫码实时照片墙、免装 App 浏览器直传与主办方审核能力。',
      productionNotes: '使用 Framino 免费 Launch Kit 组件、经核验的 LiveDrop 产品文案与 Playwright 实拍首页截图本地渲染（1920x1080、24 fps、H.264 yuv420p）并通过 ffprobe 校验。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'LiveDrop ローンチムービー',
      category: 'プロダクトローンチ',
      summary: 'LiveDrop のリアルタイム QR イベント写真ウォール、アプリ不要のブラウザ投稿、主催者モデレーションを紹介する 5 シーン 16:9 動画。',
      productionNotes: 'Framino 無料 Launch Kit コンポーネントと検証済み LiveDrop 文言・Playwright 実画面キャプチャで 1920x1080 24 fps ローカル出力し、ffprobe 検証済み。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'sera-product-walkthrough': {
    en: {
      title: 'Sera Interactive Walkthrough',
      category: 'Product Walkthrough',
      summary: 'Five-scene 16:9 product walkthrough for Sera covering anonymous sexual health Q&A, AI NPC conversation practice, and local STI/PrEP/PEP clinic discovery.',
      productionNotes: 'Built with Framino free Launch Kit components using verified Sera product documentation and real hero capture; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p) and verified with ffprobe.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: 'Sera 交互式产品导览',
      category: '产品导览',
      summary: '为 Sera 制作的 5 镜头 16:9 功能导览视频，涵盖匿名健康问答、AI 对话场景练习与本地 STI/PrEP/PEP 诊所检索。',
      productionNotes: '基于 Framino 免费 Launch Kit 组件、经核验的 Sera 产品文档与真实首屏截图本地渲染（1920x1080、24 fps、H.264 yuv420p）并通过 ffprobe 校验。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'Sera インタラクティブ紹介動画',
      category: 'プロダクト解説',
      summary: '匿名の性健康 Q&A、AI NPC との対話練習、地域の STI/PrEP/PEP クリニック検索を紹介する Sera の 5 シーン 16:9 解説映像。',
      productionNotes: 'Framino 無料コンポーネントと検証済み Sera ドキュメント・実ヒーロー画面で 1920x1080 24 fps ローカルレンダリングし、ffprobe 検証済み。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'promptminder-changelog-reel': {
    en: {
      title: 'PromptMinder Release Changelog',
      category: 'Changelog & Release',
      summary: 'Five-scene 16:9 monochrome release reel for PromptMinder highlighting version diffs, four-state team approval workflows, and local Agent Skill ZIP export.',
      productionNotes: 'Built with Framino free Launch Kit components using verified PromptMinder README specifications and real Retina workspace screenshot; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p).',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: 'PromptMinder 版本更新短片',
      category: '更新日志与发布',
      summary: '面向 PromptMinder 的 5 镜头 16:9 极简黑白发布短片，重点呈现版本 Diff 对比、四态团队审批流与本地 Agent Skill ZIP 导出。',
      productionNotes: '采用 Framino 免费 Launch Kit 组件、经核验的 PromptMinder README 规格说明与真实 Retina 工作区截图本地渲染（1920x1080、24 fps、H.264 yuv420p）。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'PromptMinder リリース更新リール',
      category: 'リリースノート',
      summary: 'バージョン差分、4 段階チーム承認フロー、ローカル Agent Skill ZIP 出力を強調する PromptMinder の 5 シーン 16:9 モノクロ映像。',
      productionNotes: 'Framino 無料コンポーネント、検証済み PromptMinder README 仕様、Retina 実画面キャプチャで 1920x1080 24 fps ローカル出力。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'tracegrid-agent-workflow': {
    en: {
      title: 'TraceGrid Agent Replay Launch',
      category: 'AI Workflow',
      summary: 'Original five-scene 16:9 developer tool launch film for TraceGrid (original showcase concept) demonstrating deterministic local coding-agent trace replay, patch diffs, and offline JSONL inspection.',
      productionNotes: 'Original Framino showcase concept built natively with the five free MIT Launch Kit components and an original Chromium-rendered workbench frame; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p) and verified with ffprobe.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: 'TraceGrid Agent 回放发布短片',
      category: 'AI 工作流',
      summary: '面向 TraceGrid（原创展示概念）的 5 镜头 16:9 开发者工具短片，演示编程 Agent 本地轨迹回放、补丁 Diff 与离线 JSONL 审查。',
      productionNotes: '原创 Framino 展示概念，使用 5 个免费 MIT Launch Kit 组件与 Chromium 渲染的原创工作台界面本地出片（1920x1080、24 fps、H.264 yuv420p）并经 ffprobe 校验。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'TraceGrid エージェント再生ローンチ',
      category: 'AI ワークフロー',
      summary: 'TraceGrid（オリジナル展示コンセプト）向けの 5 シーン 16:9 開発ツール映像。コーディングエージェントの軌跡再生・パッチ差分・オフライン JSONL 検査を紹介。',
      productionNotes: '無料 MIT Launch Kit 5 コンポーネントと Chromium 描画のオリジナル画面で 1920x1080 24 fps ローカル出力し、ffprobe 検証済み。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'developer-cli-launch-spot': {
    en: {
      title: 'Developer CLI Tool Launch',
      category: 'Developer Tooling',
      summary: 'Five-scene 16:9 developer launch reel demonstrating Codex and Claude Code assembling editable film.html folders via launch.mjs and openfilm render.',
      productionNotes: 'Built natively with Framino free Launch Kit components and real Studio + Agent capture (studio-agent.webp); rendered locally at 1920x1080 24 fps H.264 and verified with ffprobe.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: '开发者 CLI 工具发布短片',
      category: '开发者工具',
      summary: '5 镜头 16:9 开发者发布短片，演示 Codex 与 Claude Code 如何通过 launch.mjs 和 openfilm render 装配可编辑的 film.html 工程。',
      productionNotes: '基于 Framino 免费 Launch Kit 组件与真实 Studio + Agent 协作截图（studio-agent.webp）本地渲染为 1920x1080 24 fps H.264 并通过 ffprobe 校验。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: '開発者 CLI ツール ローンチ映像',
      category: '開発者ツール',
      summary: 'Codex と Claude Code が launch.mjs と openfilm render で編集可能な film.html フォルダを構築する流れを描く 5 シーン 16:9 動画。',
      productionNotes: 'Framino 無料コンポーネントと実 Studio + Agent キャプチャ（studio-agent.webp）で 1920x1080 24 fps H.264 ローカル出力・ffprobe 検証済み。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'mobile-vertical-onboarding': {
    en: {
      title: 'Mobile Vertical Onboarding Cut',
      category: 'Social Vertical',
      summary: 'Portrait 1080x1920 creator onboarding cut for Reels, Shorts, and X showing one brief becoming an editable dual-ratio OpenFilm cut.',
      productionNotes: 'Built natively in 9:16 portrait orientation with Framino free Launch Kit components and real Studio timeline capture; rendered locally via openfilm render and verified with ffprobe.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: '移动端竖屏新手引导剪辑',
      category: '社媒竖屏',
      summary: '面向 Reels、Shorts 与 X 的 1080x1920 竖屏创作者引导短片，展示一份简报如何同时产出横竖双画幅可编辑 OpenFilm 工程。',
      productionNotes: '使用 Framino 免费 Launch Kit 组件以原生 9:16 竖屏规格结合真实 Studio 时间线截图本地渲染，并经 ffprobe 校验通过。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: 'モバイル縦型オンボーディングカット',
      category: '縦型ショート',
      summary: 'Reels・Shorts・X 向けの 1080x1920 縦長カット。1 つの企画ブリーフから横・縦両対応の編集可能 OpenFilm 工程を作る流れを紹介。',
      productionNotes: 'Framino 無料コンポーネントと実 Studio タイムライン画面をネイティブ 9:16 で openfilm render ローカル出力・ffprobe 検証済み。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'metrics-milestone-update': {
    en: {
      title: 'Quarterly Engineering Metrics Update',
      category: 'Data & Metrics',
      summary: 'Five-scene 16:9 architecture milestone update presenting verified repository figures (30 specified components across 6 categories, 5 MIT free live modules, 5 templates).',
      productionNotes: 'Built natively with Framino free Launch Kit components using strictly verifiable repository architecture counts (zero fabricated growth figures); rendered locally at 1920x1080 24 fps H.264.',
      renderCostLabel: '$0 model API spend (native motion)',
    },
    'zh-CN': {
      title: '季度工程架构里程碑播报',
      category: '数据与指标',
      summary: '5 镜头 16:9 架构里程碑汇报短片，展示经仓库实测核验的真实指标（6 大分类 30 个规格化组件、5 个 MIT 开源在线模块、5 套模板）。',
      productionNotes: '使用 Framino 免费 Launch Kit 组件与严格可核验的仓库架构计数（零虚构增长数据）本地渲染为 1920x1080 24 fps H.264。',
      renderCostLabel: '$0 模型 API 费用（原生动效）',
    },
    ja: {
      title: '四半期エンジニアリング指標レポート',
      category: 'データ & 指標',
      summary: 'リポジトリで検証可能な構成数値（6 カテゴリ 30 コンポーネント、MIT 無料 5 種、5 テンプレート）を伝える 5 シーン 16:9 マイルストーン映像。',
      productionNotes: '架空の成長数値を一切排し、検証可能なリポジトリ実績値のみで 1920x1080 24 fps H.264 ローカルレンダリング。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブモーション）',
    },
  },
  'mixed-media-byok-commercial': {
    en: {
      title: 'Mixed-Media BYOK Workflow Demo',
      category: 'Mixed Media',
      summary: 'Native Studio + BYOK workflow demonstration showing how Framino pairs $0 local motion scenes with fail-closed, approval-gated BYOK video generation and crash-safe task ledgers.',
      productionNotes: 'Explicitly labeled native workflow demonstration rendered at $0 model API spend with real Studio workspace capture (studio-hero.webp) — no synthetic or fabricated external model clips claimed.',
      renderCostLabel: '$0 model API spend (native workflow demo)',
    },
    'zh-CN': {
      title: '混合媒体与 BYOK 工作流演示',
      category: '混合媒体',
      summary: '原生 Studio + BYOK 工作流演示短片，展示 Framino 如何把 $0 本地动效镜头与默认阻断、需经审批且防崩溃任务台账的 BYOK 生成视频相结合。',
      productionNotes: '明确标注为原生工作流演示，使用真实 Studio 工作区截图（studio-hero.webp）以 $0 模型 API 费用本地渲染，绝不冒充外部模型实拍片段。',
      renderCostLabel: '$0 模型 API 费用（原生工作流演示）',
    },
    ja: {
      title: 'ミックスメディア BYOK ワークフローデモ',
      category: 'ミックスメディア',
      summary: '$0 のローカルモーションシーンと、フェイルクローズ承認ゲート・耐障害タスク台帳を備えた BYOK 生成動画の連携を示すデモ映像。',
      productionNotes: '実 Studio 画面（studio-hero.webp）を用いたモデル課金 $0 のネイティブワークフローデモとして明記。外部モデル生成映像の詐称なし。',
      renderCostLabel: 'モデル API 課金 $0（ネイティブデモ）',
    },
  },
});
