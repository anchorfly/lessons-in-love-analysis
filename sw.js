/* LIL 事件导航 Service Worker
 * 目的：用 Cache Storage（容量远大于浏览器 HTTP 磁盘缓存、跨天持久）解决
 *   GitHub Pages 只给 10 分钟新鲜度 + 浏览器磁盘缓存装不下 4.76GB 图片
 *   导致的"每次打开都全量重下"问题。
 * v211 起，正式页与测试页的 HTML 和带标记的 JSON 先向服务器校验，失败时使用各自的离线副本。
 * 图片保留永久缓存。无标记请求继续兼容旧页面。
 * 以下为历史策略：
 *   - 图片（版本锁定、不会变）：cache-first，一次缓存永久秒开。独立缓存 lil-img-vX，永不 bump。
 *   - 事件 JSON（译文会更新）：cache-first，命中即秒读、无后台重取噪点。
 *       独立缓存 lil-evt-vX，名字稳定、不再靠 bump。译文刷新由 guide.html 开机拉
 *       `context/events/evtver.json` 全量版本清单，与本地 lastSeen 比对，只 delete
 *       哈希对不上的那几条缓存条目（精准+有界，不涨不漏）；没改的事件永久秒出。
 *   - guide.html 等 HTML 外壳（白屏修复在 <html> 上）：
 *       v25 起改为「网络优先 + 1.2s 超时兜底缓存」（原来 swr = 先吐旧版，
 *       导致改完必须刷新两次才生效，逼得让人去 Unregister —— 绝不允许）。
 *       现在正常刷新一次就是新内容；断网/极慢时自动落回缓存。独立缓存 lil-doc-vX。
 *       v1 用 SWR（先吐旧白底→每回闪）、v2 用 network-first（每回等地等网络→每回闪）都仍闪；
 *       v3 改 cache-first 但仍闪一次（v3 激活删旧缓存→头几次点击缓存空→现拉网络）。
 *       故 v4 在【安装阶段即预缓存深色 guide.html】，v4 接管后首次点开即命中、零白闪。
 *   - v5：guide.html 补 `color-scheme:dark`（浏览器起手就用深色画布，治跨页跳转白闪）；
 *       并 bump 缓存版本以重新预缓存「带 color-scheme 的新版 HTML」。
 *   - v6：事件 JSON 由 swr（每次打开后台发刷新请求、Network 面板现 200/304 噪点）改回 cache-first，
 *       与图片一致——命中即秒读、无后台重取；译文更新靠 bump 缓存版本触发刷新。
 *   - v7：把原先「图片+JSON+HTML 共用一个 lil-nav-vX」拆成三张独立缓存
 *       （lil-img / lil-evt / lil-doc）。刷新译文只 bump lil-evt，
 *       再也不会顺手清空 4.76GB 图片缓存、逼用户重下图片。
 *   - v8：弃用 bump（整库删除 = 粗粒度、且旧策略会连图片一起清）。改用「开机全量版本
 *       清单比对 + 条目级精准删除」：译文更新只重算 evtver.json，SW 缓存名保持不变，
 *       线上仅重拉改动的文件。图片缓存名 lil-img-vX 永不改、永不失效。
 *   - v10：HTML 外壳曾一度改 SWR 治「4 秒白等」，后确认那只是用户当时的网络差
 *   - v11（图片仓库拆分）：图片实体移到 anchorfly/lessons-in-love-pic（目录 pic/），
 *       站内路径 游戏图片/… → pic/…。SW 加「旧 key 别名」兼容层：
 *       新 key 未命中时先查旧 key（游戏图片/…）缓存 → 命中即秒回并迁移条目，
 *       让已有 5GB 缓存不白费、用户不重新下载；都没有才回图片仓库取。
 *       ⚠️ CACHE_IMG 保持 lil-img-v1 不变 —— 一旦 bump 就是全员重下 5GB。
 *   - v12（HTML 改 cache-first）：实测发现 netFirst 的 4s 超时会让每次打开
 *       **先返回旧缓存**、网络在后台才更新缓存 ⇒ 永远慢一个版本（用户反复报
 *       「推了线上没变」的根因）。改为缓存优先：bump CACHE_DOC 即新建缓存 +
 *       install 预缓存新 HTML，新版必命中、旧版作废，既快又不会落后。
 *   - v9（事件缓存兜底）：v8 的 evtver 精准失效在个别客户端未生效（译文已更新、
 */
const CACHE_IMG = 'lil-img-v1';   // 图片：版本锁死，永不 bump、永不失效
const CACHE_EVT = 'lil-evt-v8';   // 事件译文 JSON：v9 兜底 bump 到 v7；日常失效仍靠 evtver 精准删条目
const CACHE_DOC = 'lil-doc-v211';   // v211 正式页启用按需加载和刷新校验
                                  //       v207=tsuneyospring3 恢复创意标题
                                  //       v208=首屏瘦身（ORDER/VERSIONS 去重、短信骨架外置到 context/sms_skeletons.json）、补回正式版缺失的通用场景 76 条与短信条件选项修复、修复邻居预取失效、悬停预取、favicon 404
                                  //       v209=短信标题：中文模式只显示「短信N」（去掉 Message N）；英文 Message N；对照 短信N + 英文副行
                                  //       v210=修复「刷新三下」：去掉 activate 里与激活流程死锁的 w.navigate（本地复现整页卡死），自动重载交给页面 controllerchange；页面补 visibilitychange/pageshow 查更新
                                  //       v206=短信标题统一编号式（短信N / Message N）+ Tribadism 改译磨豆腐
                                  //       v205=全量校对标题翻译（39 条修正）
                                  //       v204=语言按钮固定「中文 / English / 对照」（英文模式也不翻译）
                                  //       v203=NIB 8 条补英文标题 + 0.61.1 Update Notes 去掉「Notes」
                                  //       v202=英文占位符去 Search + 语言按钮首帧同步（防止缓存里仍显示中文/对照）
                                  //       v201=UI 文案三语化（英文模式全英文，对照模式中文）
                                  //       v200=修正 day86 标题 hugging 误译
                                  //       v199=搜索纳入短信（正式版上线）
                                  //       v198=搜索纳入短信（测试版）
                                  //       v197=通用场景按角色分组
                                  //       v196=通用场景补 76 条（官方名 generic 全量）
                                  //       v195=图片版本戳改日期式 ?v=20261028（修旧 key 别名污染）
                                  //       v194=0.61.1 列表去掉红字与⚠错过
                                  //       v193=0.61.1 更新内容（测试版；v191/v192 为同一次改造的中间 bump）
                                  //       v190=短信 aminude2 三条带条件选项还原为 .opt
                                  //       v189=修复 renderLinesChunked 跨段时同图重复（去重状态提升为 ctx 跨段共享）
                                  //       v188=导航条 sticky 无缝贴 header（去 +3px 与 padding-top，hdrH 改用 rect.height 取小数）
                                  //       v187=上下事件导航条 sticky 固定 + Tab 键循环切三语 + 撤下正文重复 Tab（先只上 test 版）
                                  //       v186=第三层级文本框高度完全自适应、去内部滚动（先只上 test 版，guide.html 仍 v185）
                                  //       v184=第三层级：文本大小滑块只在正文页显示；左右留白 36→22px
                                  //       v183=gpmex 英文标题也去掉 EX：The Blissful Biosphere EX・X → The Blissful Biosphere・X
                                  //       v182=gpmex 中文标题去掉 EX：极乐生物圈 EX・X → 极乐生物圈・X
                                  //       v181=回退流程控制行过滤（jump/if/else/menu 恢复显示）
                                  //       v180=过滤流程控制代码行
                                  //       v179=过滤 # 注释行
                                  //       v178=同步注释 70vh→85vh
                                  //       v177=内容区高度调高
                                  //       v176=标题：场景解说 Times New Roman 补译
                                  //       v175=搜索结果页保留搜索框
                                  //       v174=扩展包列表删掉事件数字段
                                  //       v173=扩展包页改行列表
                                  //       v172=修标记显示为正文
                                  //       v171=短信选项接入中文译文
                                  //       v170=请求路径改 no-cache 校验
                                  //       v169=恢复 docver meta
                                  //       v168=请求路径不再强制回源
                                  //       v167=去掉 docver meta
                                  //       v166=撤掉页面版本角标
                                  //       v165=版本角标读 meta
                                  //       v164=加版本角标
                                  //       v163=短信选项行恢复
                                  //       v162=SW 安装加超时
                                  //       v161=SW 安装加超时
                                  //       v160=短信页键盘翻页
                                  //       v159=文本框上边距归零
                                  //       v158=修复悬空赋值导致的语法错误
                                  //       v157=短信组内翻页
                                  //       v156=空行判断改为找第一个可见行
                                  //       v155=只跳过紧贴图片的空行
                                  //       v154=空行全部不渲染
                                  //       v153=header 两行与正文框对齐
                                  //       v152=图片后空行不渲染
                                  //       v151=短信补回说话人
                                  //       v150=去掉图片与导航的留白
                                  //       v149=事件页导航紧贴面包屑
                                  //       v148=隐藏 scene-cap 文字
                                  //       v147=顶部一行改回原尺寸
                                  //       v146=文本框宽度改回 1200px
                                  //       v145=标题：Every Day I Grow Some More → 我每天都在成长
                                  //       v144=SW 三处 fetch 绕过 HTTP 缓存
                                  //       v143=SW fetch 绕过 HTTP 缓存
                                  //       v142=同步注释
                                  //       v141=删掉首页标题
                                  //       v140=内容框撑满视口高度
                                  //       v139=去掉字号文字 + 大屏适配
                                  //       v138=标题与搜索框只在首页显示
                                  //       v137=字面 \n 转 <br>
                                  //       v136=短信页元信息行也去掉
                                  //       v135=去掉事件页元信息行
                                  //       v134=去掉返回行 + 放大面包屑
                                  //       v133=大图进度条可拖动 + 滑轮翻页
                                  //       v132=搜索框再缩 1/3
                                  //       v131=搜索框按统计收窄
                                  //       v130=去掉附加内容分区标题
                                  //       v129=去掉章节/人物分区标题 + 人物网格 5x7
                                  //       v128=人物网格 5 列 × 7 行
                                  //       v127=人物网格改紧凑自适应
                                  //       v126=HTML 改 cache-first
                                  //       v125=人物头像填满格子
                                  //       v124=人物头像填满格子
                                  //       v123=首页人物卡去掉名字
                                  //       v122=人物标题去掉数量
                                  //       v121=修 lightbox 未生效（script 早于 DOM）
                                  //       v120=抑制连续重复图片
                                  //       v119=SW activate 强制重载所有窗口
                                  //       v118=SW 注册加 updateViaCache:none
                                  //       v117=撤销 scene 补图的重复
                                  //       v116=加大图查看器 lightbox
                                  //       v115=scene 指令行补上对应图片
                                  //       v114=scene 指令行漏标 cap 的兜底渲染
                                  //       v113=图片路径 游戏图片/ → pic/，SW 加旧 key 别名
                                  //       v111=SW 自动更新：controllerchange 自动 reload
                                  //       v110=事件缓存 v8 + lastSeen 不提前提交（治译文不刷新）
                                  //       v49=去掉页面 head 里标注统计用途的中文注释（源码不再出现「统计」字样）
                                  //       v48=事件点击埋点：openEvent 上报 open_event 事件（带 label）
                                  //       v47=补录漏掉的通用场景宿舍事件 rindorm6to9 / futabadorm6to9
                                  //       v46=修复中文模式搜索误命中英文错过文案（搜 dorm 命中「这就是生活」）
                                  //       v45=tsuneyospring3 中文标题 這丕昰義 -> 這丕昰莪（義加笔过多，改加 3 画的莪）
                                  //       v44=tsuneyospring3 中文标题 -> 這丕昰義
                                  //       v43=tsuneyospring3 标题 TH15 15NT M3 -> 這丕昰義（中文 leet：形近异体替换）
                                  //       v42=字面方括号补充 [xxx] 漏译修补（16 处）
                                  //       v41=「God of XXX」称号统一译为「XX之神」（13 个神名 / 341 处）
                                  //       v40=全库密文破解收尾：凯撒 5 处 + 格式统一（en 补明文/全角改半角）
                                  //       v39=chapthree2 凯撒密文 zdnh xs -> wake up（13 行）
                                  //       v38=重做 springend1 补丁：保持原文件 2 空格缩进 + LF（上次 indent=1 导致整文件 diff）
                                  //       v37=阿拉伯语行补原文+括号译文；过滤 $ renpy.config.rtl
                                  //       v36=修 [[ 多一个方括号（Ren'Py 反转义）+ [REDACTED] 译为中文
                                  //       v35=日文行全量改为「原文 + 半角括号中文」（77 处）
                                  //       v34=修正 86 处说话人 id 泄漏进正文（six/Maki/??? 等）
                                  //       v33=运行时数据去掉 _ 前缀（missed_zh.json / zh_titles.json），避开 Jekyll 过滤
                                  //       v32=sweetmeats 统一为「糖果」（朱生豪莎译）；标题同步为麦鲸记（给我的海豚的糖果）
                                  //       v31=预载并发改为自适应(按实测耗时 2~12 自动调)，修 fetchEvent 失败卡死泵
                                  //       v30=慢网图片优化：预载让路+后台逐张预取+异步解码；SW 图片缓存加固
                                  //       v29=历史版本事件内「上一个/下一个」改组内闭环（只在本版本列表内走，头尾禁用）
                                  //       v28=图片加载自愈：img onerror 换 URL 重试 + SW 只缓存真图片、不再吐空 504
                                  //       v27=加 .nojekyll 让 Pages 跳过 Jekyll（修 _ 前缀文件被过滤）+ 上下文忘了更新
                                  //       v26=删除 guide_i18n.html（已转正为 guide.html）；sw.js PRECACHE 只留 guide.html
                                  //       v25=HTML/其它资源改网络优先(1.2s超时回退缓存)，刷新一次即生效，不再需要手动清缓存
                                  //       v24=guide_i18n 转正为 guide.html（正式发布）
                                  //       v23=切语言保持正文阅读位置（锚点行）
                                  //       v22=上下事件导航标题随语言切换：补齐 prev/next 的 label
                                  //       v21=短信三级页也回顶部 + 与事件一致清空 curCat（返回列表回顶部）
                                  //       v20=预载完成自动重绘时豁免回顶部（_skipScrollTop），避免打断阅读
                                  //       v19=撤销误加的内嵌 Zalgo 字体（v15 是刻意移除）+ 正式页换页回顶部
                                  //       v18=ayanedorm20 英文改 bonus=True 真名 Still Young（bonus 规则：True=非和谐）
                                  //       v17=正式页 guide.html 同步换页回顶部修复（与 i18n 页同一份）
                                  //       v16=页面英文 title 统一改 avn 真名（22 条，中英对齐）
                                  //       v15=移除内嵌 Zalgo 字体，乱码行统一改为「原文 + 半角括号中文」
                                  //       v14=短信标题/面包屑随语言切换（_itemByLabel 补索引 c.sms；openSms meta 挂 data-lab）
                                  //       v13=历史版本事件/首页等换页后回到顶部（原来保留原滚动位置）
                                  //       v12=25 条专名：知名/历史人物译出、造语按理解译、编号不动
                                  //       v11=i18n 页内嵌标题刷新（Number Girl->编号女孩）
                                  //       v10=中文标题全量内嵌（ZH_TITLES_BUILTIN），events json 移除 title_zh
                                  //       v9=字体改为 data URI 内嵌(22KB base64)+独立字体族 LilZalgoCJK，彻底消除路径依赖
                                  //       v8=自托管 Noto Sans SC 子集修中文 Zalgo(16KB,含 CJK+U+0300-036F 全组合符),国内离线可用
                                  //       v7=CJK+组合符字形兜底：.content 加 LilCjk @font-face(unicode-range)，修中文 Zalgo 显示缺字形方框
                                  //       v6=事件缓存 lil-evt-v6→v7（+两个页面同步硬编码缓存名），修 roomwithclocks 中文译文不刷新
                                  // ⚠️ 铁律：每改一次 guide.html / guide_i18n.html 就必须 +1（v3→v4→…），
                                  // 否则浏览器一直吃 SW 缓存的旧 HTML，用户必须手动清缓存才能看到改动。
                                  // 历史：v3=_syncEvtCache 缓存失效+undefined/滚动修复；
                                  //       v4=「错过时显示」红字中文三态切换（missTxt/missHtml/missOf + ZH_MISSED）
                                  //          + 正文过滤 rpy `label xxx:` 声明行（stripLeadingCode）。
// 保留首次访问尚未被 SW 接管时的离线入口。之后测试页优先使用独立副本。
const PRECACHE_HTML = ['guide.html', 'guide_test.html', 'context/sms_skeletons.json'];
// 测试页单独校验、单独保存离线副本。正式页继续使用原来的 DOC、EVT 键。
const CACHE_TEST = 'lil-test-v1';
const GUIDE_PAGE = new URL('guide.html', self.registration.scope).pathname;
const TEST_PAGE = new URL('guide_test.html', self.registration.scope).pathname;
const GUIDE_CONTEXT = new URL('context/', self.registration.scope).pathname;
const IMG_RE = /\.(?:webp|png|jpe?g|gif|avif|svg|bmp|ico|webm|mp4|mov)(?:[?#]|$)/i;
const EVENT_RE = /\/context\/events\/[^?#]+\.json(?:[?#]|$)/i;
const MANIFEST_RE = /\/context\/events\/evtver\.json(?:\?[^#]*)?$/i; // 版本清单：绕过 SW 缓存，页面用 no-store 直连最新

function isHtmlShell(url) {
  const p = url.pathname;
  return p.endsWith('.html') || p === '/' || p === '';
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE_DOC);
    // 安装即预缓存深色 HTML：v4 接管后首次点开即缓存命中，零网络等待、零白闪。
    // 已缓存则跳过，避免重复预缓存 1.3MB 的 guide.html。
    const _to = new Promise(res => setTimeout(() => res(null), 8000));   /* 安装超时 */
    await Promise.all(PRECACHE_HTML.map(async (u) => {
      if (await c.match(u)) return;
      try {
        const r = await Promise.race([ fetch(u, { cache: 'reload' }), _to ]);   /* 绕过 HTTP 缓存 + 8s 超时 */
        if (r && r.status === 200) await c.put(u, r.clone());
      } catch (_) {}
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 只清理本项目旧版本，避免测试页升级时清空同源其他项目的缓存。
    // v8 起缓存名稳定、不再 bump；译文失效靠 guide.html 开机精准删条目，不在此清。
    const KEEP = new Set([CACHE_IMG, CACHE_EVT, CACHE_DOC, CACHE_TEST]);
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => /^lil-(?:doc|evt|nav|test)-v\d+$/.test(k) && !KEEP.has(k)).map(k => caches.delete(k)));
    await self.clients.claim();
    /* ⚠️ v210（2026-12-18）：这里绝不能再 await w.navigate(w.url)。
       在 activate 的 waitUntil 里 navigate 受控窗口，导航会和激活流程互相等待形成死锁：
       本地用真实 guide.html + 模拟 GitHub Pages(max-age=600) 复现，导航请求已到服务器，
       但新文档永远不提交，整页卡死、脚本无响应（Runtime.evaluate 永不返回），
       用户只能反复手动刷新才可能挣脱 —— 这就是「每次要手动刷新三下才加载出新东西」的根因。
       自动重载改由页面侧 controllerchange → location.reload() 完成（v111 起页面已有该监听）：
       claim() 触发 controllerchange，页面自己重载一次，拿到本版新缓存里的新 HTML。 */
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 仅处理同源（google 统计等跨域跳过）

  const isPage = url.pathname === GUIDE_PAGE || url.pathname === TEST_PAGE;
  const isData = url.pathname.startsWith(GUIDE_CONTEXT) && url.pathname.endsWith('.json');
  const isTest = url.pathname === TEST_PAGE || (isData && url.searchParams.has('guide_test'));
  if (isPage || (isData && (isTest || url.searchParams.has('guide')))) {
    const result = loadGuide(req, url, isPage, isTest);
    e.respondWith(result.then(r => r.response));
    e.waitUntil(result.then(r => r.saved));
    return;
  }

  // 版本清单绕过 SW：不进任何缓存，由页面用 no-store 直连拿最新（保证开机比对永远新鲜）
  if (MANIFEST_RE.test(url.pathname)) return;

  if (IMG_RE.test(url.pathname))   return e.respondWith(cacheFirstImg(req));   // 图片仓库已拆分：带旧 key 别名，避免重新下载
  if (EVENT_RE.test(url.pathname)) return e.respondWith(cacheFirst(req, CACHE_EVT));
  // HTML 外壳 + sw.js + context/missed_zh.json 等：网络优先（1.2s 超时回退缓存）。
  // 目的：普通用户「刷新一次」就能看到新内容，不需要任何开发者工具操作。
  return e.respondWith(cacheFirstDoc(req, CACHE_DOC));   // 缓存优先（bump 即换新缓存=自动失效），彻底消除「永远慢一拍」
});

// 普通打开走条件请求。F5 用独立网络地址绕开旧边缘缓存，离线键始终只有一份。
// 不用超时竞速返回旧页，否则在慢网上刷新仍会落后一版。
async function loadGuide(req, url, isPage, isTest) {
  const mainCache = EVENT_RE.test(url.pathname) ? CACHE_EVT : CACHE_DOC;
  const cacheName = isTest ? CACHE_TEST : mainCache;
  const key = url.origin + url.pathname;
  if (isPage && (req.cache === 'reload' || req.cache === 'no-cache')) {
    url.searchParams.set('_refresh', Date.now());
  }
  let response;
  try {
    // 临时刷新地址不进入 HTTP 缓存，只保留下面的固定离线键。
    const fresh = isPage ? url.searchParams.has('_refresh') : url.searchParams.get(isTest ? 'guide_test' : 'guide') !== '1';
    response = await fetch(url.href, {cache: fresh ? 'no-store' : 'no-cache', signal: req.signal});
  } catch (_) {}
  if (response && response.status === 200) {
    const copy = response.clone();
    const saved = caches.open(cacheName).then(c => c.put(key, copy)).catch(() => {});
    return {response, saved};
  }
  // 保留真正的 404，防止已删除的事件重新出现。只有断网或服务器故障才兜底。
  if (!response || response.status >= 500) {
    try {
      const cached = await caches.match(key, {cacheName});
      if (cached) return {response: cached};
      // 测试页首次接管前的离线副本位于主缓存。
      if (isTest) {
        const legacy = await caches.match(key, {cacheName: mainCache});
        if (legacy) return {response: legacy};
      }
    } catch (_) {}
  }
  return {response: response || new Response('', {status: 504})};
}

/* 判断响应是否真的是媒体：没有 content-type、或既不是 image/* 也不是 video/* 一律视为坏响应。
   （video/* 是 2026-09-28 补的：扩展包里的 webm 动画要走同一条缓存链路，否则每次都被当坏图回源。）
   目的：防止「200 但内容是 HTML 错误页/空响应」被当图片缓存下来，之后一直吐坏图。 */
function isGoodImage(res) {
  if (!res || res.status !== 200) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct) return true;
  return ct.indexOf('image/') === 0 || ct.indexOf('video/') === 0;   // webm/mp4 也算好响应
}

/* ===== 图片仓库拆分后的兼容层（2026-10-03）=====
   图片实体已移到 https://github.com/anchorfly/lessons-in-love-pic （目录 pic/），
   站内路径统一为同源 `pic/…`。为了**不浪费用户已有的 5GB 图片缓存**：
     ① 新 key 命中 → 直接用
     ② 旧 key（游戏图片/…）命中 → 秒回 + 迁移条目到新 key（一次性，越用越少）
     ③ 都没有 → 去图片仓库取，按新 key 缓存
   ⚠️ CACHE_IMG 永远不要 bump：bump 会整表清空，等于让所有人重下 5GB。 */
const IMG_REPO_BASE = 'https://anchorfly.github.io/lessons-in-love-pic/';
const IMG_OLD_DIR = '游戏图片';

function _imgParts(req) {
  const u = new URL(req.url);
  const m = u.pathname.match(/^(.*?)\/pic\/(.+)$/);
  if (!m) return null;
  return { origin: u.origin, prefix: m[1], rest: m[2] };
}
function _imgOldReq(req) {
  const p = _imgParts(req);
  if (!p) return null;
  return new Request(p.origin + p.prefix + '/' + IMG_OLD_DIR + '/' + p.rest, { method: 'GET' });
}
function _imgRepoUrl(req) {
  const p = _imgParts(req);
  if (!p) return null;
  return IMG_REPO_BASE + 'pic/' + p.rest;
}

async function cacheFirstImg(req) {
  let c = null, hit = null;
  try {
    c = await caches.open(CACHE_IMG);
    hit = await c.match(req);
    if (hit && isGoodImage(hit)) return hit;
    // ② 旧 key 别名：迁移前缓存的那份，直接复用，避免重新下载
    //    ⚠️ 带版本戳（?v=…）的请求**必须跳过**：那正是「内容换过、要绕开旧缓存」的请求，
    //       走别名会把迁移前的老图搬进新 key（2026-10-28 实测 saradate9 还是老图）。
    const oldReq = new URL(req.url).search ? null : _imgOldReq(req);
    if (oldReq) {
      const old = await c.match(oldReq);
      if (old && isGoodImage(old)) {
        try { await c.put(req, old.clone()); await c.delete(oldReq); } catch (_) {}
        return old;
      }
    }
    // ③ 回图片仓库取
    const target = _imgRepoUrl(req);
    const res = await fetch(target || req, target ? { mode: 'cors' } : undefined);
    if (res && res.status === 200 && isGoodImage(res)) { try { c.put(req, res.clone()); } catch (_) {} }
    return res;
  } catch (e) {
    if (hit) return hit;                 // 取失败但缓存里有（哪怕不是好图）→ 有总比没有强
    return fetch(req).catch(function () { throw e; });
  }
}

/* HTML 外壳：缓存优先（2026-10-03 改）。
   为什么不用 netFirst：实测证据 —— 网络慢时 netFirst 的 4s 超时会**先返回旧缓存**，
   而网络在后台完成后才更新缓存 ⇒ **每次打开都比线上慢一个版本**。
   用户反复报「推了但线上没变」就是这个原因（实测缓存里已是新文件、页面却是旧的）。

   为什么缓存优先是安全的：本项目铁律「改 HTML 必须 bump CACHE_DOC」——
   bump 会新建一张缓存、install 阶段预缓存新 HTML ⇒ 新版必命中、旧版自然作废。
   于是既没有「慢一拍」，也依旧「刷新一次就是新内容」。 */
async function cacheFirstDoc(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;                    // 命中即秒回，零等待
  /* ⚠️ 这里**不能**用强制回源（cache: 'reload'）。
     那是绕过 HTTP 缓存重新下载，而 guide.html 有 1.4MB —— 若 install 预缓存
     因 8s 超时没填上新缓存，页面这次请求就会触发一次同样的 1.4MB 强制下载，
     表现为「更新后第一次请求直接卡住」。
     普通 fetch 可以用 HTTP 缓存，快得多；「拿到真·最新 HTML」的职责交给
     install 预缓存（它在后台跑，不阻塞页面）。 */
  /* no-cache = 带条件请求重新校验：内容没变回 304（几乎零流量），变了才真下载。
     不能用 'reload'（强制重下 1.4MB，弱网下卡住），
     也不能用默认（直接吃 HTTP 缓存的 max-age=600 旧 HTML → 刷很多次才更新）。 */
  const net = await fetch(req, { cache: 'no-cache' });
  if (net && net.status === 200) { try { c.put(req, net.clone()); } catch (_) {} }
  return net;
}

async function cacheFirst(req, name, isImg) {
  /* ⚠️ caches.open / match 也必须在 try 内：一旦 reject（配额、存储异常等），
     respondWith 收到 rejected promise 会被浏览器当成网络错误 → 图片直接碎且不回源。
     这里任何缓存层异常一律降级为直接走网络。 */
  let hit = null;
  try {
    const c = await caches.open(name);
    hit = await c.match(req);
    if (hit && !(isImg && !isGoodImage(hit))) return hit;   // 命中坏条目则视为 miss，回源
    try {
      const res = await fetch(req, { cache: 'reload' });   /* 事件 JSON 也绕过 HTTP 缓存 */
      if (res && res.status === 200 && !(isImg && !isGoodImage(res))) c.put(req, res.clone());
      return res;
    } catch (err) {
      if (isImg) throw err;      // 图片：交浏览器原生处理 + 触发页面 onerror 重试
      return hit || new Response('', { status: 504 });
    }
  } catch (e) {
    return fetch(req);           // 缓存层出问题：直接回源，绝不返回空响应
  }
}

async function swr(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  const net = fetch(req).then(res => {
    if (res && res.status === 200) c.put(req, res.clone());
    return res;
  }).catch(() => hit);
  return hit || net;
}

/* 网络优先 + 超时回退缓存（v25）：
   先发网络请求，timeout 毫秒内回来就用网络的（= 最新内容），并顺手更新缓存；
   超时/失败则用缓存（离线可用）；既没网络又没缓存才 504。
   ⚠️ 这是「改完刷新一次就生效」的关键：旧版 swr 会先吐旧缓存，导致必须刷新两次。 */
async function netFirst(req, name, timeout) {
  const c = await caches.open(name);
  const net = fetch(req).then(res => {
    if (res && res.status === 200) c.put(req, res.clone());
    return res;
  }).catch(() => null);
  const hit = await c.match(req);
  const win = await Promise.race([
    net,
    new Promise(r => setTimeout(() => r(null), timeout || 1200))
  ]);
  if (win) { if (win.status === 200 || !hit) return win; }   // 网络成功（或没缓存可用）→ 用网络
  if (hit) return hit;                                        // 网络慢/非 200 → 回退缓存
  const late = await net;                                     // 没缓存：继续等网络
  return late || new Response('', { status: 504 });
}
