---
title: 无德地图 FWBS 脑图版
mindmap-plugin: markdown
---

# 无德地图

## 前端
### 输入: 用户 `click/input/drag/resize/switch` 事件、`stat_data`、DOM、宿主窗口尺寸
### 输出: 地图显示、工具栏显示、信息面板显示、层级/视角切换结果

### 启动与宿主
#### 输入: 页面加载时机、`Mvu` 初始化状态、静态 DOM
#### 输出: 可运行上下文、首屏状态、首轮渲染

#### 启动入口
##### 输入: `waitGlobalInitialized('Mvu')`、`getMapData()`
##### 输出: 已初始化 `state`、已绑定事件、首屏地图

##### `init()`
###### 输入: MVU 全局可用信号、地图变量
###### 输出: 调用 `bindStaticEvents()` 与 `renderMap()`，完成首屏启动

### 顶栏与导航 <!-- markmap: fold -->
#### 输入: 搜索词、当前层、当前基准层、当前视角、当前缩放
#### 输出: 顶栏文案、下拉选项、切层/切视角/定位结果

#### 顶栏状态
##### 输入: `state.selectedZ`、`state.selectedViewId`、`state.zoomIndex`、`mapData`
##### 输出: 顶栏按钮状态、标签文案、下拉列表

##### `updateToolbar(mapData)`
###### 输入: 当前地图数据、当前状态
###### 输出: 已刷新的搜索框、层级按钮、视角菜单、缩放文案

#### 搜索入口
##### 输入: 坐标串、视角名、层名、实体名、当前地图数据
##### 输出: 搜索建议、跳转目标、定位后的中心点

##### `parseCoordinateInput(text)`
###### 输入: 字符串 `x,y[,z]`
###### 输出: `{ x, y, z? }` 或 `null`

##### `buildSearchSuggestions(mapData, keyword)`
###### 输入: 地图数据、关键字
###### 输出: 排序后的建议词数组

##### `hideSearchSuggestions()`
###### 输入: 无
###### 输出: 搜索建议菜单被关闭

##### `refreshSearchSuggestions(keyword, shouldOpen)`
###### 输入: 搜索词、是否展开建议
###### 输出: 更新后的建议菜单 DOM

##### `handleSearchSubmit()`
###### 输入: 当前搜索框文本、当前 `mapData/state`
###### 输出: 坐标定位、视角切换、图层切换或实体定位结果

#### 层级切换
##### 输入: 目标 `z`、目标基准层、目标尺度、当前状态
##### 输出: 新的 `selectedZ`、新的中心点、地图重绘

##### `recenterToDefaultForCurrentZ()`
###### 输入: 当前视角、当前 `selectedZ`
###### 输出: 回到该层默认中心点

##### `switchToZ(newZ, mode)`
###### 输入: 目标 `z`、切换模式
###### 输出: 切换后的当前层与中心点

##### `switchToBaseZ(baseZ, mode)`
###### 输入: 目标基准层、切换模式
###### 输出: 适配后的目标 `z`

##### `switchToScaleLevel(scaleLevel, mode)`
###### 输入: 目标尺度级别、切换模式
###### 输出: 当前基准层中最接近的目标 `z`

##### `switchToView(viewId, mode)`
###### 输入: 目标视角 ID、切换模式
###### 输出: 新视角、新中心点、已重绘地图

##### `zoomIn()`
###### 输入: 当前 `zoomIndex`、当前 `selectedZ`
###### 输出: 更近的缩放或更细的层

##### `zoomOut()`
###### 输入: 当前 `zoomIndex`、当前 `selectedZ`
###### 输出: 更远的缩放或更粗的层

### 地图主体 <!-- markmap: fold -->
#### 输入: 视角数据、环境层、动物层、当前层级、当前缩放
#### 输出: 地图中心、图层标签、可渲染实体、跨层投影结果

#### 全局状态
##### 输入: `window.__spacetimeMapState__`、当前窗口尺寸
##### 输出: 单例 `state`、地图高度、缩放标签、基准层判断

##### `getState()`
###### 输入: `window.__spacetimeMapState__`
###### 输出: 单例状态对象

##### `getCurrentZoom()`
###### 输入: `state.zoomIndex`
###### 输出: 当前屏幕缩放倍数

##### `getHostViewportHeight()`
###### 输入: `top.innerHeight` 或 `window.innerHeight`
###### 输出: 宿主可用高度

##### `syncMapMaxHeight()`
###### 输入: 宿主高度
###### 输出: CSS 变量 `--map-max-height`

#### 层级与尺度
##### 输入: `z`、overlay 深度、模数
##### 输出: 基准层、尺度等级、缩放标签、投影倍率

##### `safeMod(n, m)`
###### 输入: 数值、模数
###### 输出: 安全取模值

##### `getOverlayScaleByDepth(depth)`
###### 输入: overlay 深度
###### 输出: 跨层投影坐标倍率

##### `getScaleLevel(z)`
###### 输入: `z`
###### 输出: `0..9` 的尺度等级

##### `getZGroupBase(z)`
###### 输入: `z`
###### 输出: 所属基准层

##### `getBaseByZ(z)`
###### 输入: `z`
###### 输出: 坐标倍率

##### `getScaleLabel(z)`
###### 输入: `z`
###### 输出: 显示给用户的缩放标签

#### 数据标准化
##### 输入: 原始 `stat_data`
##### 输出: 合法视角集合、可用层列表、默认中心点、修正后的 `state`

##### `getMapData()`
###### 输入: `getAllVariables().stat_data`
###### 输出: `mapData` 或 `null`

##### `isViewpointCandidate(candidate)`
###### 输入: 任意对象
###### 输出: 是否能作为视角节点

##### `getViewList(mapData)`
###### 输入: 地图数据
###### 输出: 过滤后的视角字典

##### `getAvailableViewIds(mapData)`
###### 输入: 地图数据
###### 输出: 视角 ID 列表

##### `getSelectedViewId(mapData)`
###### 输入: 地图数据、`state.selectedViewId`
###### 输出: 当前有效视角 ID

##### `getViewDisplayName(mapData, viewId)`
###### 输入: 地图数据、视角 ID
###### 输出: 视角显示名

##### `getActiveView(mapData)`
###### 输入: 地图数据
###### 输出: 当前生效视角对象

##### `getAvailableZList(mapData)`
###### 输入: 地图数据
###### 输出: 可用 `z` 列表

##### `getAvailableBaseZList(mapData)`
###### 输入: 地图数据
###### 输出: 可用基准层列表

##### `getAvailableScaleLevelsForBase(mapData, baseZ)`
###### 输入: 地图数据、基准层
###### 输出: 该基准层支持的尺度级别

##### `pickClosestScale(availableScales, targetScale)`
###### 输入: 可用尺度数组、目标尺度
###### 输出: 最接近的可用尺度

##### `getBaselineLayerName(mapData, z)`
###### 输入: 地图数据、`z`
###### 输出: 基准层原始名称

##### `getBaseSelectorLabel(rawName, baseZ)`
###### 输入: 原始层名、基准层编号
###### 输出: 顶栏显示标签

##### `getLayerName(mapData, z)`
###### 输入: 地图数据、`z`
###### 输出: 当前层完整名称

##### `getDefaultCenter(view, z)`
###### 输入: 当前视角对象、目标 `z`
###### 输出: 默认中心 `{ x, y }`

##### `ensureStateWithMap(mapData)`
###### 输入: 地图数据、当前 `state`
###### 输出: 被修正到合法范围的 `state`

#### 实体与跨层
##### 输入: 当前层、环境实体、动物实体、overlay 深度、当前缩放
##### 输出: 当前层实体列表、投影坐标、透明度、堆叠顺序

##### `getEntitiesForZ(mapData, z)`
###### 输入: 地图数据、目标 `z`
###### 输出: 当前层实体数组

##### `mapPointBetweenAdjacentZ(x, y, fromZ, toZ)`
###### 输入: 原坐标、起止层
###### 输出: 相邻层映射后的坐标

##### `getOverlayVisualScale(depth)`
###### 输入: overlay 深度
###### 输出: 图标视觉缩放倍数

##### `getCharOpacity(overlay, depth)`
###### 输入: 是否 overlay、overlay 深度
###### 输出: 字符透明度

##### `getEntityRenderPriority(type)`
###### 输入: 实体类型
###### 输出: 基础渲染优先级

##### `getRenderZIndex(meta)`
###### 输入: 渲染元数据
###### 输出: 最终 `z-index`

##### `getStackRenderOffset(index, orbitCount, totalSize)`
###### 输入: 堆叠序号、环绕数、堆叠总量
###### 输出: 偏移 `{ x, y }`

##### `annotateRenderMeta(metas)`
###### 输入: 待渲染元数据数组
###### 输出: 补齐堆叠信息后的 `metas` 与 `state.renderGroups`

### 渲染系统 <!-- markmap: fold -->
#### 输入: 地图数据、状态、容器尺寸、渲染元数据
#### 输出: 地图 DOM、网格、雾效、实体节点、信息面板

#### 面板与空态
##### 输入: HTML 片段、空态标记
##### 输出: 信息面板内容

##### `setInfoPanelHtml(html, isEmpty)`
###### 输入: 信息面板 HTML、是否空态
###### 输出: 已更新的信息面板

##### `showEmptyInfo()`
###### 输入: 无
###### 输出: 默认空态提示

#### 背景层
##### 输入: 当前中心点、当前缩放、当前视角
##### 输出: 背景网格、雾效遮罩

##### `updateGrid()`
###### 输入: 当前中心点、当前缩放
###### 输出: 重新计算后的网格背景

##### `updateFog(mapData)`
###### 输入: 地图数据、当前视角
###### 输出: 重新计算后的雾效

#### 可见性裁剪
##### 输入: 实体坐标、屏幕坐标、中心点、容器宽高
##### 输出: 是否进入渲染列表

##### `shouldRenderByDistance(entityX, entityY, centerX, centerY)`
###### 输入: 实体坐标 `entityX/entityY`、中心点 `centerX/centerY`
###### 输出: 是否通过距离裁剪

##### `shouldRenderOnScreen(screenX, screenY, width, height, extra)`
###### 输入: 屏幕坐标 `screenX/screenY`、容器尺寸 `width/height`、缓冲区 `extra`
###### 输出: 是否通过屏幕裁剪

#### 实体节点
##### 输入: 单个渲染元数据或整体地图状态
##### 输出: 单节点 DOM 或整张地图重绘结果

##### `buildNode(meta)`
###### 输入: 单个实体渲染元数据
###### 输出: 对应的实体 DOM 节点

##### `renderMap()`
###### 输入: 当前 `mapData`、当前 `state`
###### 输出: 完整地图重绘结果与 `renderIndex`

### 交互操作 <!-- markmap: fold -->
#### 输入: 点击、双击、拖拽、窗口变化、元素命中结果
#### 输出: 当前选中项、命中循环、地图平移、定位结果

#### 选中与详情
##### 输入: 实体 key、命中点、`renderIndex`、`renderGroups`
##### 输出: 当前选中实体、详情面板、命中轮换结果

##### `applySelection(key, options)`
###### 输入: 实体 key、是否重排
###### 输出: 被应用的选中状态与详情面板

##### `clearSelection(options)`
###### 输入: 是否重排
###### 输出: 已清空的选中状态

##### `resetHitCycle()`
###### 输入: 无
###### 输出: 已重置的穿透循环状态

##### `cycleSelectAtPoint(clientX, clientY)`
###### 输入: 鼠标点击坐标
###### 输出: 是否命中并轮换到下一个实体

##### `locateAtPoint(clientX, clientY)`
###### 输入: 鼠标双击坐标
###### 输出: 是否成功把地图中心定位到命中实体

#### 事件绑定
##### 输入: 顶栏按钮、搜索框、pointer 事件、resize 事件
##### 输出: 前端交互网络

##### `bindStaticEvents()`
###### 输入: DOM 节点集合、事件回调
###### 输出: 完整注册的前端事件链

## 后端
### 输入: `operation command`、最新楼层、世界书条目、提示词模板、脚本变量、API 配置、原始地图数据
### 输出: `data changed`、合法变量结构、提示词输入、模型连接结果、自动补齐结果

### 数据底座 <!-- markmap: fold -->
#### 输入: 原始地图结构约定、坐标字段、种子数据、注册命令
#### 输出: 可校验地图结构、默认 `stat_data`、可被后续操作修改的数据底座

#### 根 Schema
##### 输入: 子 schema、运行时注册命令
##### 输出: 根级 `Schema`、已注册变量契约

##### `buildRootSchema(viewSchema, baseLayerSchema, environmentSchema, animalSchema) [pseudo]`
###### 输入: 视角 schema、基准层 schema、环境 schema、动物 schema
###### 输出: 根级 `Schema`

##### `registerSchemaToMvu(schema) [pseudo]`
###### 输入: 根级 `Schema`
###### 输出: MVU 已注册的地图变量结构

#### 视角数据
##### 输入: 视角名、视角坐标
##### 输出: 视角记录结构

##### `buildViewpointSchema() [pseudo]`
###### 输入: `x/y/z/描述/svg` 字段规则
###### 输出: `视角` record schema

#### 坐标基元
##### 输入: 任意可转数值的 `x/y/z`
##### 输出: 数值化且带约束的坐标字段

##### `coerceViewX(rawX) [pseudo]`
###### 输入: 任意 `rawX`
###### 输出: number `x`

##### `coerceViewY(rawY) [pseudo]`
###### 输入: 任意 `rawY`
###### 输出: number `y`

##### `coerceViewZ(rawZ) [pseudo]`
###### 输入: 任意 `rawZ`
###### 输出: 满足 10 倍数约束的 number `z`

##### `normalizeBaseLayerName(rawName) [pseudo]`
###### 输入: 任意层名文本
###### 输出: 标准化层名

#### 空间数据库
##### 输入: 三维坐标映射、环境对象、动物对象、任务对象
##### 输出: `z -> y -> x` 的空间字典

##### `buildCrossLayerTaskSchema() [pseudo]`
###### 输入: 任务对象字段规则
###### 输出: 待处理跨层变化 schema

##### `buildEnvironmentGridSchema() [pseudo]`
###### 输入: 环境实体字段规则、`z -> y -> x` 坐标层级
###### 输出: 环境网格 schema

##### `buildAnimalGridSchema() [pseudo]`
###### 输入: 动物实体字段规则、`z -> y -> x` 坐标层级
###### 输出: 动物网格 schema

##### `buildEntityTextFieldSchema(kind) [pseudo]`
###### 输入: 字段类型 `名字/描述/svg/svg代码数据`
###### 输出: 带默认值的字段 schema

#### 开局模板
##### 输入: 开局种子文本
##### 输出: 初始视角、初始层、样例环境、样例动物

##### `buildInitialStatData(seedText) [pseudo]`
###### 输入: `initvar.txt` 中的开局坐标、层名、实体样例
###### 输出: 合法初始 `stat_data`

### AI 提示词系统 <!-- markmap: fold -->
#### 输入: 世界书条目、关键字设置、聊天变量、目标回复正文
#### 输出: 可注入条目、渲染后提示词、目标回复正文块

#### 条目筛选
##### 输入: 世界书条目、plot/update 关键字、设置
##### 输出: 条目标签、关键字数组、命中判断

##### `getEntryLabel(entry)`
###### 输入: 世界书条目
###### 输出: 条目标签

##### `normalizeKeywords(value)`
###### 输入: 字符串或数组
###### 输出: 关键字数组

##### `matchesKeywordList(text, keywords)`
###### 输入: 文本、关键字数组
###### 输出: 是否命中

##### `isPlotEntry(entry, settings)`
###### 输入: 条目、当前设置
###### 输出: 是否为 plot 条目

##### `isUpdateEntry(entry, settings)`
###### 输入: 条目、当前设置
###### 输出: 是否为 update 条目

#### 模板渲染
##### 输入: 提示词模板、聊天变量、目标回复文本
##### 输出: 可执行模板、`getvar()`、目标回复块、渲染后的 prompt

##### `normalizeTemplate(source)`
###### 输入: 模板字符串
###### 输出: 兼容 lodash 语法的模板

##### `hasLodashTemplateSyntax(source)`
###### 输入: 模板字符串
###### 输出: 是否含模板语法

##### `buildTemplateGetvar(variables)`
###### 输入: 聊天变量
###### 输出: `getvar(path, option)` 访问函数

##### `renderPromptTemplate(source, variables)`
###### 输入: 模板字符串、聊天变量
###### 输出: 渲染后的 prompt 文本

##### `buildTargetReplyContent(targetReply)`
###### 输入: 清洗后的正文
###### 输出: `<TargetReply>...</TargetReply>`

##### `extractTargetReply(message)`
###### 输入: 最新助理楼层文本
###### 输出: 去掉旧块与占位标签后的正文

### 世界书聚合 <!-- markmap: fold -->
#### 输入: 角色卡世界书、聊天世界书、全局世界书、当前设置
#### 输出: 去重后的世界书名、被筛出的注入条目

#### 世界书收集
##### 输入: 各来源世界书
##### 输出: 去重后的世界书名列表

##### `collectBoundWorldbookNames()`
###### 输入: 主卡/附加世界书、聊天世界书、全局世界书
###### 输出: 去重后的世界书名数组

#### 条目聚合
##### 输入: 当前设置、世界书集合
##### 输出: 待注入条目列表与预览数据

##### `collectSecondaryPromptEntries(settings)`
###### 输入: 当前设置
###### 输出: 待注入条目列表

### Prompt 组装 <!-- markmap: fold -->
#### 输入: 注入条目、设置、目标回复、聊天变量
#### 输出: `system prompts`、内置 prompt 顺序、`ordered_prompts`

#### 系统提示词
##### 输入: 条目、设置、聊天变量
##### 输出: 渲染后的系统提示词数组

##### `buildSecondarySystemPrompts(entries, settings, variables)`
###### 输入: 条目、设置、聊天变量
###### 输出: `system prompt` 字符串数组

#### 内置顺序
##### 输入: 当前设置
##### 输出: 酒馆内置 prompt 顺序

##### `getSecondaryParserBuiltinPromptOrder(settings)`
###### 输入: 当前设置
###### 输出: 内置 prompt 顺序数组

#### 最终消息包
##### 输入: 条目、设置、目标回复、聊天变量
##### 输出: 可直接发送给模型的 `ordered_prompts`

##### `buildPromptMessages(entries, settings, targetReply, variables)`
###### 输入: 条目、设置、目标回复、聊天变量
###### 输出: `ordered_prompts`

### 模型与连接 <!-- markmap: fold -->
#### 输入: API URL、Key、模型关键字、HTTP 响应、JSON payload
#### 输出: 标准化 URL、模型列表、连接测试结果、错误详情

#### URL 标准化
##### 输入: 各种格式的 API URL
##### 输出: 清洗后的标准 URL 与候选模型 URL

##### `sanitizeApiUrlInput(apiurl)`
###### 输入: API URL 文本
###### 输出: 清洗后的 URL

##### `toCanonicalHttpUrl(value)`
###### 输入: URL 文本
###### 输出: 标准化 HTTP URL

##### `normalizeOpenAiLikeApiUrl(apiurl)`
###### 输入: OpenAI-like URL
###### 输出: 归一到 `chat/completions` 的 URL

##### `buildSecondaryParserCustomApi(settings)`
###### 输入: 当前设置
###### 输出: `{ apiurl, key, model, source }`

##### `splitApiUrlParts(apiurl)`
###### 输入: API URL
###### 输出: `{ base, search }`

##### `buildModelListUrls(apiurl)`
###### 输入: API URL
###### 输出: 候选 `/models` URL 数组

#### 模型列表发现
##### 输入: HTTP 响应、JSON payload、API Key
##### 输出: 去重模型列表、错误说明、首个成功结果

##### `normalizeModelList(models)`
###### 输入: 原始模型数组
###### 输出: 去重后的模型名数组

##### `collectModelArrays(payload, collector, depth)`
###### 输入: JSON payload、收集器、递归深度
###### 输出: 被收集的候选模型数组

##### `extractModelIds(payload)`
###### 输入: JSON payload
###### 输出: 模型 ID 数组

##### `getResponseErrorDetail(response, payload, text)`
###### 输入: HTTP 响应、payload、原始文本
###### 输出: 错误详情文本

##### `getPayloadErrorDetail(payload)`
###### 输入: JSON payload
###### 输出: payload 内错误说明

##### `buildModelListHeaderCandidates(key)`
###### 输入: API Key
###### 输出: 候选鉴权头数组

##### `requestModelListFromUrlWithHeaders(url, headers)`
###### 输入: URL、headers
###### 输出: 该 URL 下解析出的模型列表

##### `requestModelListFromUrl(url, key)`
###### 输入: URL、API Key
###### 输出: 多种鉴权方式尝试后的模型列表

##### `fetchModelListFromApi(settings)`
###### 输入: 当前设置
###### 输出: 首个成功拿到的模型列表结果

### 操作台与设置 <!-- markmap: fold -->
#### 输入: 脚本变量、面板 DOM、运行时状态、模型查询词
#### 输出: 面板状态、模型选择器、连接测试结果、预览结果

#### 设置持久化
##### 输入: 脚本变量、设置补丁
##### 输出: 当前 settings、保存后的 settings、脚本 DOM ID

##### `loadSecondaryParserSettings()`
###### 输入: 脚本变量
###### 输出: 当前 settings

##### `saveSecondaryParserSettings(patch)`
###### 输入: 设置补丁
###### 输出: 保存后的 settings

##### `getSecondaryParserScriptDomId()`
###### 输入: `getScriptId()`、`getScriptName()`
###### 输出: 唯一脚本 DOM ID

#### 运行时状态
##### 输入: 状态文本、抑制截止时间、任意文本
##### 输出: 状态栏文案、抑制判断、截断结果

##### `setSecondaryParserStatus(message)`
###### 输入: 状态文本
###### 输出: 已更新的 `runtime.last_status`

##### `isSecondaryParserGenerationEventSuppressed()`
###### 输入: 抑制截止时间
###### 输出: 是否处于抑制期

##### `truncateText(text, limit)`
###### 输入: 原始文本、长度上限
###### 输出: 截断后的文本

#### 面板读写
##### 输入: 面板表单、设置对象、运行时状态
##### 输出: 读出的面板设置、回填后的表单、刷新后的面板

##### `readPanelSettings()`
###### 输入: 面板 DOM 表单控件
###### 输出: 当前面板 settings

##### `applySettingsToPanel(settings)`
###### 输入: 设置对象
###### 输出: 已回填的面板控件

##### `refreshSecondaryParserPanel()`
###### 输入: 运行时状态、DOM
###### 输出: 已刷新的状态区、预览区、模型区

##### `mountSecondaryParserPanel()`
###### 输入: 当前脚本 ID、默认设置、运行时状态
###### 输出: 已挂载的二次解析面板

#### 模型选择器
##### 输入: 模型关键字、面板节点、是否展开
##### 输出: 过滤后的模型项、按钮状态、显示/隐藏结果

##### `getFilteredModelItems(query)`
###### 输入: 模型搜索词
###### 输出: 过滤后的模型数组

##### `renderModelPicker($panel)`
###### 输入: 面板节点
###### 输出: 重新生成的模型选择器

##### `syncModelPickerButton($panel)`
###### 输入: 面板节点
###### 输出: 与开闭状态一致的按钮文案

##### `showModelPicker($panel)`
###### 输入: 面板节点
###### 输出: 模型选择器已显示

##### `hideModelPicker($panel)`
###### 输入: 面板节点
###### 输出: 模型选择器已隐藏

##### `syncTavernPresetOptions($panel)`
###### 输入: 面板节点
###### 输出: 同步后的 world_info / user_input 选项状态

#### 连接测试与预览
##### 输入: 当前设置、模型列表、测试 prompts
##### 输出: 连接测试结果、模型加载结果、条目预览结果

##### `buildConnectionTestPrompts()`
###### 输入: 无
###### 输出: 仅要求回复 `OK` 的测试 prompts

##### `isModelInList(model, models)`
###### 输入: 模型名、模型列表
###### 输出: 是否命中

##### `testSecondaryParserConnection(settings)`
###### 输入: 当前设置
###### 输出: 连接测试结果对象

##### `secondaryParserLoadModels()`
###### 输入: 当前面板设置
###### 输出: 已加载并展示的模型列表

##### `secondaryParserTestConnection()`
###### 输入: 当前面板设置
###### 输出: 连接测试结果

##### `secondaryParserPreviewEntries()`
###### 输入: 当前面板设置
###### 输出: 预览条目与统计结果

### 数据处理流 <!-- markmap: fold -->
#### 输入: 最新助理楼层、目标正文、世界书条目、聊天变量、当前设置
#### 输出: 发送给模型的配置、二次解析文本、写回后的楼层数据

#### AI No.1 输入准备
##### 输入: 条目集合、设置、目标正文、变量
##### 输出: 系统提示词、内置顺序、`ordered_prompts`

##### `buildGenerateRawConfig(settings, orderedPrompts)`
###### 输入: 设置对象、`ordered_prompts`
###### 输出: `generateRaw` 配置对象

#### AI No.2 二次解析与回写
##### 输入: 手动/自动触发标志、当前设置、最新楼层
##### 输出: 二次解析文本、`nextMessageData` 写回结果

##### `runSecondaryVariableParse({ manual, reason })`
###### 输入: `{ manual, reason }`
###### 输出: 二次解析文本，并把结果回写到最新楼层

#### AI No.3 楼层补齐
##### 输入: 最新楼层文本、触发方式
##### 输出: 带占位标签的最新楼层文本

##### `ensureMapPlaceHoldTagAtEnd(messageText)`
###### 输入: 最新楼层文本
###### 输出: 带 `<MapPlaceHoldImpl/>` 的新文本或 `null`

##### `appendMapPlaceHoldTagToLatestMessage(options)`
###### 输入: `{ manual? }`
###### 输出: 必要时已写回的最新楼层文本

### 生命周期与按钮 <!-- markmap: fold -->
#### 输入: 按钮点击、生成结束事件、变量更新结束事件、调试调用
#### 输出: 自动运行链、旧按钮清理、调试接口

#### 脚本按钮
##### 输入: 无
##### 输出: 已注册的新按钮、已清理的旧按钮

##### `bindSecondaryParserButtons()`
###### 输入: 无
###### 输出: 已注册的运行/预览按钮

##### `removeLegacySecondaryParserButtons()`
###### 输入: 无
###### 输出: 已清理的旧按钮

#### 生命周期联动
##### 输入: `GENERATION_ENDED`、`VARIABLE_UPDATE_ENDED`
##### 输出: 从“正文结束”到“变量更新完成”再到“二次解析”的自动链路

##### `bindSecondaryParserLifecycle()`
###### 输入: 生成结束事件、变量更新结束事件
###### 输出: 自动二次解析调度链

#### 调试接口
##### 输入: `window` 全局对象
##### 输出: 可手动调用的调试 API

##### `exposeSecondaryParserDebugApi()`
###### 输入: 无
###### 输出: `window.MvuSecondaryParser`

