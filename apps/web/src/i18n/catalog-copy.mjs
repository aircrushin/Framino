// @ts-check
/**
 * Trilingual (en / zh-CN / ja) localization dictionaries for:
 * - All 6 motion categories
 * - All 3 installable skill packages
 * - All 30 authoritative motion components (keyed by canonical slug)
 * - All 5 authoritative launch templates (keyed by canonical id)
 * - Parameter field descriptions and validation rule phrasing for /skills/[slug]
 */

/** @typedef {'en' | 'zh-CN' | 'ja'} Locale */

/** @type {Readonly<Record<string, Record<Locale, string>>>} */
export const CATEGORY_COPY = Object.freeze({
  typography: {
    en: 'Typography',
    'zh-CN': '排版标题',
    ja: 'タイポグラフィ',
  },
  product: {
    en: 'Product UI',
    'zh-CN': '产品界面',
    ja: 'プロダクト UI',
  },
  data: {
    en: 'Data & Metrics',
    'zh-CN': '数据与指标',
    ja: 'データ & 指標',
  },
  transitions: {
    en: 'Transitions',
    'zh-CN': '转场过渡',
    ja: 'トランジション',
  },
  branding: {
    en: 'Branding',
    'zh-CN': '品牌视觉',
    ja: 'ブランディング',
  },
  cta: {
    en: 'Call to Action',
    'zh-CN': '行动号召',
    ja: '行動喚起 (CTA)',
  },
});

/** @type {Readonly<Record<string, Record<Locale, { name: string, summary: string }>>>} */
export const SKILL_PACKAGE_COPY = Object.freeze({
  'framino-launch': {
    en: {
      name: 'Framino Launch Preview Skill',
      summary: 'Open-source preview kit with five native motion components, a 30-second six-scene template, and dry-run budget routing.',
    },
    'zh-CN': {
      name: 'Framino Launch 预览技能包',
      summary: '开源预览套件，内置 5 个原生动效组件、1 套 30 秒六镜头发布模板以及零花费路由预演工具。',
    },
    ja: {
      name: 'Framino Launch プレビュースキル',
      summary: '5 つのネイティブモーションコンポーネント、30 秒・6 シーンのテンプレート、予算ドライランルーターを備えたオープンソース版キット。',
    },
  },
  'framino-production': {
    en: {
      name: 'Framino Production Workflow Skill',
      summary: 'End-to-end idea, script, storyboard, approval-gated BYOK video generation ledger, and Studio assembly workflow.',
    },
    'zh-CN': {
      name: 'Framino 全流程制作技能包',
      summary: '覆盖创意、脚本、分镜、审批门控的 BYOK 视频生成任务台账与 Studio 工程装配的端到端工作流。',
    },
    ja: {
      name: 'Framino プロダクション制作スキル',
      summary: 'アイデア、脚本、絵コンテ、承認ゲート付き BYOK 動画生成台帳、Studio 組み立てまでを一貫制御するエンドツーエンドワークフロー。',
    },
  },
  'launch-kit': {
    en: {
      name: 'Framino Launch Kit',
      summary: 'Complete $29 one-time founder launch toolkit: 30 motion components across 6 categories, 5 complete launch templates, commercial output rights, and perpetual offline rights for your purchased version.',
    },
    'zh-CN': {
      name: 'Framino Launch Kit',
      summary: '一次性买断 $29 的完整产品发布视频套件：覆盖 6 大分类的 30 个动效组件、5 套完整发布模板、商用输出授权及所购版本永久离线使用权。',
    },
    ja: {
      name: 'Framino Launch Kit',
      summary: '$29 買い切りの完全版ローンチ動画制作キット：6 カテゴリ全 30 コンポーネント、5 つの完全テンプレート、商用利用権、購入バージョンの永続オフライン権を収録。',
    },
  },
});

/** @type {Readonly<Record<string, Record<Locale, { name: string, description: string }>>>} */
export const COMPONENT_COPY = Object.freeze({
  // 1. Typography (6)
  'title-reveal': {
    en: {
      name: 'Title Reveal',
      description: 'Editorial masked headline with architectural rule, eyebrow badge, and smooth baseline settle.',
    },
    'zh-CN': {
      name: '标题遮罩显现',
      description: '编辑杂志风格的遮罩主标题，搭配结构分割线、眉标与顺滑基线落位动效。',
    },
    ja: {
      name: 'タイトルリビール',
      description: '建築的な罫線、アイブロウラベル、滑らかなベースライン着地を備えたエディトリアル調のマスク見出し。',
    },
  },
  'kinetic-statement': {
    en: {
      name: 'Kinetic Statement',
      description: 'High-tempo word-by-word kinetic keynote statement with accent highlight sweep.',
    },
    'zh-CN': {
      name: '动态宣言标题',
      description: '快节奏逐词推进的发布会宣言排版，搭配品牌主题色高亮扫光效果。',
    },
    ja: {
      name: 'キネティックステートメント',
      description: 'アクセントカラーのハイライト掃引とともにテンポよく語単位で展開するキーノート宣言タイトル。',
    },
  },
  'split-headline': {
    en: {
      name: 'Split Headline',
      description: 'Asymmetric Swiss grid split pairing a monumental statement with a supporting thesis column.',
    },
    'zh-CN': {
      name: '瑞士网格分栏标题',
      description: '非对称瑞士网格双栏构图，将大字号核心主张与右侧辅助论述栏精准配对。',
    },
    ja: {
      name: 'スプリットヘッドライン',
      description: '存在感のある主見出しと補足コラムを非対称スイスグリッドで組み合わせた 2 カラム構成。',
    },
  },
  'editorial-quote': {
    en: {
      name: 'Editorial Quote',
      description: 'Customer or founder pull-quote with masked line reveal, attribution badge, and accent rule.',
    },
    'zh-CN': {
      name: '杂志引语卡片',
      description: '客户或创始人金句引用画面，具备逐行遮罩显现、署名徽章与主题色引线。',
    },
    ja: {
      name: 'エディトリアルクォート',
      description: 'ラインマスク表示、署名バッジ、アクセント罫線を備えた創業者・顧客の引用カード。',
    },
  },
  'chapter-opener': {
    en: {
      name: 'Chapter Opener',
      description: 'Numbered editorial chapter slate with tabular chapter index and full-bleed hairline draw.',
    },
    'zh-CN': {
      name: '章节开篇场记板',
      description: '带等宽数字编号与通栏细线绘制动画的杂志感章节转场开篇页。',
    },
    ja: {
      name: 'チャプターオープナー',
      description: '等幅番号インデックスとフルブリードのヘアライン描画を備えたエディトリアル調の章導入スレート。',
    },
  },
  'feature-headline-stack': {
    en: {
      name: 'Feature Headline Stack',
      description: 'Three-beat sequential statement stack with active-line spotlight focus and vertical accent rail.',
    },
    'zh-CN': {
      name: '三段节奏主张堆叠',
      description: '三拍递进式短句堆叠画面，配合当前行聚光聚焦与纵向主题色导轨。',
    },
    ja: {
      name: 'フィーチャー見出しスタック',
      description: 'アクティブ行のスポットライト強調と縦アクセントレールで 3 拍子に展開する主張スタック。',
    },
  },

  // 2. Product UI (8)
  'product-browser-reveal': {
    en: {
      name: 'Product Browser Reveal',
      description: 'Elevated desktop browser showcase with window chrome, optional local product screenshot, and slow push-in.',
    },
    'zh-CN': {
      name: '桌面浏览器产品展示',
      description: '带精简窗口边框、支持嵌入本地产品截图与缓慢推镜动效的桌面浏览器展台。',
    },
    ja: {
      name: 'プロダクトブラウザ表示',
      description: '洗練されたウィンドウ枠、ローカル製品スクリーンショット対応、緩やかなプッシュインを備えたデスクトップ展示。',
    },
  },
  'mobile-device-showcase': {
    en: {
      name: 'Mobile Device Showcase',
      description: 'Precision hardware smartphone bezel with Dynamic Island, screen sweep, and editorial feature callout.',
    },
    'zh-CN': {
      name: '移动端真机展示',
      description: '精密智能手机硬件边框与灵动岛细节，结合屏幕扫光与侧栏功能要点标注。',
    },
    ja: {
      name: 'モバイルデバイス展示',
      description: 'Dynamic Island 付き精密スマートフォンベゼル、画面スイープ、編集調の機能コールアウトを搭載。',
    },
  },
  'ui-spotlight-zoom': {
    en: {
      name: 'UI Spotlight Zoom',
      description: 'Cinematic camera pan and zoom into a focal region of a product frame with an annotated callout pill.',
    },
    'zh-CN': {
      name: '界面局部特写缩放',
      description: '电影级镜头平移与缩放，精准聚焦产品界面关键区域并弹出浮动注解标签。',
    },
    ja: {
      name: 'UI スポットライトズーム',
      description: '製品画面の注目エリアへシネマティックにパン＆ズームし、注釈コールアウトを重ねる演出。',
    },
  },
  'feature-card-grid': {
    en: {
      name: 'Feature Card Grid',
      description: 'Architectural 3-card bento feature showcase with geometric SVG glyphs and sequential highlight sweep.',
    },
    'zh-CN': {
      name: '三栏功能 Bento 网格',
      description: '建筑感三卡片 Bento 功能矩阵，内置几何 SVG 图标与依次高亮扫过节奏。',
    },
    ja: {
      name: '機能カードグリッド',
      description: '幾何学 SVG アイコンと順次ハイライト掃引を備えた建築的な 3 カード構成の Bento 機能紹介。',
    },
  },
  'command-palette-demo': {
    en: {
      name: 'Command Palette Demo',
      description: 'Interactive command palette animation with deterministic typing, row selection, shortcut pills, and confirmation state.',
    },
    'zh-CN': {
      name: '命令面板交互演示',
      description: '确定性逐字输入、候选行选中、快捷键胶囊与执行成功反馈的命令面板动效。',
    },
    ja: {
      name: 'コマンドパレットデモ',
      description: '決定論的タイピング、候補行選択、ショートカットバッジ、完了トーストを描くコマンドパレット演出。',
    },
  },
  'code-snippet-reveal': {
    en: {
      name: 'Code Snippet Reveal',
      description: 'Minimal developer editor window with line numbers, staged line reveal, active focus bar, and build output pill.',
    },
    'zh-CN': {
      name: '代码编辑器分段呈现',
      description: '极简开发者编辑器窗口，支持行号显示、逐行渐现、高亮焦点条与终端构建输出状态栏。',
    },
    ja: {
      name: 'コードスニペット表示',
      description: '行番号、段階的な行表示、フォーカスバー、ビルド結果バッジを備えたミニマルな開発者エディター。',
    },
  },
  'notification-toast-stack': {
    en: {
      name: 'Notification Toast Stack',
      description: 'Real-time product event stack where crisp status notifications enter and physically displace prior rows.',
    },
    'zh-CN': {
      name: '实时通知事件流',
      description: '状态通知卡片依次入场并自然推移前序条目的实时事件堆叠动效。',
    },
    ja: {
      name: '通知トーストスタック',
      description: 'リアルタイム通知カードが順次スライドインし既存行を自然に押し下げるイベントスタック。',
    },
  },
  'before-after-split': {
    en: {
      name: 'Before / After Split',
      description: 'Precision vertical wipe divider sweeping cleanly between Before and After product states or screenshots.',
    },
    'zh-CN': {
      name: '前后对比擦除分屏',
      description: '精密纵向分割线平滑扫过，清晰对比产品优化前后的界面截图或核心指标。',
    },
    ja: {
      name: 'ビフォー・アフター分割',
      description: '精密な縦ワイプ境界線が滑らかに移動し、導入前後の画面や指標を一目で比較。',
    },
  },

  // 3. Data Visualization (5)
  'metric-count': {
    en: {
      name: 'Metric Count',
      description: 'Hero tabular-numeral counter with calibrated segmented gauge, tick marks, and benchmark delta pill.',
    },
    'zh-CN': {
      name: '核心指标数字计数',
      description: '等宽大数字滚动计数器，搭配分段刻度仪表条与基准增幅对比标签。',
    },
    ja: {
      name: 'メトリクスカウント',
      description: '等幅大型カウンター、目盛り付きセグメントゲージ、ベンチマーク差分バッジを備えた指標演出。',
    },
  },
  'bar-chart-race': {
    en: {
      name: 'Bar Chart Race',
      description: 'Precision horizontal comparative bar chart with staggered extrusion, gridlines, and tabular tip readouts.',
    },
    'zh-CN': {
      name: '横向对比柱状图',
      description: '错峰伸展的精密横向对比柱状图，附带参考网格线与末端等宽数值读数。',
    },
    ja: {
      name: 'バーチャート比較',
      description: '時間差で伸びる横比較バーチャート。補助グリッド線と先端の等幅数値表示を装備。',
    },
  },
  'line-trend-chart': {
    en: {
      name: 'Line Trend Chart',
      description: 'Editorial SVG trajectory curve drawn via deterministic stroke-dashoffset with calibrated axes and peak callout.',
    },
    'zh-CN': {
      name: '趋势折线生长图',
      description: '基于确定性 SVG 路径描边绘制的趋势曲线，配备校准坐标轴与峰值标注徽章。',
    },
    ja: {
      name: 'ライントレンドチャート',
      description: '決定論的 stroke-dashoffset で描く SVG 推移曲線。目盛り軸とピーク注釈バッジ付き。',
    },
  },
  'kpi-bento-grid': {
    en: {
      name: 'KPI Bento Grid',
      description: 'Three-tile executive KPI strip with independent animated counters, hairline accent bars, and contextual notes.',
    },
    'zh-CN': {
      name: '三联 KPI 指标网格',
      description: '三格高管级 KPI 指标带，配备独立数字递增动画、细线主题装饰条与辅助说明。',
    },
    ja: {
      name: 'KPI Bento グリッド',
      description: '独立カウントアップ、極細アクセントバー、補足メモを備えた 3 タイル構成の KPI ストリップ。',
    },
  },
  'donut-breakdown': {
    en: {
      name: 'Donut Breakdown',
      description: 'Precision radial ring breakdown chart with deterministic arc sweeps, hero center stat, and tabular legend.',
    },
    'zh-CN': {
      name: '环形占比拆解图',
      description: '确定性弧线扫绘的精密环形占比图，中心突出核心数值并附带等宽数据图例。',
    },
    ja: {
      name: 'ドーナツ内訳チャート',
      description: '決定論的アーク描画の精密リンググラフ。中央ハイライト数値と等幅凡例を配置。',
    },
  },

  // 4. Transitions (4)
  'curtain-wipe': {
    en: {
      name: 'Curtain Wipe',
      description: 'Architectural multi-panel curtain sweep with leading accent edge for seamless scene bridges.',
    },
    'zh-CN': {
      name: '建筑感幕布擦除转场',
      description: '带前导主题色切边的多面板幕布横扫转场，自然衔接相邻镜头。',
    },
    ja: {
      name: 'カーテンワイプ',
      description: 'アクセントエッジを先導させた建築的なマルチパネル幕スイープによるシームレスな場面転換。',
    },
  },
  'iris-aperture': {
    en: {
      name: 'Iris Aperture',
      description: 'Optical geometric aperture wipe with concentric precision ring that masks hard cuts cleanly at midpoint.',
    },
    'zh-CN': {
      name: '光学光圈遮罩转场',
      description: '带同心精密光环的几何光圈开合转场，在中点干净利落地衔接硬切镜头。',
    },
    ja: {
      name: 'アイリス絞りワイプ',
      description: '同心円リングを備えた光学絞りトランジション。中間点でハードカットを綺麗にマスクします。',
    },
  },
  'kinetic-title-bridge': {
    en: {
      name: 'Kinetic Title Bridge',
      description: 'High-energy full-bleed typographic interstitial band sweeping cleanly between acts.',
    },
    'zh-CN': {
      name: '动感标题过场带',
      description: '满幅大字排版过场横幅，以利落节奏横扫衔接不同叙事段落。',
    },
    ja: {
      name: 'キネティックタイトルブリッジ',
      description: '幕間を力強く繋ぐフルブリードのタイポグラフィ過場バンド。',
    },
  },
  'shutter-blinds': {
    en: {
      name: 'Shutter Blinds',
      description: 'Staggered architectural shutter slats closing and opening with precision easeInOutQuart cadence.',
    },
    'zh-CN': {
      name: '交错百叶快门转场',
      description: '以精密 easeInOutQuart 节奏错峰开合的建筑百叶叶片转场。',
    },
    ja: {
      name: 'シャッターブラインド',
      description: 'easeInOutQuart の精密なリズムで段違いに開閉する建築的シャッタースラット転場。',
    },
  },

  // 5. Branding (4)
  'brand-reveal': {
    en: {
      name: 'Brand Reveal',
      description: 'Architectural monogram emblem reveal with precision registration frame, wordmark, and tagline.',
    },
    'zh-CN': {
      name: '品牌标识亮相',
      description: '建筑级字母徽章开场动效，融合精密套准框、品牌字标与口号呈现。',
    },
    ja: {
      name: 'ブランドリビール',
      description: '精密なレジストレーション枠、ワードマーク、タグラインで魅せるモノグラムロゴ登場演出。',
    },
  },
  'logo-wall-marquee': {
    en: {
      name: 'Logo Wall Marquee',
      description: 'Clean architectural partner or ecosystem wordmark wall with smooth deterministic drift and edge fade.',
    },
    'zh-CN': {
      name: '生态品牌跑马灯墙',
      description: '清爽克制的合作伙伴与生态字标墙，具备平滑确定性滚动与边缘渐隐处理。',
    },
    ja: {
      name: 'ロゴウォールマーキー',
      description: '滑らかな決定論的スクロールと両端フェードを備えたパートナー・エコシステムロゴ帯。',
    },
  },
  'brand-manifesto': {
    en: {
      name: 'Brand Manifesto',
      description: 'Poster-grade brand manifesto frame with architectural corner marks, version stamp, and staged thesis reveal.',
    },
    'zh-CN': {
      name: '品牌宣言海报帧',
      description: '海报质感品牌宣言画面，内置四角套准标记、版本印戳与分层观点显现。',
    },
    ja: {
      name: 'ブランドマニフェスト',
      description: 'コーナーマーク、エディション刻印、段階的な宣言表示を備えたポスター品質のブランドフレーム。',
    },
  },
  'product-badge-lockup': {
    en: {
      name: 'Product Badge Lockup',
      description: 'Clean keynote release badge and geometric mark lockup for crisp launch openings or product bumpers.',
    },
    'zh-CN': {
      name: '产品发布徽章组合',
      description: '利落干练的发布会徽章与几何标志锁定构图，适用于片头或章节过场。',
    },
    ja: {
      name: 'プロダクトバッジロックアップ',
      description: 'オープニングやバンパーに最適なキーノート調リリースバッジと幾何学マークのロックアップ。',
    },
  },

  // 6. CTA (3)
  'cta-card': {
    en: {
      name: 'CTA Card',
      description: 'Authoritative closing headline with tactile CTA pill, light sheen sweep, arrow micro-motion, and clean URL.',
    },
    'zh-CN': {
      name: '行动号召收尾卡',
      description: '沉稳有力的收尾主标题，配有质感按钮胶囊、扫光细节、箭头微动效与清晰网址展示。',
    },
    ja: {
      name: 'CTA カード',
      description: '光沢スイープ付き CTA ピル、矢印マイクロモーション、洗練された URL 表示を備えたクロージングカード。',
    },
  },
  'pricing-tier-reveal': {
    en: {
      name: 'Pricing Tier Reveal',
      description: 'Minimal two-tier offer comparison highlighting perpetual one-time pricing with crisp feature rows.',
    },
    'zh-CN': {
      name: '双档定价对比呈现',
      description: '极简双方案报价对比镜头，清晰突出一次性买断价格与核心权益清单。',
    },
    ja: {
      name: '料金プラン比較表示',
      description: '買い切り価格と主要機能リストを明快に対比するミニマルな 2 プラン比較シーン。',
    },
  },
  'qr-download-outro': {
    en: {
      name: 'QR Download Outro',
      description: 'Clean end-card with a deterministic scannable SVG QR matrix, display URL, and CLI install pill.',
    },
    'zh-CN': {
      name: '二维码下载片尾卡',
      description: '简洁收尾画面，内置可扫码的确定性 SVG 二维码矩阵、展示域名与 CLI 安装命令胶囊。',
    },
    ja: {
      name: 'QR ダウンロードアウトロ',
      description: '読み取り可能な決定論的 SVG QR コード、URL 表示、CLI 導入コマンドを備えたエンドカード。',
    },
  },
});

/** @type {Readonly<Record<string, Record<Locale, { name: string, description: string }>>>} */
export const TEMPLATE_COPY = Object.freeze({
  'saas-product-launch': {
    en: {
      name: 'SaaS Product Launch',
      description: 'Six-act 30-second SaaS product launch film built entirely with the five free motion components.',
    },
    'zh-CN': {
      name: 'SaaS 产品发布短片',
      description: '完全由 5 个免费动效组件构建的 30 秒六幕式 SaaS 产品发布视频模板。',
    },
    ja: {
      name: 'SaaS プロダクトローンチ',
      description: '無料の 5 モーションコンポーネントだけで構成された 30 秒・6 幕の SaaS 製品発表テンプレート。',
    },
  },
  'website-showcase': {
    en: {
      name: 'Website Showcase',
      description: 'High-craft web product & landing page walkthrough with browser reveal, focal zoom, bento capabilities, before/after comparison, ecosystem strip, and curtain transition.',
    },
    'zh-CN': {
      name: '网站与落地页巡礼',
      description: '高质感 Web 产品与落地页展示模板，整合浏览器呈现、局部特写缩放、Bento 能力矩阵、前后对比、生态标识带与幕布转场。',
    },
    ja: {
      name: 'Web サイトショーケース',
      description: 'ブラウザ展示、スポットライトズーム、Bento 機能紹介、前後比較、エコシステム帯、カーテン転場を統合した Web 製品紹介。',
    },
  },
  'feature-announcement': {
    en: {
      name: 'Feature Announcement',
      description: 'Punchy release drop film featuring kinetic typography, interactive command palette, staged code reveal, benchmark bars, live notifications, and typographic bridge.',
    },
    'zh-CN': {
      name: '新功能版本发布短片',
      description: '节奏凌厉的版本更新短片模板，融合动态标题、命令面板演示、代码逐行显现、对比柱状图、实时通知流与文字过场带。',
    },
    ja: {
      name: '新機能リリース告知',
      description: 'キネティックタイポ、コマンドパレット、コード表示、ベンチマーク棒グラフ、通知スタックを備えた切れ味あるリリース動画。',
    },
  },
  'app-introduction': {
    en: {
      name: 'App Introduction',
      description: 'Cross-platform mobile app launch story with iris aperture transition, three-beat stack, hardware phone frame, live notifications, KPI strip, pull-quote, and scannable QR outro.',
    },
    'zh-CN': {
      name: '移动应用发布介绍',
      description: '跨平台移动 App 发布叙事模板，涵盖光圈转场、三段主张、真机边框展示、实时通知、KPI 指标带、精选引语与二维码下载片尾。',
    },
    ja: {
      name: 'モバイルアプリ紹介',
      description: 'アイリス転場、3 拍子見出し、スマートフォン実機枠、通知スタック、KPI、引用、QR アウトロを備えたアプリ紹介動画。',
    },
  },
  'brand-launch-film': {
    en: {
      name: 'Brand Launch Film',
      description: 'Keynote-grade brand anthem opening with a manifesto poster, chapter slate, Swiss split thesis, shutter transition, trend curve, radial breakdown, flagship browser, pricing reveal, and CTA.',
    },
    'zh-CN': {
      name: '品牌旗舰发布宣言片',
      description: '发布会级品牌形象短片模板，串联宣言海报、章节板、瑞士分栏、百叶转场、趋势曲线、环形拆解、旗舰浏览器、定价对比与收尾行动号召。',
    },
    ja: {
      name: 'ブランドローンチフィルム',
      description: 'マニフェスト、章スレート、スイス分割、シャッター転場、推移グラフ、ドーナツ内訳、料金比較まで備えたキーノート級ブランド映像。',
    },
  },
});

/** @type {Readonly<Record<string, Record<'zh-CN' | 'ja', string>>>} */
const PROP_DESC_COPY = Object.freeze({
  title: {
    'zh-CN': '画面中展示的主标题文案。',
    ja: 'シーンに表示されるメイン見出しテキスト。',
  },
  subtitle: {
    'zh-CN': '位于主标题下方或侧边的辅助说明文案。',
    ja: '見出しの下または横に配置される補足コピー。',
  },
  background: {
    'zh-CN': '舞台背景十六进制颜色（#RRGGBB）或透明值。',
    ja: 'ステージ背景の 16 進カラー（#RRGGBB）または transparent。',
  },
  accentColor: {
    'zh-CN': '用于分割线、进度条与高亮元素的主品牌强调色（#RRGGBB）。',
    ja: '罫線・ゲージ・ハイライトに使われるブランドアクセント色（#RRGGBB）。',
  },
  eyebrow: {
    'zh-CN': '主标题上方的简短大写眉标（可选）。',
    ja: '見出し上部に配置する短いキッカーラベル（任意）。',
  },
  align: {
    'zh-CN': '版面构图的水平对齐方式。',
    ja: 'レイアウトの水平方向の揃え位置。',
  },
  showGrid: {
    'zh-CN': '是否在画布背景显示细微的建筑感参考网格线。',
    ja: 'キャンバス背面に控えめな建築グリッド線を表示するかどうか。',
  },
  highlightWord: {
    'zh-CN': '主标题中需要应用主题色高亮扫光的关键词。',
    ja: '見出し内でアクセント掃引の強調対象にする語句。',
  },
  kicker: {
    'zh-CN': '画布顶部的小号技术标签文案。',
    ja: 'キャンバス上部に配置する小さなテクニカルラベル。',
  },
  tag: {
    'zh-CN': '页边栏中的短索引或章节标签。',
    ja: '余白に配置する短いインデックスまたはセクションタグ。',
  },
  footnote: {
    'zh-CN': '论述栏下方的等宽字体脚注说明。',
    ja: '本文コラム下部に表示する等幅フォントの脚注。',
  },
  author: {
    'zh-CN': '引语发言人或客户姓名。',
    ja: '引用元となる発言者または顧客の氏名。',
  },
  role: {
    'zh-CN': '发言人职位与所属团队或公司名称。',
    ja: '発言者の役職および所属組織名。',
  },
  chapterNumber: {
    'zh-CN': '两位字符的章节编号（例如 01 或 02）。',
    ja: '01・02 のような 2 桁の章番号インデックス。',
  },
  sectionLabel: {
    'zh-CN': '简短的章节眉标文案。',
    ja: '短い章見出しキッカーラベル。',
  },
  lines: {
    'zh-CN': '按顺序逐行呈现的短句或代码命令行列表。',
    ja: '順次表示されるフレーズまたはコード行のリスト。',
  },
  screenshot: {
    'zh-CN': '位于 assets/ 下的项目相对路径 PNG/JPEG/WebP 产品截图（留空则显示占位界面）。',
    ja: 'assets/ 配下の相対パス PNG/JPEG/WebP スクリーンショット（空欄時はプレースホルダー表示）。',
  },
  label: {
    'zh-CN': '窗口标签栏标题或转场峰值微印文字。',
    ja: 'ブラウザタブ名またはトランジション中央のマイクロスタンプ。',
  },
  url: {
    'zh-CN': '展示在地址栏、收尾卡或编码进二维码的简洁 URL。',
    ja: 'アドレスバーやエンドカード表示、または QR 埋め込み用の URL。',
  },
  appName: {
    'zh-CN': '无截图时在回退移动端预览界面中显示的应用名称。',
    ja: 'フォールバック UI プレビュー内に表示されるアプリ名。',
  },
  badge: {
    'zh-CN': '主标题上方的小型平台或状态徽章文案。',
    ja: '見出し上部に表示するプラットフォーム・ステータスバッジ。',
  },
  highlights: {
    'zh-CN': '展示在设备侧边的 1 至 3 条精炼特性要点。',
    ja: 'デバイス横に表示する最大 3 項目の機能ハイライト。',
  },
  calloutTitle: {
    'zh-CN': '锚定在聚焦区域旁的注解标题。',
    ja: 'フォーカス領域に紐づく注釈見出し。',
  },
  calloutBody: {
    'zh-CN': '浮动注解气泡内的简短说明文字。',
    ja: 'フローティング注釈内の短い説明文。',
  },
  focusX: {
    'zh-CN': '镜头特写焦点的水平位置百分比（15–85）。',
    ja: 'ズーム焦点の水平位置パーセント（15〜85）。',
  },
  focusY: {
    'zh-CN': '镜头特写焦点的垂直位置百分比（15–85）。',
    ja: 'ズーム焦点の垂直位置パーセント（15〜85）。',
  },
  zoomScale: {
    'zh-CN': '目标放大倍率（1.2–2.4）。',
    ja: 'ズーム目標倍率（1.2〜2.4）。',
  },
  cards: {
    'zh-CN': '3 至 4 张结构化功能能力卡片条目。',
    ja: '3〜4 枚の構造化された機能カード項目。',
  },
  query: {
    'zh-CN': '逐字键入命令面板的模拟命令字符串。',
    ja: 'コマンドパレットへ 1 文字ずつ入力されるクエリ文字列。',
  },
  shortcut: {
    'zh-CN': '显示在命令面板顶栏的快捷键按键徽章。',
    ja: 'パレットヘッダーに表示されるショートカットキー表記。',
  },
  actions: {
    'zh-CN': '命令面板结果列表中的 2 至 4 个操作条目。',
    ja: '結果一覧に表示される 2〜4 件のコマンド候補。',
  },
  statusText: {
    'zh-CN': '命令执行完成后展示的成功提示状态条文案。',
    ja: 'コマンド実行完了後に表示される確認トースト文言。',
  },
  filename: {
    'zh-CN': '代码编辑器窗口标签栏显示的文件名。',
    ja: 'コードウィンドウのタブに表示されるファイル名。',
  },
  outputBadge: {
    'zh-CN': '展示在代码区下方的终端执行结果状态条。',
    ja: 'コード領域の下に表示されるターミナル実行結果バー。',
  },
  events: {
    'zh-CN': '按时间顺序依次弹出的 2 至 4 条活动通知卡片。',
    ja: '順番に表示される 2〜4 件の通知イベントカード。',
  },
  beforeLabel: {
    'zh-CN': '左侧「优化前」面板的角标文案。',
    ja: '左側（導入前）パネルのバッジ表記。',
  },
  afterLabel: {
    'zh-CN': '右侧「优化后」面板的角标文案。',
    ja: '右側（導入後）パネルのバッジ表記。',
  },
  beforeMetric: {
    'zh-CN': '优化前面板的简短摘要对比文案。',
    ja: '導入前パネルの短いサマリー表記。',
  },
  afterMetric: {
    'zh-CN': '优化后面板的简短摘要对比文案。',
    ja: '導入後パネルの短いサマリー表記。',
  },
  beforeImage: {
    'zh-CN': '优化前状态的本地图片素材（可选）。',
    ja: '導入前状態を示すローカル画像素材（任意）。',
  },
  afterImage: {
    'zh-CN': '优化后状态的本地图片素材（可选）。',
    ja: '導入後状態を示すローカル画像素材（任意）。',
  },
  value: {
    'zh-CN': '从 0 平滑缓动递增至目标值的核心数字。',
    ja: '0 から滑らかにカウントアップされる目標数値。',
  },
  unit: {
    'zh-CN': '附加在主数字或柱状图数值旁的单位后缀（如 %、ms、x）。',
    ja: '数値の横に付ける単位・接尾辞（例：%・ms・x）。',
  },
  prefix: {
    'zh-CN': '主数字前的可选前缀符号（如 $、+）。',
    ja: '数値の前に付ける任意の接頭辞（例：$・+）。',
  },
  decimals: {
    'zh-CN': '保留的小数位数（0–3）。',
    ja: '表示する小数点以下の桁数（0〜3）。',
  },
  delta: {
    'zh-CN': '展示在仪表条旁的基准对比备注（可选）。',
    ja: 'ゲージ横に表示するベンチマーク補足メモ（任意）。',
  },
  bars: {
    'zh-CN': '用于横向对比的 2 至 6 组柱状图数据条。',
    ja: '横比較に使う 2〜6 本のデータバー系列。',
  },
  peakLabel: {
    'zh-CN': '显示在趋势线终点的峰值标注徽章。',
    ja: 'トレンド曲線終端に表示するピーク注釈バッジ。',
  },
  points: {
    'zh-CN': '4 至 8 个按时间顺序排列的折线数据点。',
    ja: '時系列順に並んだ 4〜8 個のグラフデータ点。',
  },
  metrics: {
    'zh-CN': '横向排布的 3 张 KPI 核心指标卡片数据。',
    ja: '横一列に配置される 3 枚の KPI 指標カード。',
  },
  centerLabel: {
    'zh-CN': '显示在环形图中心主百分比下方的短标签。',
    ja: 'リング中央のパーセント下に表示される短いラベル。',
  },
  segments: {
    'zh-CN': '2 至 5 组正数值的环形占比切片数据。',
    ja: '2〜5 個の正の数値からなるリング構成セグメント。',
  },
  panelColor: {
    'zh-CN': '转场幕布、光圈或百叶叶片的主填充色（#RRGGBB）。',
    ja: 'カーテン・絞り・スラットの塗りつぶしカラー（#RRGGBB）。',
  },
  direction: {
    'zh-CN': '幕布扫过画面的运动方向。',
    ja: 'カーテンが画面を横切る移動方向。',
  },
  shape: {
    'zh-CN': '光学光圈的几何轮廓形状。',
    ja: '光学絞りの幾何学シェイプ。',
  },
  slats: {
    'zh-CN': '错峰开合的百叶叶片数量（4–8）。',
    ja: '段違い開閉するシャッタースラット枚数（4〜8）。',
  },
  orientation: {
    'zh-CN': '百叶条带的纵向或横向排布方向。',
    ja: 'シャッター帯の縦または横の向き。',
  },
  initials: {
    'zh-CN': '显示在几何品牌徽章内的 1 至 4 个首字母字符。',
    ja: '幾何学ブランドマーク内に表示する 1〜4 文字のイニシャル。',
  },
  brands: {
    'zh-CN': '4 至 8 个合作伙伴或生态工具字标名称。',
    ja: '4〜8 件のパートナーまたはエコシステム名称。',
  },
  brandName: {
    'zh-CN': '印刻在画布左上角的品牌字标。',
    ja: '左上に刻印されるブランドワードマーク。',
  },
  edition: {
    'zh-CN': '显示在画布右上角的等宽版本印戳。',
    ja: '右上に表示される等幅リリースエディション刻印。',
  },
  footerNote: {
    'zh-CN': '底部导轨上的品牌签名短句。',
    ja: '下部レールに表示する控えめなブランド署名ライン。',
  },
  badgeText: {
    'zh-CN': '位于产品名上方的简短发布公告徽章。',
    ja: '製品タイトル上部の短いリリース告知バッジ。',
  },
  meta: {
    'zh-CN': '副标题下方的次级技术规格条。',
    ja: 'サブタイトル下に表示する技術仕様ストリップ。',
  },
  action: {
    'zh-CN': '主行动号召按钮文案。',
    ja: 'メイン CTA ボタンのラベル文言。',
  },
  tiers: {
    'zh-CN': '用于左右对比展示的 2 张定价方案卡片。',
    ja: '左右に並べて比較する 2 枚の料金プランカード。',
  },
  command: {
    'zh-CN': '展示在二维码旁的等宽 CLI 安装命令胶囊（可选）。',
    ja: 'QR コード横に表示する等幅 CLI 導入コマンド（任意）。',
  },
});

/**
 * Localize a component parameter description.
 * @param {string} propName
 * @param {string} fallbackEnglish
 * @param {Locale} locale
 */
export function localizePropDescription(propName, fallbackEnglish, locale) {
  if (locale === 'en') return fallbackEnglish;
  const entry = PROP_DESC_COPY[propName];
  return entry?.[locale] ?? fallbackEnglish;
}

/**
 * Localize structured schema constraint descriptions emitted by describeSchemaField.
 * @param {string} constraints
 * @param {Locale} locale
 */
export function localizePropConstraints(constraints, locale) {
  if (locale === 'en') return constraints;
  if (locale === 'zh-CN') {
    return constraints
      .replace(/^String, min (\d+) chars, max (\d+) chars, assigned via textContent$/, '字符串，$1–$2 字符，通过 textContent 安全写入')
      .replace(/^String, max (\d+) chars, assigned via textContent$/, '字符串，最多 $1 字符，通过 textContent 安全写入')
      .replace(/^String, max (\d+) chars$/, '字符串，最多 $1 字符')
      .replace(/^6-digit hex color \(#RRGGBB\) or transparent$/, '6 位十六进制色值（#RRGGBB）或 transparent')
      .replace(/^6-digit hex color \(#RRGGBB\)$/, '6 位十六进制色值（#RRGGBB）')
      .replace(/^Integer, (.+) to (.+)$/, '整数，范围 $1 至 $2')
      .replace(/^Finite number, (.+) to (.+)$/, '有限数值，范围 $1 至 $2')
      .replace(/^Finite number, \|value\| <= 1,000,000,000$/, '有限数值，绝对值 ≤ 1,000,000,000')
      .replace(/^Boolean \(true or false\)$/, '布尔值（true 或 false）')
      .replace(/^One of: (.+)$/, '可选值：$1')
      .replace(/^Project-relative PNG, JPG, or WebP under assets\/ \(or empty for placeholder\)$/, '位于 assets/ 下的相对路径 PNG/JPG/WebP（留空则显示占位）')
      .replace(/^Array of (\d+)–(\d+) strings \(max (\d+) chars each\)$/, '$1–$2 条字符串数组（每条最多 $3 字符）')
      .replace(/^Array of (\d+)–(\d+) positive data points \(label \+ numeric value\)$/, '$1–$2 个正数数据点数组（标签 + 数值）')
      .replace(/^Array of (\d+)–(\d+) data points \(label \+ numeric value\)$/, '$1–$2 个数据点数组（标签 + 数值）')
      .replace(/^Array of (\d+)–(\d+) structured objects$/, '$1–$2 个结构化对象数组')
      .replace(/^Validated by motion protocol$/, '由动效协议自动校验');
  }
  return constraints
    .replace(/^String, min (\d+) chars, max (\d+) chars, assigned via textContent$/, '文字列（$1〜$2 文字・textContent 経由で安全反映）')
    .replace(/^String, max (\d+) chars, assigned via textContent$/, '文字列（最大 $1 文字・textContent 経由で安全反映）')
    .replace(/^String, max (\d+) chars$/, '文字列（最大 $1 文字）')
    .replace(/^6-digit hex color \(#RRGGBB\) or transparent$/, '6 桁 16 進カラー（#RRGGBB）または transparent')
    .replace(/^6-digit hex color \(#RRGGBB\)$/, '6 桁 16 進カラー（#RRGGBB）')
    .replace(/^Integer, (.+) to (.+)$/, '整数（$1〜$2）')
    .replace(/^Finite number, (.+) to (.+)$/, '有限数値（$1〜$2）')
    .replace(/^Finite number, \|value\| <= 1,000,000,000$/, '有限数値（絶対値 ≤ 1,000,000,000）')
    .replace(/^Boolean \(true or false\)$/, '真偽値（true / false）')
    .replace(/^One of: (.+)$/, '選択肢：$1')
    .replace(/^Project-relative PNG, JPG, or WebP under assets\/ \(or empty for placeholder\)$/, 'assets/ 配下の相対 PNG/JPG/WebP（空欄時はプレースホルダー）')
    .replace(/^Array of (\d+)–(\d+) strings \(max (\d+) chars each\)$/, '$1〜$2 件の文字列配列（各最大 $3 文字）')
    .replace(/^Array of (\d+)–(\d+) positive data points \(label \+ numeric value\)$/, '$1〜$2 件の正のデータ点配列（ラベル + 数値）')
    .replace(/^Array of (\d+)–(\d+) data points \(label \+ numeric value\)$/, '$1〜$2 件のデータ点配列（ラベル + 数値）')
    .replace(/^Array of (\d+)–(\d+) structured objects$/, '$1〜$2 件の構造化オブジェクト配列')
    .replace(/^Validated by motion protocol$/, 'モーションプロトコルで検証');
}
