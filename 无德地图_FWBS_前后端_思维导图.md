---
title: 无德地图 FWBS
mindmap-plugin: markdown
---

# 无德地图 FWBS

## 前端

### 总输入 / 总输出

- 输入
  - `stat_data` 地图变量
  - 浏览器 DOM 与 iframe 宿主尺寸
  - 用户交互: 搜索、点击、双击、拖拽、缩放、切换
- 输出
  - 可交互地图界面
  - 图层 / 视角 / 缩放切换结果
  - 信息面板、搜索建议、选中态、雾效与网格

### 入口与宿主上下文

- General IO
  - 输入: 页面加载时机、`Mvu` 初始化状态、静态 DOM
  - 输出: 首屏渲染前可用的运行上下文
- 叶子函数
  - `init()`：输入 `waitGlobalInitialized('Mvu')` 与 `getMapData()`；输出 `bindStaticEvents()` 已绑定、`state` 已初始化、首屏 `renderMap()` 已执行

### 状态与尺度模型

- General IO
  - 输入: 当前 `z`、`zoomIndex`、窗口高度、`window.__spacetimeMapState__`
  - 输出: 单例 `state`、缩放标签、基准层推导结果、地图最大高度
- 叶子函数
  - `getState()`：输入 `window.__spacetimeMapState__`；输出 单例状态对象
  - `getOverlayScaleByDepth(depth)`：输入 overlay 深度；输出 投影缩放倍率
  - `safeMod(n, m)`：输入 数值与模数；输出 安全取模值
  - `getScaleLevel(z)`：输入 `z`；输出 `0..9` 缩放等级
  - `getZGroupBase(z)`：输入 `z`；输出 所属基准层
  - `getBaseByZ(z)`：输入 `z`；输出 坐标倍率
  - `getScaleLabel(z)`：输入 `z`；输出 显示标签
  - `getCurrentZoom()`：输入 `state.zoomIndex`；输出 当前屏幕缩放倍率
  - `getHostViewportHeight()`：输入 `top.innerHeight / window.innerHeight`；输出 宿主高度
  - `syncMapMaxHeight()`：输入 宿主高度；输出 `--map-max-height` CSS 变量

### 地图数据标准化

- General IO
  - 输入: `mapData`、视角节点、环境层、动物层、当前 `state`
  - 输出: 标准化视角集合、可用图层列表、默认中心坐标、合法 `state`
- 叶子函数
  - `getMapData()`：输入 `getAllVariables().stat_data`；输出 `mapData | null`
  - `isViewpointCandidate(candidate)`：输入 任意对象；输出 是否可当视角节点
  - `getViewList(mapData)`：输入 地图数据；输出 过滤后的视角字典
  - `getAvailableViewIds(mapData)`：输入 地图数据；输出 视角 ID 列表
  - `getSelectedViewId(mapData)`：输入 地图数据与 `state.selectedViewId`；输出 当前有效视角 ID
  - `getViewDisplayName(mapData, viewId)`：输入 地图数据与视角 ID；输出 视角显示名
  - `getActiveView(mapData)`：输入 地图数据；输出 当前生效视角对象
  - `getAvailableZList(mapData)`：输入 地图数据；输出 存在环境数据的 `z` 列表
  - `getAvailableBaseZList(mapData)`：输入 地图数据；输出 基准层列表
  - `getAvailableScaleLevelsForBase(mapData, baseZ)`：输入 地图数据与基准层；输出 可用缩放等级列表
  - `pickClosestScale(availableScales, targetScale)`：输入 候选缩放与目标缩放；输出 最近可用缩放
  - `getBaselineLayerName(mapData, z)`：输入 地图数据与 `z`；输出 基准层名称
  - `getBaseSelectorLabel(rawName, baseZ)`：输入 原始层名与基准层；输出 按钮标签
  - `getLayerName(mapData, z)`：输入 地图数据与 `z`；输出 完整图层名
  - `getDefaultCenter(view, z)`：输入 视角对象与 `z`；输出 默认中心 `{x, y}`
  - `ensureStateWithMap(mapData)`：输入 地图数据与当前 `state`；输出 被修正到合法范围的 `state`

### 实体提取与跨层投影

- General IO
  - 输入: `mapData`、目标 `z`、当前视角、overlay 深度、当前 zoom
  - 输出: 当前层实体列表、跨层映射坐标、渲染优先级与层叠偏移
- 叶子函数
  - `getEntitiesForZ(mapData, z)`：输入 地图数据与目标层；输出 当前层实体数组
  - `mapPointBetweenAdjacentZ(x, y, fromZ, toZ)`：输入 坐标与前后层级；输出 映射后坐标
  - `getOverlayVisualScale(depth)`：输入 overlay 深度；输出 图标视觉缩放倍率
  - `getCharOpacity(overlay, depth)`：输入 是否 overlay 与深度；输出 字符透明度
  - `getEntityRenderPriority(type)`：输入 实体类型；输出 基础优先级
  - `getRenderZIndex(meta)`：输入 渲染元数据；输出 最终 `z-index`
  - `getStackRenderOffset(index, orbitCount, totalSize)`：输入 层叠下标与规模；输出 偏移 `{x, y}`
  - `annotateRenderMeta(metas)`：输入 待渲染元数据数组；输出 补齐层叠信息后的 `metas` 与 `state.renderGroups`

### 渲染链

- General IO
  - 输入: `mapData`、`state`、容器宽高、实体元数据
  - 输出: Toolbar、Grid、Fog、World、Info Panel、`renderIndex`
- 叶子函数
  - `setInfoPanelHtml(html, isEmpty)`：输入 HTML 与空态标志；输出 更新后的信息面板
  - `showEmptyInfo()`：输入 无；输出 默认空态提示
  - `updateToolbar(mapData)`：输入 地图数据与当前状态；输出 已刷新按钮、菜单、状态芯片
  - `updateGrid()`：输入 当前中心与 zoom；输出 重新计算后的网格背景
  - `updateFog(mapData)`：输入 地图数据与当前视角；输出 重新计算后的雾效
  - `shouldRenderByDistance(...)`：输入 实体坐标与中心；输出 是否通过距离裁剪
  - `shouldRenderOnScreen(...)`：输入 屏幕坐标与容器尺寸；输出 是否通过屏幕裁剪
  - `buildNode(meta)`：输入 渲染元数据；输出 单个实体 DOM 节点
  - `renderMap()`：输入 当前 `mapData/state`；输出 完整地图重绘结果

### 导航与搜索

- General IO
  - 输入: 搜索词、目标 `z` / 基准层 / 缩放等级 / 视角、当前中心坐标
  - 输出: 新中心坐标、新 `selectedZ` / `selectedViewId`、搜索建议、定位结果
- 叶子函数
  - `recenterToDefaultForCurrentZ()`：输入 当前视角与 `selectedZ`；输出 视角默认中心
  - `switchToZ(newZ, mode)`：输入 目标 `z` 与模式；输出 当前层切换结果
  - `switchToBaseZ(baseZ, mode)`：输入 目标基准层与模式；输出 目标基准层中的适配 `z`
  - `switchToScaleLevel(scaleLevel, mode)`：输入 缩放等级与模式；输出 当前基准层中的目标 `z`
  - `switchToView(viewId, mode)`：输入 视角 ID 与模式；输出 视角切换结果
  - `zoomIn()`：输入 当前 `zoomIndex` / `selectedZ`；输出 更高 zoom 或更细粒度层
  - `zoomOut()`：输入 当前 `zoomIndex` / `selectedZ`；输出 更低 zoom 或更粗粒度层
  - `parseCoordinateInput(text)`：输入 坐标文本；输出 `{x, y, z?}` 或 `null`
  - `buildSearchSuggestions(mapData, keyword)`：输入 地图数据与关键词；输出 建议词列表
  - `hideSearchSuggestions()`：输入 无；输出 建议菜单关闭
  - `refreshSearchSuggestions(keyword, shouldOpen)`：输入 关键词与开闭标志；输出 更新后的建议菜单
  - `handleSearchSubmit()`：输入 当前搜索框值；输出 坐标定位 / 图层切换 / 视角切换 / 名称搜索结果

### 选择与命中测试

- General IO
  - 输入: 实体 key、点击坐标、`renderIndex`、`renderGroups`
  - 输出: 当前选中项、穿透顺序、信息面板详情、定位后的中心点
- 叶子函数
  - `applySelection(key, options)`：输入 实体 key 与是否重排；输出 被应用的选中态
  - `clearSelection(options)`：输入 是否重排；输出 已清空的选中态
  - `resetHitCycle()`：输入 无；输出 已重置的穿透循环状态
  - `cycleSelectAtPoint(clientX, clientY)`：输入 点击坐标；输出 是否成功命中并切换选中项
  - `locateAtPoint(clientX, clientY)`：输入 双击坐标；输出 是否成功定位到实体

### 事件绑定与用户 IO

- General IO
  - 输入: DOMReady、按钮点击、输入框事件、pointer 事件、window resize
  - 输出: 用户动作到地图行为的完整映射
- 叶子函数
  - `bindStaticEvents()`：输入 各类 DOM 节点与事件；输出 完整事件绑定网络

## 后端

### 总输入 / 总输出

- 输入
  - 地图原始变量 `stat_data`
  - `initvar.txt` 初始值
  - 世界书条目与 AI 提示词模板
  - 最新助理楼层
  - 自定义 API 配置
  - 酒馆事件与脚本变量
- 输出
  - 可注册 / 可校验的数据结构
  - AI 二次解析提示词与模型连接结果
  - 数据处理脚本的写回结果
  - 自动补齐后的消息楼层

### 数据结构与初始化模板

- General IO
  - 输入: `schema.js`、`initvar.txt`、MVU 注册入口
  - 输出: 规范化的地图变量结构与开局默认值
- 叶子函数 / 叶子构造
  - `z.object({...}).prefault({})`：输入 四个顶层子 schema；输出 根级 Schema
  - `registerMvuSchema(Schema)`：输入 根 Schema；输出 MVU 已注册的变量结构
  - `z.record(z.string().describe('视角名'), z.object(...).prefault({})).prefault({})`：输入 视角名与视角对象；输出 视角记录 schema
  - `x: z.coerce.number().prefault(0)`：输入 任意可转数值的 x；输出 number x
  - `y: z.coerce.number().prefault(0)`：输入 任意可转数值的 y；输出 number y
  - `z: z.coerce.number().refine(...).prefault(0)`：输入 任意可转数值的 z；输出 满足 10 倍数约束的 z
  - `层名: z.string().prefault('未命名基准层')`：输入 层名文本；输出 标准化层名
  - `待处理的跨层变化: z.record(...).prefault({})`：输入 任务字典；输出 跨层变化记录
  - `环境 z/y/x 三层 z.record(...).prefault({})`：输入 三维坐标映射；输出 环境网格结构
  - `动物 z/y/x 三层 z.record(...).prefault({})`：输入 三维坐标映射；输出 动物网格结构
  - `名字/描述/svg/svg代码数据 的 z.string().prefault(...)`：输入 各字段文本；输出 带默认值的字段
  - `initvar.txt`：输入 开局视角、基准层、环境、动物样例；输出 合法初始 `stat_data` 形状

### AI 提示词条目筛选与模板渲染

- General IO
  - 输入: 世界书条目、`plot_keywords`、`update_keywords`、聊天变量、目标回复
  - 输出: 被筛中的条目、渲染后的 prompts、标准化后的 `TargetReply`
- 叶子函数
  - `getEntryLabel(entry)`：输入 世界书条目；输出 条目标签
  - `normalizeKeywords(value)`：输入 字符串 / 数组；输出 关键字数组
  - `matchesKeywordList(text, keywords)`：输入 文本与关键字数组；输出 是否命中
  - `isPlotEntry(entry, settings)`：输入 条目与设置；输出 是否为 plot 条目
  - `isUpdateEntry(entry, settings)`：输入 条目与设置；输出 是否为 update 条目
  - `normalizeTemplate(source)`：输入 模板字符串；输出 兼容 lodash 语法的模板
  - `hasLodashTemplateSyntax(source)`：输入 模板字符串；输出 是否包含模板语法
  - `buildTemplateGetvar(variables)`：输入 聊天变量；输出 `getvar()` 访问函数
  - `renderPromptTemplate(source, variables)`：输入 模板与变量；输出 渲染后的 prompt
  - `buildTargetReplyContent(targetReply)`：输入 清洗后的正文；输出 `<TargetReply>...</TargetReply>`
  - `extractTargetReply(message)`：输入 最新楼层文本；输出 去掉思维链 / 旧变量块 / 占位标签后的正文

### 世界书聚合与 Prompt 组装

- General IO
  - 输入: 绑定的世界书、世界书条目、设置、目标回复、聊天变量
  - 输出: 去重后的世界书名、待注入条目、`system prompts`、`ordered_prompts`
- 叶子函数
  - `collectBoundWorldbookNames()`：输入 角色卡主/附加世界书、聊天世界书、全局世界书；输出 去重后的世界书名数组
  - `collectSecondaryPromptEntries(settings)`：输入 当前设置；输出 待注入条目列表
  - `buildSecondarySystemPrompts(entries, settings, variables)`：输入 条目、设置、聊天变量；输出 `system prompt` 字符串数组
  - `getSecondaryParserBuiltinPromptOrder(settings)`：输入 当前设置；输出 酒馆内置 prompt 顺序
  - `buildPromptMessages(entries, settings, targetReply, variables)`：输入 条目、设置、目标回复、聊天变量；输出 `ordered_prompts`

### 自定义 API 与模型发现

- General IO
  - 输入: API URL、API Key、HTTP 响应、JSON payload
  - 输出: 标准化 URL、候选 `/models` URL、模型列表、错误详情
- 叶子函数
  - `sanitizeApiUrlInput(apiurl)`：输入 API URL 文本；输出 清洗后的 URL
  - `toCanonicalHttpUrl(value)`：输入 URL 文本；输出 标准化 URL
  - `normalizeOpenAiLikeApiUrl(apiurl)`：输入 OpenAI-like URL；输出 归一到 `chat/completions` 的 URL
  - `buildSecondaryParserCustomApi(settings)`：输入 当前设置；输出 `{apiurl, key, model, source}`
  - `normalizeModelList(models)`：输入 原始模型列表；输出 去重后的模型名数组
  - `splitApiUrlParts(apiurl)`：输入 API URL；输出 `{base, search}`
  - `buildModelListUrls(apiurl)`：输入 API URL；输出 候选模型列表 URL 数组
  - `collectModelArrays(payload, collector, depth)`：输入 JSON payload；输出 被收集的候选模型数组
  - `extractModelIds(payload)`：输入 JSON payload；输出 模型 ID 数组
  - `getResponseErrorDetail(response, payload, text)`：输入 HTTP 响应与文本；输出 错误详情
  - `getPayloadErrorDetail(payload)`：输入 JSON payload；输出 payload 内错误说明
  - `buildModelListHeaderCandidates(key)`：输入 API Key；输出 鉴权头候选数组
  - `requestModelListFromUrlWithHeaders(url, headers)`：输入 URL 与 headers；输出 该 URL 下解析出的模型列表
  - `requestModelListFromUrl(url, key)`：输入 URL 与 Key；输出 多种鉴权方式尝试后的模型列表
  - `fetchModelListFromApi(settings)`：输入 当前设置；输出 首个成功拿到的模型列表结果

### 面板读写与连接测试

- General IO
  - 输入: 面板 DOM、运行时状态、模型关键字、当前设置
  - 输出: 面板当前值、模型下拉内容、状态文本、连接测试结果
- 叶子函数
  - `loadSecondaryParserSettings()`：输入 脚本变量；输出 当前 settings
  - `saveSecondaryParserSettings(patch)`：输入 设置补丁；输出 保存后的 settings
  - `getSecondaryParserScriptDomId()`：输入 `getScriptId()/getScriptName()`；输出 唯一 DOM ID
  - `setSecondaryParserStatus(message)`：输入 状态文本；输出 已更新的 `runtime.last_status`
  - `isSecondaryParserGenerationEventSuppressed()`：输入 抑制截止时间；输出 是否处于抑制期
  - `truncateText(text, limit)`：输入 文本与长度；输出 截断文本
  - `readPanelSettings()`：输入 面板表单控件；输出 当前面板 settings
  - `applySettingsToPanel(settings)`：输入 设置对象；输出 已回填的控件
  - `refreshSecondaryParserPanel()`：输入 runtime 与 DOM；输出 已刷新的状态 / 预览 / 摘录 / 模型视图
  - `getFilteredModelItems(query)`：输入 模型搜索词；输出 过滤后的模型数组
  - `renderModelPicker($panel)`：输入 面板节点；输出 重新生成的模型选择面板
  - `syncModelPickerButton($panel)`：输入 面板节点；输出 与开闭状态一致的按钮文案
  - `showModelPicker($panel)`：输入 面板节点；输出 显示中的模型选择器
  - `hideModelPicker($panel)`：输入 面板节点；输出 隐藏中的模型选择器
  - `syncTavernPresetOptions($panel)`：输入 面板节点；输出 同步后的 world_info / user_input 选项状态
  - `mountSecondaryParserPanel()`：输入 当前脚本 ID、默认设置、运行时状态；输出 已挂载的二次解析面板
  - `buildConnectionTestPrompts()`：输入 无；输出 只要求回复 `OK` 的测试 prompts
  - `isModelInList(model, models)`：输入 模型名与模型列表；输出 是否命中
  - `testSecondaryParserConnection(settings)`：输入 当前设置；输出 连接测试结果对象
  - `secondaryParserLoadModels()`：输入 当前面板设置；输出 已加载并展示的模型列表
  - `secondaryParserTestConnection()`：输入 当前面板设置；输出 连接测试结果
  - `secondaryParserPreviewEntries()`：输入 当前面板设置；输出 预览条目与统计结果

### 数据处理脚本与回写链

- General IO
  - 输入: 最新助理楼层、目标正文、世界书条目、聊天变量、脚本设置
  - 输出: 生成配置、二次解析文本、回写后的楼层数据、占位标签补齐结果
- 叶子函数
  - `buildGenerateRawConfig(settings, orderedPrompts)`：输入 设置与 prompts；输出 `generateRaw` 配置对象
  - `runSecondaryVariableParse({ manual, reason })`：输入 手动/自动标志与触发原因；输出 二次解析文本，并把 `nextMessageData` 回写到最新楼层
  - `ensureMapPlaceHoldTagAtEnd(messageText)`：输入 最新楼层文本；输出 带 `<MapPlaceHoldImpl/>` 的新文本或 `null`
  - `appendMapPlaceHoldTagToLatestMessage(options)`：输入 手动/自动标志；输出 必要时已写回的楼层文本

### 生命周期、按钮与调试接口

- General IO
  - 输入: 按钮点击、`GENERATION_ENDED`、`VARIABLE_UPDATE_ENDED`、`window` 调试调用
  - 输出: 自动二次解析调度、旧按钮清理、调试 API
- 叶子函数
  - `bindSecondaryParserButtons()`：输入 无；输出 已注册的运行/预览按钮
  - `removeLegacySecondaryParserButtons()`：输入 无；输出 已清理的旧按钮
  - `bindSecondaryParserLifecycle()`：输入 生成结束与变量更新结束事件；输出 “正文结束 -> 等变量更新 -> 二次解析” 的联动链
  - `exposeSecondaryParserDebugApi()`：输入 无；输出 `window.MvuSecondaryParser` 调试接口
