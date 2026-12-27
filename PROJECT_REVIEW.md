# 项目优化与完善审查报告

> 审查日期：2026-12-25 · 审查模式：只读代码审查（未修改任何业务代码、配置或依赖）
> 目标仓库：`c:\Users\liao-\Desktop\canvas`（Canvas Studio v1.4.0）

---

## 1. 项目概览

### 1.1 项目类型与技术栈

- **项目定位**：纯前端、无 UI 框架、本地优先（离线 PWA）的单页矢量/海报画布设计编辑器（GPL-3.0-only）。
- **核心技术栈**（基于 [package.json](file:///c:/Users/liao-/Desktop/canvas/package.json)、[tsconfig.json](file:///c:/Users/liao-/Desktop/canvas/tsconfig.json)、[vite.config.ts](file:///c:/Users/liao-/Desktop/canvas/vite.config.ts)）：
  - 语言与构建：TypeScript `^5.6.0`（`strict: true`、`noUnusedLocals`、`noUnusedParameters`、`noFallthroughCasesInSwitch`、`isolatedModules`，目标 `ES2020`）+ Vite `^6.0.0`（自定义 `offline-app-shell` 插件生成 `version.json`、`manifest.webmanifest`、`sw.js`）。
  - 运行时依赖（3 项）：`ag-psd` (`^34.2.2`，动态 `import()` 按需加载)、`polygon-clipping` (`^0.15.7`)、`qrcode-generator` (`^2.0.4`)。
  - 内置字体包（devDependencies，构建内联）：`@fontsource-variable/{noto-sans-sc,noto-serif-sc,playfair-display,space-grotesk,fraunces,syne}`、`@fontsource/{lxgw-wenkai,smiley-sans,zcool-xiaowei}`。
  - 测试框架：Vitest `^4.1.12`。
  - 部署链路：GitHub Actions（[.github/workflows/deploy.yml](file:///c:/Users/liao-/Desktop/canvas/.github/workflows/deploy.yml)）推送 `main` 执行 `npm ci && npm run build` 并发布 `dist/` 到 GitHub Pages。
  - 数据存储：`localStorage`（设置、自动存档、排版修订号、模板收藏）+ `IndexedDB` `CanvasAssetsDB` v4（`assets`、`blobs`、`assetAliases`、`projects`、`versions`、`fonts`）。
- **静态质量基线**（本次实测）：
  - `npm run typecheck`（`tsc --noEmit`）：**通过（0 错误）**；源码中**零 `any`**、**零 `@ts-ignore` / `@ts-expect-error`**，仅 5 处 `as unknown as`。
  - `npm test`（`vitest run`）：**69 个测试文件、493 条用例全部通过**（耗时 8.21s；`tests/` 下共 71 个 `.ts` 文件，另有 2 个辅助模块 `element-fixture.ts` 与 `fake-dom.ts`）。

### 1.2 目录结构与体量摘要

- [index.html](file:///c:/Users/liao-/Desktop/canvas/index.html)：1,763 行 / 150 KB（649 个唯一 ID，无重复 ID，14 个模态框，全站 SVG 符号定义与属性检查器 DOM）。
- [style.css](file:///c:/Users/liao-/Desktop/canvas/style.css)：1,338 行 / 122.9 KB（46 处 `!important`，34 个离散 `z-index` 取值 `1`–`99999`）。
- `src/`：**126 个 `.ts` 文件 + 1 个 CSS 文件**（[builtin-fonts.css](file:///c:/Users/liao-/Desktop/canvas/src/builtin-fonts.css) 848 行 / 98.9 KB）。体量 Top 文件：
  - `template-gallery-core.ts`（3,829 行 / 120 KB）、`qr-vectorize.ts`（2,841 行 / 156 KB）、`interaction.ts`（1,985 行 / 99 KB）、`selftest.ts`（1,425 行 / 99 KB）、`template-convert.ts`（1,335 行 / 70 KB）、`qr.ts`（1,161 行 / 62 KB）、`render.ts`（970 行 / 52 KB）、`template-vector-extra-info-print.ts`（816 行 / 57 KB）、`model.ts`（750 行 / 39 KB）、`actions.ts`（707 行 / 41 KB）、`templates.ts`（652 行 / 29 KB）。
  - *注*：无完全孤立未被 `src/` 引用的 `.ts` 文件，但存在多个零调用导出符号（见 ISS-23）。
- `public/templates/`：**493 个文件 / 126.41 MB**（`poster/`: 222 PNG / 101.48 MB；`src/fonts/`: 5 个 Noto woff2 / 23.27 MB；`_thumbs/`: 222 webp / 1.04 MB；模板总数：21 套海报 HTML/PNG + 50 套原生矢量模板 = 71 套）。
- `dist/`（现有构建产物）：**805 个文件 / 149.87 MB**（`dist/assets/`: 23.29 MB，`sw.js` 预缓存 **312 条目**；主 JS `index-DlGISvSJ.js` 960.6 KB；按需 `ag-psd` chunk `index-nz6MCFtw.js` 366.7 KB；主 CSS `index-BRcbS-P0.css` 413.4 KB；`lxgw-wenkai-latin-500-normal-*.woff2` 7.06 MB）。
- `.compare/`：**113 个文件 / 50.93 MB**（视觉对比产物，**未被 `.gitignore` 忽略**）。
- `coreldraw-roadmap.html`（40 KB）：根目录独立静态 HTML 文档。
- **Git 工作区事实**：当前存在大量未提交变更（45 个已修改跟踪文件 + 32 个未跟踪条目，包含 `capabilities.ts`、`hotkey-*.ts`、`image-picker.ts`、`qr-vectorize.ts`、`svg-parse.ts`、`svg-ungroup.ts`、`template-*`、`public/`、`.compare/` 等）。

### 1.3 本次审查范围与未覆盖范围

- **已覆盖**：根目录配置与构建脚本、完整依赖图与循环依赖分析、HTML/CSS 结构与可访问性扫描、核心入口与状态/模型/存储/历史/多项目/多页面/导出/模板/二维码/图片导入/裁剪/图层/面板/快捷键/右键菜单/工具栏/剪贴板/自检模块源码精读、安全与死代码扫描、测试模式与工程化评估。
- **未覆盖 / 受限**：
  - 未逐行人工通读纯算法/几何/模板数据大文件（`qr-vectorize.ts` 2,841 行、`template-gallery-core.ts` 3,829 行、`template-vector-*.ts`、`measure.ts`、`lighting.ts`、`svg-parse.ts`、`render.ts` 全文、`interaction.ts` 全文），仅做结构统计、接口/导出抽检与关键风险定位。
  - 未在真实浏览器中做端到端交互回放、性能 Profiler（FPS/内存火焰图）、移动端真机触控或弱网/离线实测。
  - 项目为纯前端无后端/账户体系，不涉及 RBAC 角色权限与服务端越权；审查中涉及"权限"维度时仅检查本地存储/剪贴板/API 权限失败兜底。
  - 未执行 `npm run build`（避免覆写现有 `dist/`）。

---

## 2. 执行摘要

### 2.1 总体结论

Canvas Studio 在**无框架严格 TypeScript 工程实践**上表现扎实：0 编译错误、0 `any`、69 套测试 493 用例全绿，核心编辑功能非常丰富（贝塞尔曲线、剪切蒙版、关联副本、光照、透明蒙版、PSD 分层、二维码识码转矢量、多比例模板库），且近期已开始引入良好的纯核心拆分（`*-core.ts`、`capabilities.ts`、`hotkey-core.ts`）。

但随着功能高速叠加，项目已进入**明显的架构负债与数据一致性风险期**：

1. **多页面功能未贯穿数据全链路**（导出、打包、资源回收/重映射、导出蒙版遮罩、字体重测、文字清单均仅处理当前页或全局 `elements`），存在真实**数据丢失**风险。
2. **模型往返丢字段与静默热更新**导致隐性状态损坏（`makeFill` 丢 `radialSizeX/Y`、`assetExtension` 将百分号编码 SVG 写为 `.bin`、`update.ts` 无确认强制刷新）。
3. **重度循环依赖 + 超大模块 + 跨面板直接 DOM 操作**使维护与重构成本急剧上升（50 模块运行时 SCC、28 对直接双向循环、`interaction.ts` 1,985 行、`actions.ts` 扇出 56）。
4. **重复通用能力与重复面板逻辑遍布业务层**（5 处元素克隆、3 处剪贴板封装、11 处 Escape 监听、14 个手写弹窗、7 套重复填充/描边/渐变控件）。
5. **离线包与模板资源严重膨胀**（`dist/` 149.87 MB，其中 `public/templates/src/fonts/` 与内置字体重复 23.27 MB，`sw.js` 首访预缓存 23.29 MB / 312 请求）。

### 2.2 最关键的 8 个问题

1. **ISS-01（P0）**：多页面文档在 `.canvas` / `.cstudio` / `.zip` 导出与资源收集/重映射中静默丢失非当前页。
2. **ISS-02（P0）**：导出 PNG/SVG/多页 PDF 硬编码使用当前页 `clipMaskIdSet(state.model.elements)` 且多页 PDF 未按 `zIndex` 排序。
3. **ISS-03（P0）**：`makeFill()` 遗漏 `radialSizeX` / `radialSizeY`，每次提交/撤销/重载都会静默损坏椭圆径向渐变。
4. **ISS-04（P0）**：`update.ts` 检测到新版本后每 2s 检查并无确认强制整页 `location.reload()`，忽略打开中的弹窗与异步任务。
5. **ISS-05（P0）**：百分号编码 SVG 在项目包导出时扩展名变 `.bin`，且 `validateAssets()` 正则 `DATA_IMAGE_RE` 会静默丢弃此类资源。
6. **ISS-06（P1）**：`vectorTemplateSvg()` 每次重置 `defId = 0`，在模板画廊多卡片同时挂载 DOM 时发生 SVG 渐变/滤镜 ID 碰撞。
7. **ISS-15（P1）**：50 模块循环依赖强连通分量与 `interaction.ts`/`qr.ts`/`actions.ts` 等超大模块导致高耦合与伪动态 `import()`。
8. **ISS-16（P1）**：`dist/` 高达 149.87 MB、`sw.js` 首访预缓存 23.29 MB（含重复 23.27 MB 模板字体与 98.6 KB 静态自检模块）。

### 2.3 建议优先处理顺序

1. **止血数据完整性（立即）**：ISS-01 → ISS-02 → ISS-03 → ISS-05 → ISS-04 → ISS-21（先保护 `.compare/` 进 `.gitignore` 并切分当前未提交变更）。
2. **修复可见功能与稳定性 Bug（近期第 1 批）**：ISS-06 → ISS-07 → ISS-08 → ISS-09 → ISS-10 → ISS-18。
3. **资产瘦身与工程防线（近期第 2 批）**：ISS-16 → ISS-20 → ISS-23 → ISS-24。
4. **公共层与通用面板重构（中期）**：ISS-11 → ISS-12 → ISS-13 → ISS-14 → ISS-15 → ISS-17 → ISS-19。
5. **长期治理（后续）**：ISS-22 → ISS-25 → ISS-26 → ISS-27 → ISS-28 → ISS-29 → ISS-30。

---

## 3. 问题清单

> 级别定义：**P0** 阻塞/高风险/明显功能缺陷或数据丢失风险；**P1** 重要优化，影响体验、维护效率或扩展性；**P2** 一般改进、代码整洁、长期优化。
> 统计：**P0 = 5 项，P1 = 17 项，P2 = 8 项，合计 30 项**。

| 编号     | 级别  | 类别       | 位置                                                                                                                                                                                           | 问题描述                                                                                                                                                                                                                                    | 影响                                                                                     | 建议                                                                                                                                                                                                      | 验收标准                                                                                             |
| ------ | --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| ISS-01 | P0  | 数据完整性    | `src/project.ts:19-28`, `src/project-package.ts:17-27`, `src/project-assets.ts:4-13`, `src/project-binding.ts:11-38`                                                                         | `exportConfig` 与 `buildProjectPackage` 未输出 `pages`/`activePageId`；`collectUsedAssetIds`、`projectContentSignature`、`remapProjectAssets` 未遍历 `model.pages`                                                                                | 多页项目导出再导入后**丢失全部非当前页面**及其图片/蒙版资源；多页项目签名碰撞导致绑定误匹配                                       | 统一抽象 `allModelElements(model)` 与 `syncActivePageToModel(model)` 辅助函数，在导出/打包/资源收集/签名/重映射 5 处全部纳入 `pages`                                                                                                 | 构造 3 页（每页含独立图片）项目，分别导出 `.canvas`/`.cstudio`/`.zip` 后重新导入，3 页元素、画布尺寸、辅助线与图片 100% 完整恢复并有单测覆盖       |
| ISS-02 | P0  | 导出正确性    | `src/exporter.ts:514,559-574`, `src/vector-export.ts:70`                                                                                                                                     | `renderModelToCanvas` 与 `buildSVG` 使用 `clipMaskIdSet(state.model.elements)` 而非传入的 `list`/`els`；多页 PDF 直接传入未按 `zIndex` 排序的 `page.elements`，且未拦截空 `pages`                                                                                 | 非当前页导出 PDF 时蒙版物件未被隐藏（或误隐藏同 ID 物件）；非当前页图层顺序可能错乱                                         | 改为 `clipMaskIdSet(list)` / `clipMaskIdSet(els)`；多页 PDF 导出前先同步当前页、校验 `pages.length > 0` 并按 `zIndex` 排序                                                                                                   | 非当前页含剪切蒙版与乱序 `zIndex` 时，导出 PDF 与切换至该页单页导出视觉完全一致                                                  |
| ISS-03 | P0  | 模型一致性    | `src/model.ts:22-41` (`makeFill`), `src/types.ts:62-63`                                                                                                                                      | `makeFill` 未读取/校验/保留 `radialSizeX` 与 `radialSizeY`                                                                                                                                                                                      | 模板转换等写入椭圆径向渐变半径的元素，一旦经过 `validateElement`/`commit`/撤销重做/保存重载即**静默退化**为默认椭圆             | 在 `makeFill` 中校验并保留有限正数 `radialSizeX` / `radialSizeY`（如 `clamp(finite(...), 1, 500)`）                                                                                                                   | 含 `radialSizeX`/`radialSizeY` 的 `Fill` 经过 `validateProject(JSON.parse(snapshotJSON()))` 后字段值不丢失  |
| ISS-04 | P0  | 体验/数据安全  | `src/update.ts:40-60` (`reloadIfIdle`)                                                                                                                                                       | 检测到新 `version.json` 后每 2s 检查，在 `!isTextEditing && !interaction` 时**自动强制刷新整页**；未判断打开的弹窗或异步导入导出任务，且 `flushProjectSave()` 未等待完成                                                                                                            | 裁剪、二维码识码、模板导入、批量导出或 PSD 解码过程中页面被突然重载，未提交操作全部丢失                                         | 改为非侵入式更新提示横幅（用户点击「立即更新」才刷新），或至少检查 `!visibleModalId() && !busyTasks` 并 `await flushProjectSave()` 后再 `reload()`                                                                                          | 打开任意弹窗或模拟异步导出时，触发 `version.json` 变更不会自动刷新页面；用户点击更新时数据已落盘                                         |
| ISS-05 | P0  | 序列化/资产   | `src/asset-core.ts:89-94` (`assetExtension`), `src/constants.ts:54`, `src/model.ts:463`                                                                                                      | `assetExtension` 仅匹配 `BASE64_RE`，百分号编码 SVG data URL 导出项目包时变 `.bin`；`validateAssets` 的 `DATA_IMAGE_RE` 拒绝非 base64 data URL                                                                                                               | 含二维码/图标资源的项目在 `.canvas` 与 `.cstudio`/`.zip` 往返后资源类型失真或被静默丢弃                            | `assetExtension` 复用 `PLAIN_RE` 解析 mime（或直接用 `decodeDataURL`）；`DATA_IMAGE_RE` 兼容安全的 `image/svg+xml;charset=utf-8,...`（或入库/导出前统一规范化为 base64）                                                              | 含百分号编码 SVG 的项目导出 `.cstudio`/`.canvas` 再导入后，zip 内文件名扩展名为 `.svg` 且 `validateAssets` 保留该资源          |
| ISS-06 | P1  | SVG 渲染缺陷 | `src/template-core.ts:501`, `src/templates.ts:169,233,574`                                                                                                                                   | `vectorTemplateSvg` 每次调用重置 `let defId = 0`，输出重复的 `vlight1`、`vlight1f`                                                                                                                                                                   | 模板画廊同时内联渲染多张卡片与右侧预览 SVG 时，光照渐变/滤镜 ID 冲突，后续卡片显示首张卡片的光效颜色                                | 参考 `src/qr-core.ts:328` 的 `qrSvgDefSeq`，使用模块级自增序列或模板 ID + 配色索引作为前缀确保全局唯一                                                                                                                                | 同时渲染 2 个以上含 `light` 元素的原生矢量模板 SVG 到 DOM 时，`querySelectorAll('[id]')` 无重复 ID                      |
| ISS-07 | P1  | 状态回滚/竞态  | `src/templates.ts:617-711` (`importGalleryTemplate`)                                                                                                                                         | 勾选「同步画布尺寸」时先修改 `state.model.canvas.w/h` 再异步转换/拉取模板，失败后不回滚；跨 `await` 未校验 `projectId`                                                                                                                                                     | 模板加载失败或拆分异常后画布尺寸被意外改变；异步期间切换项目会把模板插入新项目                                                | 先在内存中完成模板转换/资源拉取并校验 `projectId === state.projectId`，成功后在单一事务内同步画布尺寸、插入元素并 `commit()`                                                                                                                    | 模拟 `fetch` 返回 500 或 `convertTemplateToElements` 返回 `null` 后，画布宽高保持导入前数值不变                        |
| ISS-08 | P1  | 多页面完整性   | `src/pages.ts:52-63`, `src/text-inventory.ts:25-49,231-239`, `src/fonts.ts:9-17,67-71`                                                                                                       | 复制页面未调用 `rekeyLightClones`；重命名使用原生 `window.prompt`；删除页面无确认；文字清单、查找替换、字体用量与重测遗漏非当前页                                                                                                                                                      | 复制含光组页面导致两页光照 `groupId`/`bindId` 互串；误点删除直接丢弃整页内容；跨页文字无法统一查找替换                          | 在 `pages.ts` 接入 `rekeyLightClones`、`appPrompt`、`appConfirm`；将文字清单/替换与字体统计/重测扩展至 `model.pages` 并明确标注页名                                                                                                   | 复制含绑定轮廓逆光的页面后光组 ID 独立；删除非空页弹出自定义确认框；查找替换能覆盖/提示其他页面                                               |
| ISS-09 | P1  | 交互/边界/竞态 | `src/utils.ts:93-127`, `src/fonts.ts:131-143`, `src/cropper.ts:163-209`, `src/image-picker.ts:136-152`, `src/projects.ts:130-165`                                                            | 并发 `appConfirm`/`appPrompt` 覆盖 `dialogState` 悬空旧 Promise；删使用中字体无确认；裁剪无尺寸上限且 resize 后坐标失准；`placeImageFromFile` 提前关弹窗且无 `projectId` 校验；`switchProject` 忽略 `applySnapshot` 返回值、`newProject` 漏清交互状态                                         | 连续弹窗流程卡死；误删使用中字体破坏排版；超大原图裁剪 OOM；项目切换失败仍覆盖历史并残留旧辅助线/节点选区                                | 为 `appDialog` 增加队列或互斥守卫；删使用中字体弹确认；裁剪输出限最大像素并监听 resize 重算框；`placeImageFromFile` 失败保留提示且校验 `projectId`；封装 `resetTransientUIState()`                                                                       | 删除被引用字体先确认；切换/新建项目后 `guideSel/nodeSel/pen/transformMode/isolating/stylePickSource` 全部复位；并发弹窗依次结算 |
| ISS-10 | P1  | 模型与语义一致性 | `src/qr.ts:1002,1056,1166`, `src/layerlist.ts:172-206`, `src/styles.ts:17-20,94-112`                                                                                                         | `qr.ts` 绕过 `makeLine` 区间强行写入 `out.line.width = sw` 且替换原图漏调 `sanitizeLightBindings`；`collapseAllGroups` 实际行为为「展开全部组合」；SVG 解组未清理悬空 `clipId`/`bindId`；`styles.ts` `isFillableShape` 未复用 `capabilities.ts` 且 `updateCanvasBg` 丢失多色标 `stops` | 扫码插入细线条重载后线宽突变为 `1`；解组 SVG 残留悬空蒙版；多选位图+矩形改背景模式会污染位图 `fill.mode`；画布背景改色丢失多色标            | 统一用 `capabilities.ts` 判定可填充对象；`qr.ts` 受控校验或放宽 schema 并在替换时调 `sanitizeLightBindings`；修正 `collapseAllGroups` 命名或实现真实折叠状态；SVG 解组补 `sanitizeClipLinks`/`sanitizeLightBindings`；`updateCanvasBg` 保留原 `stops` | 多选位图与矩形切渐变不影响位图；SVG 解组若被蒙版/光效引用自动清理；`collapseAllGroups` 名称与提示文案一致                                |
| ISS-11 | P1  | 通用功能合并   | `index.html:1275-1843`, `src/cropper.ts:209`, `src/actions.ts:605`, 各业务弹窗模块                                                                                                                  | 14 个模态框无统一管理器，分散直接写 `style.display = 'flex'/'none'`；全局 `closeModal` 误置于 `cropper.ts`；遮罩点击关闭列表硬编码在 `actions.ts`                                                                                                                          | 新增弹窗需改 3 处以上文件，易漏 Esc/遮罩关闭/清理钩子（如 `cropModal` 的会话清理）                                   | 新增 `src/ui/modal.ts` 统一注册 `openModal/closeModal/registerModalCleanup/visibleModalId`，声明式扫描 `.modal` 绑定遮罩关闭                                                                                              | 全局无业务模块直接读写 `modal.style.display`；`cropper.ts` 不再导出通用 `closeModal`                               |
| ISS-12 | P1  | 通用功能合并   | `src/bucket.ts:223-236`, `src/linecap-ui.ts:163-177`, `src/contextmenu.ts:43-50`, `src/rail.ts:289-295`, `src/selectiontools.ts:113,623`, `src/shortcuts.ts:130-245`, `src/hotkey-ui.ts:152` | 存在 11 处 `Escape` 监听（多处 capture + `stopImmediatePropagation`）、5 处 `pointerdown` 外点关闭、5 处独立 `resize` 监听                                                                                                                                   | 多层浮层叠加时 Escape 关闭顺序不可预测，容易误关底层或拦截快捷键录制                                                 | 新增 `src/ui/popover.ts`（浮层定位 + 外点关闭 + Escape 栈 + resize 自动关闭）与统一快捷键分发优先级                                                                                                                                 | 仅保留 1 处全局 Escape 调度栈与 1 处共享 resize 调度；浮层定位逻辑零重复                                                  |
| ISS-13 | P1  | 通用功能合并   | 见第 5 章 5.3–5.7                                                                                                                                                                               | 元素克隆/关系重映射（5 处）、剪贴板写入（3 处）、原生 `EyeDropper`（2 处）、图片入库与 SVG 探测（3 处）、Hex/颜色解析与 `mixHex`（多处）、元素类型样式分支（`styles.ts` vs `swatches.ts`）重复实现                                                                                                     | 漏改一处即产生 Bug（已实证 `pages.ts` 克隆漏 `rekeyLightClones`、`qr.ts` 替换漏 `sanitizeLightBindings`） | 按第 5 章下沉为 `cloneElements()`、`copyText()`、`pickScreenHex()`、`ingestImageAsset()`、`color-utils.ts` 及统一 `elementCapabilities`                                                                              | 克隆/剪贴板/吸管/图片入库各自仅保留唯一公共实现并补齐单测                                                                   |
| ISS-14 | P1  | 通用面板抽象   | `src/panel.ts`, `src/swatches.ts`, `src/shapepanel.ts`, `src/lightpanel.ts`, `src/linecap-ui.ts`, `src/railstroke.ts`, `index.html:502-1235`                                                 | 填充/渐变/描边/透明度/滑块+数值双绑在普通形状、曲线填充、曲线描边、通用描边、画布背景、透明渐变、光照卡片中高度重复；跨模块直接改他人 DOM（`styles.ts` 与 `image.ts` 写 `#geoH`，`swatches.ts` 写 `#lightBlendRows`，`lightpanel.ts` 写 `#blendMode`）                                                          | 新增一个样式属性需同时改 HTML、handlers、panel 回填、swatches/styles 同步 4 处，易出现不同步                      | 抽象 `RangeNumberPair`、`PaintSection`、`InspectorCard`、`ColorField` 配置化面板组件（见第 5 章 5.8–5.10），消除跨面板直接写 DOM                                                                                                  | 面板内滑块-数值同步、颜色域与渐变几何控件复用统一工厂；跨模块直接写对方 input ID 的现象清零                                              |
| ISS-15 | P1  | 架构与依赖    | 全 `src/`（50 模块 SCC + 5 模块 SCC，28 对双向直接循环）、`src/interaction.ts` (1985 行)、`src/qr.ts` (1268 行)、`src/template-convert.ts` (1430 行)、`src/actions.ts` (726 行)                                     | 巨型运行时循环依赖环（50 模块强连通分量）；`components.ts`/`fonts.ts`/`clip-actions.ts`/`layers.ts` 使用动态 `import()` 仅用于绕环而非懒加载；`panel.ts` 依赖 `interaction.ts`；`actions.ts` 扇出 56                                                                            | 任意底层改动引发隐式初始化顺序风险与全图耦合；单模块难以阅读与单测                                                      | 建立单向分层（`core` → `state/store` → `services` → `canvas` → `ui` → `app/actions`），引入轻量事件总线解耦 `history/render/panel`，拆分 `interaction.ts` 与 `qr.ts`                                                           | Tarjan 检测最大 SCC 节点数大幅下降（目标 ≤5 或 0 个业务环），消除绕环用动态 `import()`，`interaction.ts` 拆分为 ≤6 个子模块          |
| ISS-16 | P1  | 性能/包体积   | `public/templates/` (126.41 MB), `dist/` (149.87 MB), `vite.config.ts:29-89`, `src/actions.ts:34`, `src/selftest.ts` (98.6 KB)                                                               | `public/templates/src/fonts/` 与 `@fontsource-variable/*` 重复打包 23.27 MB Noto 字体；`poster/` 含 222 张约 1 MB PNG（101.48 MB）；`sw.js` 首访预缓存 312 条目（23.29 MB，含 7.06 MB `lxgw-wenkai` 与 366.7 KB `ag-psd`）；运行期无限缓存模板 PNG；`selftest.ts` 静态打入主包     | 首访加载慢、移动端流量与 StorageQuota 压力大；GitHub Pages 部署体积臃肿                                      | (1) `selftest.ts`、`qr.ts`/`qr-vectorize.ts`、`templates.ts`/`template-convert.ts` 改动态 `import()`；(2) `sw.js` 排除 `ag-psd`/大字体出首屏 `PRECACHE` 并为模板图片设置 LRU 上限；(3) 删除/复用重复模板字体，评估将 PNG 改为 WebP 或外链/按需生成      | 首屏 JS 从 960.6 KB 降至 ≤350 KB；`PRECACHE` 移除非首屏资源；`public/templates/` 去掉重复字体至少立省 23.27 MB           |
| ISS-17 | P1  | 性能/内存    | `src/db.ts:173-190`, `src/projects.ts:177-189`, `src/history.ts:16,57-90`, `src/model.ts:700-715`, `src/components.ts:36`, `src/layerlist.ts:20-108`                                         | `loadAllAssets` 启动时全量解码所有历史项目 Blob 常驻内存，删项目不回收孤儿资源；`undoStack` 存 50 份全量 JSON，每次 `commit` 深拷贝当前页；组件缩略图每次 `updateUI` 重算；图层列表每次全量重建 DOM                                                                                                    | 项目图片增多后启动变慢、内存持续增长；大文档（如矢量二维码上千图元）拖动/调色/切图层卡顿                                          | 按当前项目引用按需加载资产并实现引用计数 GC；`snapshotJSON` 按页脏标记增量拷贝，历史栈限制总字节预算；组件缩略图按内容版本缓存；图层列表增节流/增量更新                                                                                                                   | 删除项目后可回收无引用 Blob；未变更组件不重复调用 `componentThumbDataURL`；500 元素画布选择切换无明显全表卡顿                          |
| ISS-18 | P1  | 安全与健壮性   | `src/template-convert.ts:1388-1396`, `src/zip.ts:104-121`, `src/imageimport.ts:193,250`, `src/exporter.ts:545`                                                                               | 隐藏模板转换 `iframe` 未设 `sandbox`；`zip.ts` 未校验 `crc32`、未限制文件数/总解压体积且不支持 deflate；PSD 单个空图层导致整份回退为合成图；离线报错文案写「请检查网络后重试」；长时导出无取消按钮                                                                                                              | 同源模板 HTML 若含异常脚本可直接访问宿主 DOM；损坏/恶意构造 ZIP 可引发内存膨胀或常见压缩 zip 无法导入；PSD 局部容错差                | 为 `iframe` 配置最小权限 `sandbox="allow-same-origin allow-scripts"`（待确认模板脚本依赖）或剥离脚本；`zip.ts` 增加数量/体积上限与 CRC 校验；PSD 单层为空改为跳过并汇总警告；修正离线错误提示                                                                     | `zip.ts` 对篡改 CRC 或超限条目抛明确错误；含 1 个空图层的 PSD 仍可导入其余有效图层；离线文案不提「检查网络」                                |
| ISS-19 | P1  | 可访问性     | `index.html:1275-1843`（14 个模态框）, 202 个 `<button>`, `src/contextmenu.ts`                                                                                                                      | 14 个 `.modal` 仅 `qrModal` 有 `role="dialog"`，0 个具备 `aria-modal="true"`，无焦点陷阱与关闭后焦点回归；202 个 `<button>` 缺失显式 `type="button"`；右键菜单缺完整键盘方向键导航与 `role="menu"`                                                                                 | 屏幕阅读器与纯键盘用户无法正常在弹窗与菜单间导航；后续包裹 `<form>` 时按钮易误触提交                                        | 统一补全 `role="dialog"`、`aria-modal="true"`、`aria-labelledby`、`type="button"`；在统一弹窗管理器中内置 Tab 焦点陷阱与焦点恢复                                                                                                    | 全部 14 个弹窗具备 `role="dialog"` 与 `aria-modal="true"`；缺失 `type` 的 `<button>` 清零；键盘 Tab 无法逃逸已打开弹窗     |
| ISS-20 | P1  | 工程化与测试   | 仓库根目录, `.github/workflows/deploy.yml`, `tests/`（34 个文件含 `readFileSync`）                                                                                                                      | 无 ESLint/Prettier/Biome 配置；CI 部署流水线未运行 `npm test`；69 个测试文件中有 34 个直接读取源码文本做正则断言（如 `text-tool-fixes.test.ts` 35 处、`line-cap.test.ts` 18 处）                                                                                                | 风格/潜在错误靠人工约束；坏测试也能部署上线；源码重构极易误伤文本匹配测试                                                  | CI 增加 `npm test` 步骤；引入 ESLint + Prettier（或 Biome）；逐步将源码字符串测试替换为纯函数/行为/DOM 断言                                                                                                                            | `deploy.yml` 包含 `npm test` 门禁；新增功能不再引入 `readFileSync('../src/...')` 断言；lint 脚本可执行通过              |
| ISS-21 | P1  | 仓库卫生     | `.gitignore`, `.compare/` (50.93 MB / 113 文件), Git 工作区                                                                                                                                       | `.compare/` 视觉对比截图未加入 `.gitignore`；当前工作区堆积 45 个已修改跟踪文件 + 32 个未跟踪条目                                                                                                                                                                      | 一次 `git add .` 即可误提交 51 MB 临时截图；大批量未提交混合改动难以回滚与 Code Review                            | 立即将 `.compare/` 加入 `.gitignore`（或移至外部临时目录）；按特性拆分为多个原子提交后再启动重构                                                                                                                                           | `git status` 不再把 `.compare/` 报为未跟踪；重构前有清晰基线 commit                                               |
| ISS-22 | P1  | 功能边界/交互  | `src/contextmenu.ts:82-155`, `src/hotkey-core.ts:46,252-279`, `src/shortcuts.ts:109-111`, `src/shapepanel.ts:109,142`, `src/elements.ts:171`                                                 | 右键菜单空白/物件不对称（物件缺原位粘贴/关联/组件/导出选中，粘贴图标 `download` vs `clipboard` 不一致）；自定义热键 `assignOverride` 静默交换冲突键无提示确认；`delete` 未含 README 所列 `Backspace`；形状参数/角点/几何输入不支持多选                                                                             | 操作习惯割裂、自定义键位意外覆盖他人功能、多选批调能力受限                                                          | 补齐/对齐右键菜单项与图标；热键冲突改用确认或清晰高亮提示；对齐 `Delete`/`Backspace` 策略；评估开放多选角点/几何批量修改                                                                                                                                | 右键菜单图标一致且操作完整；热键冲突有显式确认或撤销提示                                                                     |
| ISS-23 | P2  | 死代码清理    | `src/constants.ts:134`, `src/db.ts:32,44`, `src/elements.ts:108,114`, `src/swatches.ts:276`, `src/shortcuts.ts:178,242-245`, `src/actions.ts:646,655`                                        | 零调用导出：`SHORTCUTS`（与 `hotkey-core.ts` 冲突）、`idbPut`/`idbGet`、`copyToClipboard`/`pasteFromClipboard`、`applyStyleChange`；`shortcuts.ts` 不可达 Esc 分支；`actions.ts` 空占位监听与重复 `showExportModal` 委托                                               | 误导后续开发者引用旧口径（如 `SHORTCUTS` 旧按键映射）                                                      | 在确认无外部引用后删除死导出与死分支；将 `SHORTCUTS` 完全由 `hotkey-core.ts` 取代                                                                                                                                                | 全局搜索上述符号无残留定义；`npm run typecheck && npm test` 全绿                                                 |
| ISS-24 | P2  | 文档与文案    | `README.md:16,22,227,288,296`, `index.html:1840`, `src/template-convert.ts:2`                                                                                                                | `#aboutModal` 与 README 声称「零依赖 / 仅 `ag-psd`」（实有 3 个运行时依赖）；测试数（写 243/48 文件，实为 493/69 文件）、图标数（32 vs 40）、模板数（4 套 vs 71 套）、自检项（42 vs 59）、快捷键表均过时；源码注释残留本地来源名 `tupian`                                                                        | 新成员与用户获得错误信息，无法准确判断能力边界                                                                | 同步更新 README 与 `#aboutModal` 文案（统计值可用脚本校验或改概括性表述），清理开发过程注释                                                                                                                                               | README 与 `#aboutModal` 描述与 `package.json` 及实际源码一致                                                |
| ISS-25 | P2  | CSS 架构   | `style.css` (1,338 行 / 122.9 KB), `index.html` (53 处 `style="display:none"`)                                                                                                                 | 单文件 CSS 体量庞大；46 处 `!important`；34 个离散 `z-index`（`1`–`99999`）；弹出层样式重复；大量内联显隐样式                                                                                                                                                           | 层级遮挡 Bug 频发（只能不断把 `z-index` 往更大改），主题与响应式难以演进                                           | 定义 `--z-canvas` / `--z-overlay` / `--z-toolbar` / `--z-popover` / `--z-modal` / `--z-toast` 令牌；按模块拆分 CSS；用 `.hidden` / `[hidden]` 替代内联 `display:none`                                                   | `z-index` 全部收口至 ≤10 个语义变量；`!important` 明显下降                                                      |
| ISS-26 | P2  | 状态与配置规范  | `src/templates.ts:24`, `src/project.ts:87-93`, `src/actions.ts:77`, `src/layerlist.ts:18`, `src/qr.ts:65`                                                                                    | `localStorage` key 分散在 4 文件且 `resetToDefault` 漏清 `FAV_KEY` 与 `TEXT_LAYOUT_REV_KEY`；`exportScaleMult`、`layerAnchorId`、3 个 `qr` 离屏 canvas 散落模块级                                                                                           | 重置应用不彻底；状态归属不清晰，难以测试与重置                                                                | 将全部 storage key 集中到 `constants.ts` 并在 `resetToDefault` 统一清理；模块级可变状态收口到 `state.ts` 或模块工厂并支持 `dispose()`                                                                                                  | 所有 `localStorage` key 仅在 `constants.ts` 定义；重置后无残留配置                                              |
| ISS-27 | P2  | 接口与契约    | `src/contextmenu.ts:154-162`, `src/db.ts:27,102-135`, `src/actions.ts:127-129`, `src/utils.ts:136-140`                                                                                       | `fontItems()` 直接从 DOM `#fontFamilyInput` 读选项；`db.ts` 三次重复 `getAllKeys+getAll` 且 `onblocked` 静默置不可用；`actions.ts` 多处 `arg!` 非空断言；`visibleModalId()` 硬编码检查 `style.display === 'flex'`                                                      | 隐式依赖 DOM 顺序；多标签升级 IndexedDB 时用户无感知；缺失 `data-arg` 时运行时报错                                | 字体列表抽到 `font-core.ts`/`fonts.ts` 数据源；合并 `idbAllEntries()` 并在 `onblocked` 给提示；为动作参数加运行时守卫；用 `.open` 类或统一状态判断当前弹窗                                                                                         | `contextmenu.ts` 不再读取 `#fontFamilyInput` DOM；`db.ts` 消除重复读写样板                                    |
| ISS-28 | P2  | 体验细节     | `src/array.ts`, `src/divide.ts`, `src/image.ts:69-74`, `src/gradeditor.ts:104-121`, `src/exporter.ts:535-543`, `src/text-inventory.ts`                                                       | 阵列/等分弹窗缺实时预览（副本数/间距超限仅提交后提示）；`openSelectedImageQrScan` 冗余触发 `runGen()`；`gradeditor` 拖动未节流且 `pointerup` 未立即 `commit()`；批量导出缺进度条；文字清单重开保留旧查询且批量替换无二次确认                                                                                    | 交互确定性与大文档流畅度欠佳                                                                         | 增加实时摘要/预览；`openQrModal({ initialTab })` 避免无谓计算；`gradeditor` rAF 节流 + `pointerup` 提交；批量导出显示 `i / N` 进度；文字替换 >10 处时弹确认                                                                                    | 关键弹窗具备即时预览与防误操作确认                                                                                |
| ISS-29 | P2  | 日志与可观测性  | `src/actions.ts:342`, `src/exporter.ts:305,336,414,619`, `src/history.ts:156`                                                                                                                | 全项目仅 6 处 `console.warn`，无全局 `error`/`unhandledrejection` 兜底，无存储配额提示指标或诊断导出                                                                                                                                                              | 线上（GitHub Pages）发生异常难以定位原因                                                             | 新增轻量 `logger.ts` 与全局未捕获异常监听，在「诊断」面板展示最近 N 条错误日志与存储占用估计（纯本地不联网）                                                                                                                                          | 未捕获异常给出友好 Toast 并记录到内存诊断日志；不发起任何外部请求                                                             |
| ISS-30 | P2  | 目录整洁     | `coreldraw-roadmap.html` (40 KB)                                                                                                                                                             | 根目录存在未被代码或 README 引用的独立路线图 HTML                                                                                                                                                                                                         | 增加根目录噪音，易误认为应用页面入口                                                                     | 移至 `docs/coreldraw-roadmap.html` 并在 README 可选链接                                                                                                                                                         | 根目录仅保留应用入口、构建配置与文档                                                                               |

---

## 4. 功能合理性专项

> 以下按核心用户链路逐项检查「入口 → 操作 → 反馈 → 异常 → 空态/加载态/成功态」是否闭环。

### 4.1 启动、恢复与离线更新链路（[main.ts](file:///c:/Users/liao-/Desktop/canvas/src/main.ts)、[history.ts](file:///c:/Users/liao-/Desktop/canvas/src/history.ts)、[update.ts](file:///c:/Users/liao-/Desktop/canvas/src/update.ts)、[db.ts](file:///c:/Users/liao-/Desktop/canvas/src/db.ts)）

- **现状优点**：启动流程清晰（`loadSettings` → `openDB` → `initCustomFonts` → `loadAuto` → `upgradeEditableSvgs` → `repairTextFit` → `fitToScreen`），自动检测 `LEGACY_KEY` 并在 `localStorage` 读取失败时不覆盖原数据。
- **问题与缺口**：
  - **更新中断风险（ISS-04，事实）**：`update.ts:40-60` 的 `reloadIfIdle()` 仅检查 `!state.isTextEditing && !state.interaction`，未检查打开中的弹窗或正在进行的异步导入/导出；`flushProjectSave()` 也未被 `await`。
  - **IndexedDB 阻塞无提示（ISS-27，事实）**：`db.ts:27` 中 `req.onblocked` 仅静默设置 `dbAvailable = false`，用户多标签页打开旧版升级时会丢失持久化能力却无弹窗提醒。
  - **启动全量解码资产（ISS-17，事实）**：`db.ts:173-190` 的 `loadAllAssets()` 在启动时把 `DB_BLOBS` 中的所有历史图片（包括非当前项目的）全部转换为 dataURL 并放进 `state.assets`；随使用时间增长会明显拖慢首屏与内存占用。
  - **异常兜底缺失（ISS-29，事实）**：无全局 `window.onerror` / `unhandledrejection` 捕获；`boot()` 本身也未包 `try/catch`，若 `boot()` 中某步抛错（如某 DOM ID 变更导致 `$(id)` 抛错）会直接白屏无友好提示。

### 4.2 多项目管理与多页面文档链路（[projects.ts](file:///c:/Users/liao-/Desktop/canvas/src/projects.ts)、[project.ts](file:///c:/Users/liao-/Desktop/canvas/src/project.ts)、[project-package.ts](file:///c:/Users/liao-/Desktop/canvas/src/project-package.ts)、[pages.ts](file:///c:/Users/liao-/Desktop/canvas/src/pages.ts)）

- **重大缺口（ISS-01，事实）**：多页面功能（`model.pages` / `model.activePageId`）只完成了画布编辑与 PDF 导出入口，**存档与打包链路断层**：
  - `project.ts:19-28`（`.canvas` JSON）、`project-package.ts:17-27`（`.cstudio`/`.zip`）、`project-assets.ts:4-13`（资源引用收集）、`project-binding.ts:11-38`（签名与资源 ID 重映射）全部只认 `elements` + `components`。
- **交互与状态一致性缺口（ISS-08、ISS-09，事实）**：
  - `pages.ts:58` 重命名页面调用原生 `window.prompt`，与其他 100% 自定义 `appPrompt` 体验割裂。
  - `pages.ts:59` 删除页面无二次确认（无 `appConfirm`）。
  - `pages.ts:52` 复制页面未调用 `rekeyLightClones`，复制出的光组与原页面共享 `groupId`、`bindId` 仍指向原页元素。
  - `projects.ts:160` `switchProject` 调用 `applySnapshot(p.data)` 未检查返回的 boolean；若失败仍继续 `resetHistoryWithSave()`。
  - `projects.ts:130` `newProject` 未重置 `guideSel`、`nodeSel`、`pen`、`transformMode`、`isolating`、`stylePickSource`。
  - `projects.ts:28` `flushProjectSave()` 挂在 `beforeunload` 上执行异步 IndexedDB 写入，浏览器卸载前不保证落盘（*推断*：高概率在快速关标签时丢最后 700ms 内的 IndexedDB 项目记录，好在 `localStorage` 自动保存是同步的）。

### 4.3 元素编辑、图层、组件与关联副本链路（[elements.ts](file:///c:/Users/liao-/Desktop/canvas/src/elements.ts)、[layerlist.ts](file:///c:/Users/liao-/Desktop/canvas/src/layerlist.ts)、[components.ts](file:///c:/Users/liao-/Desktop/canvas/src/components.ts)、[styles.ts](file:///c:/Users/liao-/Desktop/canvas/src/styles.ts)）

- **命名与行为矛盾（ISS-10，事实）**：`layerlist.ts:203` `collapseAllGroups()` 实际执行的是全选组内成员并弹出 `'已展开全部组合'`，与函数名和动作名完全相反；当前图层列表没有真正的折叠树状态。
- **SVG 解组与蒙版清理缺口（ISS-10，事实）**：`layerlist.ts:172` `ungroupSelected()` 用 `native` 元素替换 `imgEl` 后未调用 `sanitizeClipLinks()` / `sanitizeLightBindings()`，若原 SVG 图片被用作蒙版或轮廓逆光绑定目标，会遗留悬空引用。
- **图层拖拽限制缺失（事实）**：`layerlist.ts:39` 对锁定图层依然设置 `row.draggable = true`，允许拖拽改变其层级。
- **多选边界不一致（ISS-10、ISS-22，事实）**：
  - `styles.ts:17` `isFillableShape()` 未复用 `capabilities.ts` 的 `elCanFill()`，导致位图/光照/布尔元素在多选时被错误修改 `fill.mode`。
  - `shapepanel.ts:109,142` 与 `elements.ts:171` 仅支持单选调整，与 `capabilities.ts` 已设计的多选交集能力不匹配。
- **待优化**：`deleteSelected()` (`elements.ts`) 与 `deleteLayer()` (`layerlist.ts`) 删除逻辑重复；`layerlist.ts:18` `layerAnchorId` 未随项目切换/元素删除清空。

### 4.4 图片、PSD 导入、置入与裁剪链路（[image.ts](file:///c:/Users/liao-/Desktop/canvas/src/image.ts)、[imageimport.ts](file:///c:/Users/liao-/Desktop/canvas/src/imageimport.ts)、[image-picker.ts](file:///c:/Users/liao-/Desktop/canvas/src/image-picker.ts)、[cropper.ts](file:///c:/Users/liao-/Desktop/canvas/src/cropper.ts)）

- **异常与回退体验（ISS-09、ISS-18，事实）**：
  - `image-picker.ts:141` `placeImageFromFile` 在 `await readFileAsDataURL` / `putAsset` 之前就先调用了 `closeModal('placeImageModal')`，出错时用户看不到原弹窗上下文，且跨 `await` 未检查 `projectId`。
  - `cropper.ts:176` `cropConfirm` 直接按原图分辨率创建离屏 Canvas 并 `toDataURL('image/png')`，无最大像素/边长上限；打开期间缩放浏览器窗口也不会重算 `cropFrame` 坐标。
  - `imageimport.ts:193` 单个 PSD 图层无像素就抛出异常，导致 `decodePsdLayers` 整体失败并回退为合成图，牺牲了其余有效图层。
  - `imageimport.ts:250` 报错文案「请检查网络后重试」与离线单页应用定位不符。
  - `image.ts:69-74` `openSelectedImageQrScan()` 先调用 `openQrModal()`（触发一次无用的 `runGen()`），再切到 `'scan'` 标签。

### 4.5 二维码生成/识码与模板工作台链路（[qr.ts](file:///c:/Users/liao-/Desktop/canvas/src/qr.ts)、[qr-core.ts](file:///c:/Users/liao-/Desktop/canvas/src/qr-core.ts)、[templates.ts](file:///c:/Users/liao-/Desktop/canvas/src/templates.ts)、[template-core.ts](file:///c:/Users/liao-/Desktop/canvas/src/template-core.ts)、[template-convert.ts](file:///c:/Users/liao-/Desktop/canvas/src/template-convert.ts)）

- **SVG ID 冲突（ISS-06，事实）**：`template-core.ts:501` `vectorTemplateSvg` 每次重置 `defId = 0`，与 `templates.ts:169,233,574` 直接 `innerHTML` 挂载多个卡片/预览 SVG 叠加后，造成真实 DOM ID 冲突。
- **失败无回滚（ISS-07，事实）**：`templates.ts:617` 在导入成功前就改写 `state.model.canvas.w/h` 并 `syncCanvasSize()`，一旦后续异步拉取或拆分失败，画布尺寸已被篡改。
- **二维码数据校验绕过（ISS-10，事实）**：`qr.ts:1002,1056` 在 `makeLine(...)` 后直接覆写 `out.line.width = sw`，绕过 schema 的 `[1, 50]` 夹紧；保存/重载/撤销时线宽会跳变。替换原图分支（`qr.ts:1166`）清理了 `clipId` 但漏清 `light.bindId`。
- **导出与资产格式不一致（ISS-05，事实）**：二维码与图标库产生的百分号编码 SVG data URL 无法被 `assetExtension` 正确识别为 `.svg`，也无法通过 `validateAssets` 正则校验。
- **二维码弹窗异步防重/空态**：切换生成/识码时预览区有空态提示，做得较好；但 `templates.ts` 大图拉取无请求取消/loading 遮罩（仅禁用导入按钮并改按钮文案）。

### 4.6 导出链路（[exporter.ts](file:///c:/Users/liao-/Desktop/canvas/src/exporter.ts)、[vector-export.ts](file:///c:/Users/liao-/Desktop/canvas/src/vector-export.ts)、[actions.ts](file:///c:/Users/liao-/Desktop/canvas/src/actions.ts)）

- **蒙版集合错用与多页未排序（ISS-02，事实）**：`exporter.ts:514`、`vector-export.ts:70` 均使用 `state.model.elements` 计算 `maskIds`；多页 PDF（`exporter.ts:559-574`）直接传未排序的 `page.elements`。
- **导出交互缺口（ISS-28，事实）**：批量导出（`actions.ts:310-360`）仅靠 Toast 提示开始/结束，无逐项进度条、无取消按钮、弹窗在异步导出期间仍可被遮罩点击关闭；`doExport` 按钮禁用仅防按钮重复点击，未防其他入口并发调用。
- **范围边界细节（事实）**：`exportBoundsFor('canvas')` 未区分非法值（非 `'selection'` 一律视作整张画布）；`showExportModal` 打开时始终按画布宽度填充 `exportW`，未考虑默认选区范围时的宽度联动。

### 4.7 快捷键、右键菜单、文字清单与自定义字体（[shortcuts.ts](file:///c:/Users/liao-/Desktop/canvas/src/shortcuts.ts)、[hotkey-core.ts](file:///c:/Users/liao-/Desktop/canvas/src/hotkey-core.ts)、[contextmenu.ts](file:///c:/Users/liao-/Desktop/canvas/src/contextmenu.ts)、[text-inventory.ts](file:///c:/Users/liao-/Desktop/canvas/src/text-inventory.ts)、[fonts.ts](file:///c:/Users/liao-/Desktop/canvas/src/fonts.ts)）

- **多页面盲区（ISS-08，事实）**：`text-inventory.ts` 与 `fonts.ts`（用量统计与字体变化重测）均只遍历 `state.model.elements`（+ `components`），未包含 `model.pages` 其他页面。
- **误操作风险（ISS-09、ISS-22，事实）**：删除使用中的自定义字体无二次确认；文字清单批量替换无影响范围确认；热键 `assignOverride` 静默调整冲突键位（仅事后 Toast）。
- **死逻辑与口径漂移（ISS-22、ISS-23，事实）**：`shortcuts.ts:178,242-245` 存在已被顶部 `visibleModalId()` 拦截而永不可达的模态框 `Escape` 分支；`constants.ts:134` `SHORTCUTS` 仍保留过时按键说明；README 声明 `Delete / Backspace` 删除，而 `hotkey-core.ts:46` 仅绑定 `Delete`。
- **右键菜单不对称（ISS-22，事实）**：空白菜单含「原位粘贴」，物件菜单不含；两者「粘贴」图标不同（`clipboard` vs `download`）；物件菜单缺关联副本/组件/导出选中等常用项。

### 4.8 国际化、可访问性、响应式与权限

- **国际化**：全站中文单语言硬编码文案，未引入 i18n（若后续无多语言计划可暂不改造，见第 10 章待确认）。
- **可访问性（ISS-19，事实）**：14 个 `.modal` 中仅 `qrModal` 有 `role="dialog"`，0 个具备 `aria-modal="true"`，无焦点陷阱与关闭后焦点归还；202 个 `<button>` 未声明 `type="button"`；`contextmenu.ts` 缺 `role="menu"` / `role="menuitem"` 与方向键导航。正面点：`<html lang="zh-CN">`、`#statusSaved` 配 `role="status" aria-live="polite"`、支持 `prefers-reduced-motion`、`bindAccessibility()` 会补齐空按钮 `aria-label`。
- **响应式（事实）**：`style.css` 存在 `1180px`、`980px`、`900px`、`680px` 多档断点，窄屏下支持检查器悬浮。但 `style.css` 中同时存在两段 `980px` 媒体查询且 `rail`/`popover` 位置计算依赖运行时 `getBoundingClientRect()`（需在实机窄屏验证）。
- **权限与异常兜底**：纯前端项目无账号/角色/接口鉴权；剪贴板权限受限时已做 `execCommand` 回退（但实现重复 3 份）；`localStorage` / `IndexedDB` 失败多数场景已做 `catch` + Toast 降级，唯 `db.ts` `onblocked` 与 `resetToDefault` 漏清键位待完善。

---

## 5. 通用功能合并与通用面板专项

> 本章为重点审查内容。项目目前在多个业务模块和检查器卡片中存在高度相似的通用基础设施与面板逻辑。以下逐组给出位置、差异、合并决策、目标设计、迁移步骤及回归风险。

### 5.1 模态框（Modal）容器与生命周期管理

- **重复位置**：
  
  - DOM 模板：[index.html](file:///c:/Users/liao-/Desktop/canvas/index.html) 中 14 个 `.modal`（`cropModal`、`placeImageModal`、`exportModal`、`appDialog`、`shortcutsModal`、`textInventoryModal`、`arrayModal`、`divideModal`、`qrModal`、`iconLibraryModal`、`templateLibraryModal`、`fontManagerModal`、`selftestModal`、`aboutModal`）。
  - 打开逻辑：分散在 `cropper.ts`、`image-picker.ts`、`exporter.ts`、`utils.ts`、`hotkey-ui.ts`、`text-inventory.ts`、`array.ts`、`divide.ts`、`qr.ts`、`icon-library.ts`、`templates.ts`、`fonts.ts`、`selftest.ts`、`actions.ts` 中直接写 `$(id).style.display = 'flex'`。
  - 关闭逻辑：`closeModal(id)` 寄生在 [src/cropper.ts:209](file:///c:/Users/liao-/Desktop/canvas/src/cropper.ts#L209)；遮罩点击关闭列表硬编码在 [src/actions.ts:605](file:///c:/Users/liao-/Desktop/canvas/src/actions.ts#L605)；`visibleModalId()` 写在 [src/utils.ts:136](file:///c:/Users/liao-/Desktop/canvas/src/utils.ts#L136)。

- **差异分析**：
  
  - 宽度变体（标准 / `wide-content` / `dialog-content` / `crop-content` / `tpl-studio-modal` / `qr-studio-modal`）。
  - 关闭副作用（`cropModal` 需递增 `cropSession` 并清空 `cropState`；`appDialog` 需调用 `dialogCancel()`；`hotkey-ui` 录制态 Esc 需先退出录制）。
  - 异步任务保护（`exportModal` / `qrModal` / `templateLibraryModal` 需防运行中误关）。
  - 焦点策略（部分打开后聚焦输入框，多数无焦点恢复）。

- **是否建议合并**：**强烈建议合并（公共容器 + 生命周期钩子）**。

- **目标抽象位置与设计建议**：新建 `src/ui/modal.ts`：
  
  ```ts
  export interface ModalOptions {
      onClose?: () => void;
      canClose?: () => boolean;       // 异步任务进行中阻止误关
      initialFocus?: string | (() => HTMLElement | null);
      closeOnBackdrop?: boolean;      // 默认 true
  }
  export function registerModal(id: string, opts?: ModalOptions): void;
  export function openModal(id: string): void;     // 记录触发源、设 open/aria、移入焦点
  export function closeModal(id: string): boolean; // 校验 canClose、执行 onClose、归还焦点
  export function getTopModalId(): string | null;  // 栈顶弹窗
  ```
  
  配合 CSS `.modal.open { display: flex; }` 与 `role="dialog" aria-modal="true" aria-labelledby="..."`。

- **迁移步骤**：
  
  1. 新建 `src/ui/modal.ts` 并补单测（栈行为、Esc、`canClose`、焦点归还）。
  2. 先把 `cropper.ts:closeModal` 迁移并留短暂 re-export，移除 `actions.ts:605` 硬编码 ID 数组（改扫描 `.modal`）。
  3. 逐个替换 14 个模块的 `style.display = 'flex'/'none'` 为 `openModal`/`closeModal` 并注册 `onClose` / `initialFocus`。
  4. 为 `index.html` 全部 14 个 `.modal` 补齐 `role="dialog" aria-modal="true"`，清理 `shortcuts.ts:178,242-245` 死分支。

- **风险与回归点**：`tests/` 中部分字符串正则测试若直接查找 `style.display = 'flex'` 会失败（需同步改为行为断言）；`appDialog` 与 `cropModal` 的异步竞态守卫需重点回归；`qrModal` 内粘贴图片监听需与栈顶判定对齐。

### 5.2 浮层 / Popover / 菜单与全局 Escape / Resize 调度

- **重复位置**：
  - `src/bucket.ts:223-236`（`paintPopover`）
  - `src/linecap-ui.ts:163-177`（`lineCapPopover`）
  - `src/contextmenu.ts:43-50`（`canvasContextMenu` + 子菜单）
  - `src/rail.ts:289-295`（5 个侧边工具二级菜单）
  - `src/selectiontools.ts:113,623`（`shapeConvertMenu` + `styleBrushMenu`）
  - `src/hotkey-ui.ts:152`（录制快捷键捕获）
  - `src/shortcuts.ts:130,139,175,187,241`（5 处 Esc 分支）
  - `src/measure.ts:99`（行内数值编辑 Esc）
- **差异分析**：
  - 锚点方向不同（按钮右侧、按钮下方、鼠标坐标、元素包围盒附近），但**视口边缘夹紧定位、打开时互斥关闭同类、外点 `pointerdown` 关闭、`resize` 自动关闭、按层级响应 `Escape`** 的机制几乎完全一致。
  - `rail.ts` 内 `lineBtn` 与 `textBtn` 还完全重复了「未激活单击直达记忆工具 / 已激活或点右下 16×16 角标或右键展开菜单」逻辑（[src/rail.ts:242-274](file:///c:/Users/liao-/Desktop/canvas/src/rail.ts#L242-L274)）。
- **是否建议合并**：**强烈建议合并（统一浮层栈与定位工具）**。
- **目标抽象位置与设计建议**：新建 `src/ui/popover.ts`（`positionFloating(el, anchorRect, opts)`、`pushOverlay({ id, close, contains })`、`popOverlay(id)`、单一全局 `Escape` / `pointerdown` / `resize` 调度器）；`rail.ts` 抽出 `bindSplitToolButton({ btn, menu, isActive, getLastTool, setTool })`。
- **迁移步骤**：先建立无入侵 `src/ui/popover.ts` → 依次迁移 `lineCapPopover`、`paintPopover`、`contextmenu`、`rail` 菜单、`shapeConvertMenu`/`styleBrushMenu` → 清理各模块散落的 capture-phase Esc 与 `resize` 监听。
- **风险与回归点**：须保持正确优先级（行内输入编辑 > 快捷键录制 > Popover/菜单 > Modal > 预览模式 > 钢笔/镜像/样式刷/隔离 > 取消选中）；须回归 `paintPopover` 内点击原生取色器或 `input` 时不误触发外点关闭。

### 5.3 元素克隆与引用关系重映射

- **重复位置**（共 **5 处**）：
  
  1. `src/elements.ts:60-80`（`duplicateSelected`）
  2. `src/elements.ts:83-105`（`cloneSelectedInPlace`）
  3. `src/elements.ts:114-137`（`pasteFromClipboard`，死代码）
  4. `src/array.ts:19-43`（`cloneForOffset`）
  5. `src/pages.ts:52-57`（`pageOperation('duplicate')` — **已实证漏调 `rekeyLightClones`！**）
  6. （另有 `src/clipboard.ts:40-62` `pasteElements` 为第 6 处近似实现）

- **差异分析**：位移 `(dx, dy)` 不同；是否保留/重映射 `groupId` 与 `linkId` 不同（复制副本/粘贴默认解组断开关联，阵列/复制页面则重映射保留）；是否选中并立即 `commit()` 不同。

- **是否建议合并**：**必须合并**（已发生因复制粘贴代码导致的功能 Bug）。

- **目标抽象位置与设计建议**：在 `src/model.ts`（或新建 `src/model-clone.ts`）提供纯函数：
  
  ```ts
  export interface CloneOptions {
      dx?: number;
      dy?: number;
      groupMode?: 'drop' | 'remap';
      linkMode?: 'drop' | 'remap';
      keepLocked?: boolean;
      newId?: () => string;
      zStart?: number;
  }
  export function cloneElements(src: readonly CanvasElement[], opts?: CloneOptions): CanvasElement[];
  ```
  
  内部统一完成深拷贝、生成 `idMap`、重映射 `clipId`、重映射 `groupId`/`linkId`、清空组件标识、调用 `validateElement` 与 `rekeyLightClones`。

- **迁移步骤**：编写 `cloneElements` 及覆盖光组/剪切蒙版/编组/关联副本的单测 → 逐一替换 `array.ts`、`pages.ts`、`clipboard.ts`、`elements.ts` → 删除死代码 `elements.ts:copyToClipboard/pasteFromClipboard`。

- **风险与回归点**：须回归 `Ctrl+D` 副本与原件脱离关联、阵列副本保留组内蒙版、复制页面光组与原页完全独立且 `origin/target` 坐标正确、`Alt+拖动` 原位复制层级置顶。

### 5.4 剪贴板文本复制工具

- **重复位置**（**3 处**）：
  1. `src/copy-color.ts:5-26`（`copyHexColor`）
  2. `src/text-inventory.ts:54-68`（`copyPlainText`）
  3. `src/qr.ts:1218-1244`（`copyQrSvg`）
- **差异分析**：仅输入校验（HEX 规范化 vs 任意文本）和 Toast 提示文案不同，底层 `navigator.clipboard.writeText` + 隐藏 `<textarea>` + `execCommand('copy')` 回退逻辑 100% 重复。
- **是否建议合并**：**建议合并**。
- **目标抽象位置与设计建议**：在 `src/utils.ts` 或新建 `src/clipboard-utils.ts` 导出 `copyTextToClipboard(text: string): Promise<boolean>`；`copy-color.ts` 仅保留 HEX 格式化后调用该方法。
- **迁移步骤**：抽公共函数 → 替换 3 处调用 → 补单测（模拟 `navigator.clipboard` 抛错走回退分支）。
- **风险与回归点**：低风险；注意保留 `readonly`、`position: fixed`、`opacity: 0` 防止页面滚动跳动。

### 5.5 屏幕吸管（EyeDropper）封装

- **重复位置**（**2 处**）：
  1. `src/actions.ts:91-110`（`pickScreenColor`，写入当前 `bucketSlot` 并切颜料桶）
  2. `src/swatches.ts:363-376`（`eyedropper`，调用 `applySwatch` 直接涂选中物件/背景）
- **差异分析**：原生 `EyeDropper` 调用、HEX 校验、不支持时降级 `setTool('eyedropper')`、复制色值与取消异常忽略完全重复；差异仅在取色后的 `onPick(hex)` 回调。
- **是否建议合并**：**建议合并**。
- **目标抽象位置与设计建议**：在 `src/color-utils.ts` 或 `src/swatches.ts` 抽 `pickScreenHex(onFallback?: () => void): Promise<{ hex: string; copied: boolean } | null>`，两处各自只保留业务消费回调。
- **迁移步骤**：抽函数 → 替换两处入口 → 验证 Chrome/Edge 原生吸管与 Firefox/非安全上下文内置吸管降级。
- **风险与回归点**：低风险；注意保留用户点击取消（AbortError）时不弹错误 Toast。

### 5.6 图片文件入库与可编辑 SVG 探测

- **重复位置**（**3 处**）：
  1. `src/image.ts:98-140`（`insertDecodedImage`）
  2. `src/cropper.ts:35-48`（`handleCropFile`）
  3. `src/image-picker.ts:95-150`（`applyImageFill` / `placeImageFromFile`）
- **差异分析**：读取文件 → `loadImage` 解码 → `uid('img')` → `putAsset` → 校验 `projectId` → `isSvgDataURL` → `svgUniformFill` → 回填 `el.fill` 的流程重复 3 遍（其中 `image-picker.ts` 漏掉了 `projectId` 校验！）。
- **是否建议合并**：**建议合并**。
- **目标抽象位置与设计建议**：新建 `src/asset-service.ts` 提供 `ingestImageDataURL(dataURL, opts)` / `applyImageAssetToElement(el, assetId, originalAssetId, dataURL)`，统一返回 `{ assetId, svgEditable, uniformFill }` 并内置 `projectId` 竞态校验钩子。
- **迁移步骤**：抽出服务函数并补单测 → 替换 `image.ts`、`cropper.ts`、`image-picker.ts` 中重复逻辑。
- **风险与回归点**：中低风险；重点回归 SVG 图标置入后可换色、PSD 多图层批量入库、裁剪后保留原图 `originalAssetId` 与 `fit`。

### 5.7 颜色解析、Hex 输入与混色工具

- **重复位置**：
  - `mixHex`：`src/style.ts:8` 与 `src/template-core.ts:125`（实现几乎逐字一致）。
  - Hex 解析与规范化：`src/swatches.ts:395`（`applyHexInput`）、`src/bucket.ts:174`（`parseHexInputValue`）、`src/qr.ts:93`（`syncColorPair`）。
  - CSS 颜色解析：`src/template-convert.ts:31`（`parseCssColor`）与 `src/color-sample.ts:38`（`parseCssColorRgb`）。
- **差异分析**：支持 3 位简写 / 6 位 / `#` 前缀 / `rgb()` / `color(srgb ...)` 与 alpha 返回值略有差异，且 `qr.ts` 的 `syncColorPair` 不支持输入 3 位简写或无 `#` 容错。
- **是否建议合并**：**建议合并到纯函数工具模块**。
- **目标抽象位置与设计建议**：新建 `src/color-utils.ts`（零 DOM 依赖），导出 `normalizeHex`、`parseCssColor`、`mixHex`；DOM 侧复用 `bindColorField(pickerEl, hexEl, opts)`（下沉至 `src/ui/controls.ts`）。
- **迁移步骤**：建 `color-utils.ts` → `style.ts` 与 `template-core.ts` 改为 re-export/import → 逐步替换 `bucket.ts`/`qr.ts`/`swatches.ts`/`template-convert.ts`。
- **风险与回归点**：低风险；须确保 `template-core.ts` 保持零 DOM 依赖，且 `normalizeHex` 兼容 `#RGB` 与无 `#` 输入，聚焦中输入不回弹。

### 5.8 通用「滑块 + 数值 + 单位」与「颜色域」基础控件

- **重复位置**：
  
  - 滑块与数值双向绑定手工散落在 [src/actions.ts](file:///c:/Users/liao-/Desktop/canvas/src/actions.ts)（`transparencyStepRange`/`transparencyAngle`/`transparencyStartAlpha`/`transparencyEndAlpha`/`curveCornerRadius`/`curveStrokeGradAngle`）、`src/shapepanel.ts`（动态行 + `cornerSizeRange/Num`）、`src/lightpanel.ts`（`lightIntensityInput`/`lightFeatherInput`）、`src/railstroke.ts`（`paintPopWidthRange/Num`）、`src/swatches.ts`（`strokeWidth`/`strokeWidthInput`/`strokeGradAngle/Num`）、`src/styles.ts`（`elGradAngle`/`lineWidth`/`wavyAmp`/`wavyFreq`/`gradAngle`）、`src/templates.ts`（`tplScaleRange/Value`）。
  - **共 15+ 组手工双绑代码**，且范围夹紧、空字符串处理、聚焦时不覆盖、松手立即 `commit()` 的细节各不相同。

- **是否建议合并**：**强烈建议合并为配置化控件工厂**。

- **目标抽象位置与设计建议**：新建 `src/ui/controls.ts`：
  
  ```ts
  export function bindRangeNumberPair(cfg: {
      rangeId: string; numId: string; min: number; max: number; step?: number;
      round?: (v: number) => number;
      onInput: (value: number) => void;
      onCommit?: (value: number) => void;
  }): { setValue(v: number): void; setDisabled(d: boolean): void };
  ```
  
  以及 `bindSegmentedControl(containerId, attr, onSelect)`（统一取代 `syncSeg`/`syncLineStyleSeg`/`syncWavyDashSeg`/`syncLineCapModeSeg`/`syncModeButtons`/`cornerModeSeg`）。

- **迁移步骤**：新建 `controls.ts` 及 fake-dom 单测 → 先从 `transparency` 与 `shapepanel` 试水 → 逐步替换 `swatches`/`styles`/`lightpanel`/`railstroke`/`templates` 并删去 `actions.ts` 中几十行胶水 handler。

- **风险与回归点**：低风险；重点校验聚焦编辑时输入清空、负号、小数点不被 `setValue` 回弹，以及拖动 `input` 防抖提交 vs `change` 立即 `commit`。

### 5.9 通用「填充 / 渐变 / 描边」属性面板抽象（核心痛点）

- **重复位置**：
  
  - [index.html](file:///c:/Users/liao-/Desktop/canvas/index.html) 与 [src/panel.ts](file:///c:/Users/liao-/Desktop/canvas/src/panel.ts) / [src/styles.ts](file:///c:/Users/liao-/Desktop/canvas/src/styles.ts) / [src/swatches.ts](file:///c:/Users/liao-/Desktop/canvas/src/swatches.ts) 中同时维护 **5 套相似的 Paint 面板**：
    1. 形状/文字填充（`#shapeFillControls`：`elBgType`/`elColorInput`/`elGradEditor`/`elGradAngle`/`elGradPosX/Y`/`elAlphaInput`）
    2. 曲线填充（`#curveFillControls`：`curveFillEnabled`/`curveFillMode`/`curveFillColor`/`curveGradEditor`/`curveFillAngle`/`curveFillPosX/Y`/`curveFillAlpha`）
    3. 通用描边（`#styleStrokeControls`：`strokeColor`/`strokeWidth`/`strokeStyle`/`strokePaintMode`/`strokeGradEditor`/`strokeGradAngle`/`strokeGradPosX/Y`）
    4. 曲线描边（`#curveStrokeGradientControls`：`curveStrokeEnabled`/`curveStrokeColor`/`curveStrokePaintMode`/`curveStrokeGradEditor`/`curveStrokeGradAngle`/`curveStrokeGradPosX/Y`）
    5. 画布背景（`#canvasBgBlock`：`bgType`/`bgColorPicker`/`gradStart`/`gradEnd`/`gradAngle`/`gradPosX/Y` — **差异**：缺少多色标编辑器）

- **差异分析**：
  
  - 共同点：都有模式选择（`solid`/`linear`/`radial`/`conic`）、纯色选择器+HEX、渐变条+角度+中心坐标 X/Y（径向隐藏角度、线性隐藏中心）。
  - 差异点：曲线多了启用勾选框（填充仅闭合可用）；画布背景暂不支持多色标与透明；描边多了线宽/虚实线/对齐方式；元素填充多了 `groupStops` 组级渐变映射。

- **是否建议合并**：**建议通过「统一 PaintPanel 组件 + 配置化插槽」合并**（注意：*不建议*把曲线的 `strokeOn`/`filled` 状态模型强行扁平化合并进 `Stroke`，只需统一 UI 面板与适配器）。

- **目标抽象位置与设计建议**：新建 `src/ui/paint-panel.ts`，由适配器驱动同一套 DOM 结构/控制器：
  
  ```ts
  export interface PaintPanelAdapter {
      read(): { enabled?: boolean; mode: FillMode; color: string; stops: GradientStop[]; angle: number; posX: number; posY: number; alpha?: number; };
      write(patch: Partial<PaintValue>, commitNow: boolean): void;
      capabilities(): { canEnable?: boolean; canAlpha?: boolean; canGradient?: boolean; multiStop?: boolean; };
  }
  ```
  
  顺带把画布背景也接入多色标编辑器，补齐 `updateCanvasBg` 丢 `stops` 的短板。

- **迁移步骤**：先将 `gradeditor.ts`（已成功合并为 2 份共享状态，架构思路正确！）与 `ColorField`、`RangeNumberPair` 收敛为 `PaintPanel` → 先合并「通用描边」与「曲线描边」→ 再合并「普通填充」与「曲线填充」→ 最后接入画布背景。

- **风险与回归点**：高关注度！须重点回归 `groupStops` 组合整体渐变、文本选区行内改色（`state.isTextEditing` 分支）、颜料桶联动、以及 `tests/` 中大量直接引用 `#elBgType`/`#curveFillMode` 等 DOM ID 的文本正则测试（需同步迁移测试）。

### 5.10 通用面板容器（InspectorCard / Settings / Filter / Form）与**不建议合并**的边界

- **可合并场景**：
  - **可折叠检查器卡片**：[index.html](file:///c:/Users/liao-/Desktop/canvas/index.html) 多个 `.panel-card.collapsible` 依赖 `data-act="toggleCard"`，但 `lightpanel.ts`/`panel.ts` 各自直接写 `classList.remove('collapsed')` 与 `style.display`。可抽象 `InspectorCard` 控制器统一显隐、折叠记忆、禁用态和标题提示。
  - **搜索 + 筛选 + 空态 + 网格/列表容器**：图层面板（`layerSearch`+`layerTypeFilter`）、图标库（`iconSearchInput`+`iconLibraryGrid`+`iconLibraryEmpty`）、模板工作台（`tplSearchInput`+`tplTabs`+`tplGridEmpty`）、文字清单（`textFindInput`+`textInventoryList`）都重复实现了「输入过滤 → 清空容器 → 渲染空态或列表项 → 更新计数文案」。建议抽轻量 `renderFilteredCollection(opts)` 工具函数。
  - **参数型小表单弹窗**：`arrayModal` 与 `divideModal` 均为「参数输入 + 作用域提示 + 校验 + 提交 + 关窗 + Toast」，可复用统一表单弹窗提交骨架。
- **明确不建议强行合并的场景及原因**：
  - **`qrModal` 与普通表单弹窗**：QR 工作台包含双模式（生成/识码）、4 视图切换（矢量/对比滑块/源码/框选 ROI）、拖放/粘贴与实时 Canvas 分析，强行配置化会制造过度复杂的 DSL，只应复用外层 Modal 壳体与基础控件。
  - **`templateLibraryModal` 与 `iconLibraryModal`**：图标库是极简单色插入列表；模板库包含分类、收藏、产品×配色矩阵、比例换算与 iframe 拆分，业务差异大，只应复用搜索空态 helper 与 Modal 壳体。
  - **属性检查器的「几何/变换」与「光照参数」数据模型**：虽需通过事件总线同步 `blendMode`（消除 `swatches.ts ↔ lightpanel.ts` 双向直写 DOM），但不应合并业务逻辑。

---

## 6. 架构与代码质量

### 6.1 模块依赖与循环依赖（核心架构问题）

通过 Tarjan 强连通分量（SCC）扫描 `src/*.ts` 运行时依赖图（排除 `import type`）：

- **事实**：
  
  - 存在 **1 个包含 50 个模块的巨型运行时循环依赖 SCC**（覆盖 `actions, array, boolean, bucket, clip-actions, clipboard, components, contextmenu, cropper, divide, effects, elements, exporter, eyedropper, fonts, guides, history, icon-library, image, image-picker, interaction, layerlist, layers, lighting, lightpanel, linecap-ui, linked, measure, mirror, pages, panel, project, projects, qr, rail, railstroke, render, richtext, selection, selectiontools, selftest, shapepanel, shortcuts, snap, styles, swatches, theme, tools, vector-export, view`）。
  - 存在 **1 个包含 5 个模块的底层循环依赖 SCC**：`db, model, shapes, state, utils`。
  - 存在 **28 对直接双向引用（A ↔ B）**，典型如 `history ↔ render`、`history ↔ panel`、`history ↔ projects`、`history ↔ pages`、`interaction ↔ render`、`interaction ↔ panel`、`interaction ↔ richtext`、`interaction ↔ tools`、`exporter ↔ render`、`exporter ↔ vector-export`、`actions ↔ exporter`、`actions ↔ shortcuts`、`model ↔ state`、`db ↔ state`。
  - **高扇出模块**：`actions`（56）、`interaction`（39）、`main`（31）、`selftest`（30）、`render`（24）、`shortcuts`（23）、`panel`（22）、`tools`（20）、`swatches`（19）、`exporter`（19）。
  - **伪动态导入绕环**：`clip-actions.ts:8`、`components.ts:73-131`、`fonts.ts:11`、`layers.ts:14`、`eyedropper.ts:110` 动态 `import()` 的目标均已被 `main.ts` 静态引入，未带来任何拆包收益，仅用于规避循环初始化问题。

- **建议目标分层**：
  
  ```
  core/* (纯函数/零 DOM：constants, types, geometry, color-utils, *-core)
     ↑
  store/* (单一状态 + 事件总线：state, model, history, db)
     ↑
  services/* (无 UI 业务：asset-service, export-service, project-service)
     ↑
  canvas/* (渲染与交互：render, interaction/*, hit-test, snap, measure, guides)
     ↑
  ui/* (通用控件与面板：modal, popover, controls, paint-panel, inspector/*)
     ↑
  app/* (装配与入口：main, actions, shortcuts, contextmenu)
  ```
  
  通过极简的 typed EventEmitter（如 `bus.emit('model:changed')`、`bus.emit('selection:changed')`、`bus.emit('view:changed')`）切断 `history ↔ render ↔ panel ↔ interaction` 互引，并用 `madge` / `dpdm` 在 CI 监控循环依赖增长。

### 6.2 超大模块与单一职责违背

- `src/interaction.ts`（1,985 行 / 66 函数 / 扇出 39）：同时承担坐标变换、18 种 `Interaction` 指针状态机、曲线节点编辑、钢笔工具、直线草稿及检查器表单回填（`syncGeoInputs`/`syncPivotInputs`/`syncLineStyleSeg`/`syncWavyDashSeg`/`updateCurveNodePanel`）。**建议拆分**：`coords.ts`、`curve-ops.ts`、`pen-tool.ts`、`line-tool.ts`、`pointer-machine.ts`，将面板同步迁回 `panel.ts`。
- `src/qr.ts`（1,268 行）：混合弹窗状态、事件绑定、ROI 框选、对比滑块、Logo 圆形裁切、图元转原生元素与文件导出。**建议拆分**：`qr-modal.ts`（UI/视图）、`qr-to-elements.ts`（原生元素转换，零 DOM 依赖便于测试）、`qr-canvas-io.ts`（像素采样/裁切）。
- `src/template-convert.ts`（1,430 行）：混合 CSS 颜色/渐变解析、字体注入、DOM 遍历、元素缩放与 iframe 生命周期。**建议拆分**：`css-parse.ts`（纯函数）、`template-dom-walker.ts`、`template-loader.ts`。
- `src/actions.ts`（726 行 / 扇出 56）：集中了所有动作、导出编排、`EyeDropper`、事件委托、触屏双指缩放与可访问性初始化。**建议按域拆分为**：`actions/edit.ts`、`actions/file.ts`、`actions/tools.ts`、`actions/ui.ts` 与 `touch.ts`、`a11y.ts`（注意：现有 `src/touch.ts` 仅 9 行，逻辑实际堆在 `actions.ts`）。

### 6.3 跨层反向依赖与隐式 DOM 耦合

- `src/panel.ts` 反向导入 `interaction.ts`；`src/exporter.ts` 反向导入 `actions.ts`（`batchExport` / `updateExportSummary`）；`src/styles.ts` 与 `src/image.ts` 直接修改 `#geoH`；`src/swatches.ts` 与 `src/lightpanel.ts` 互相直写对方控件 DOM；`src/contextmenu.ts:154` 读取 `#fontFamilyInput` 的 `<option>` 文本。
- `src/cropper.ts:209` 导出全局 `closeModal(id)`。
- **建议**：所有 DOM 更新归属所属面板的 `sync*()`，外部只改模型并通过事件/回调通知面板刷新；数据列表（字体、画布预设、模式选项）一律从 `*-core.ts` / `constants.ts` 导出。

### 6.4 死代码、硬编码与配置管理

- 死导出（ISS-23）：`constants.ts:134` `SHORTCUTS`、`db.ts:32,44` `idbPut`/`idbGet`、`elements.ts:108,114` `copyToClipboard`/`pasteFromClipboard`、`swatches.ts:276` `applyStyleChange`。
- `localStorage` key 分散（ISS-26）：`constants.ts`（4 个）、`templates.ts:24`（`FAV_KEY`）、`selftest.ts:1163`（`__selftest__`）。`resetToDefault()` 未清除 `FAV_KEY` 和 `TEXT_LAYOUT_REV_KEY`。
- `src/utils.ts:136` `visibleModalId()` 依赖内联 `style.display === 'flex'` 字符串判断，若改用 CSS 类则失效。
- `src/actions.ts:127-129` 等多处 `arg!` 非空断言无运行时校验。
- `style.css`（ISS-25）：1,338 行、46 处 `!important`、34 个离散 `z-index`（最高 `99999`）；`index.html` 中 53 处内联 `style="display:none"`；`#elBgType` 与 `#curveFillMode` 等 `<option>` 重复定义。

### 6.5 类型定义与契约亮点/短板

- **亮点**：全面启用 TS 严格模式且零 `any`、零 `@ts-ignore`，核心结构（`CanvasElement`、`Interaction` 判别联合）建模清晰。
- **短板**：
  - `src/model.ts:22` `makeFill` 漏转 `radialSizeX`/`radialSizeY`（类型有、运行丢）。
  - `src/qr.ts:1002,1056` 直接覆写 `out.line.width = sw` 破坏 `makeLine` 契约范围 `[1, 50]`。
  - `src/actions.ts:75` `ACTIONS: Record<string, ActionFn>` 为弱类型字符串表，`data-act` 拼写错误无法在编译期发现（可改 `as const` / 联合键类型）。

---

## 7. 性能、安全与可维护性

### 7.1 性能与包体积（实测数据）

1. **静态资源严重膨胀（ISS-16）**：
   - `public/templates/` 共 **126.41 MB**（493 文件），其中 `poster/` 占 **101.48 MB**（222 张单张 ~1 MB 的 PNG），`src/fonts/` 占 **23.27 MB**（5 个 Noto Sans/Serif SC woff2：**与 `@fontsource-variable/*` 重复**）。
   - `dist/` 达 **149.87 MB**（805 文件），其中 `dist/assets/` **23.29 MB**，单独 `lxgw-wenkai-latin-500-normal-*.woff2` 达 **7.06 MB**（*推断*：该字重包内含 CJK 字符导致文件名标注 latin 却达 7 MB，待确认实际字符集）。
   - **`vite.config.ts` 预缓存策略**：`PRECACHE` 包含全部 312 个 bundle 产物（23.29 MB），连按需导入的 `ag-psd`（366.7 KB）与全部字体都被首访强行并发 `cache.add()`；同时 `fetch` 处理器将 `public/templates/poster/` 中每张被浏览的 1 MB PNG 永久写入缓存，且 `activate` 保留上一版完整缓存（`stale.slice(0, -1)`），无容量上限与淘汰策略。
2. **主包未做业务懒加载（ISS-16）**：
   - `index-DlGISvSJ.js` **960.6 KB**（单一 chunk），静态打入了 `selftest.ts`（98.6 KB 源码）、`qr-vectorize.ts`（156 KB 源码）、`template-gallery-core.ts`（120 KB 源码）、`template-convert.ts`（70 KB 源码）、`template-vector-extra-*.ts`（191 KB 源码）。改为打开对应弹窗/触发自检时动态 `import()` 可立减一半以上首屏 JS 体积。
3. **运行时渲染与存储开销（ISS-17）**：
   - `db.ts:173` 启动时全量解码所有历史项目 Blob 至 `state.assets`；删项目不回收无引用 Blob/alias。
   - `model.ts:700` `snapshotJSON()` 每次提交对当前页执行 `deepCopy`（`JSON.parse(JSON.stringify(...))`）并序列化全部页面；`history.ts` 保留 50 份完整 JSON 字符串，无总内存上限。
   - `layerlist.ts:20` `renderLayerList()` 每次选区/编辑变化都全量清空并重建所有 DOM 节点及 4 个子按钮；`components.ts:36` 在 `assets` 标签页打开时随每次 `updateUI()` 全量重绘所有组件缩略图。
   - `gradeditor.ts:104` 拖动色标时每个 `pointermove` 同步全量 `render()` + `emit()`，建议用 `requestAnimationFrame` 合帧并在 `pointerup` 提交一次历史。

### 7.2 安全与数据保护

- **XSS 检查（事实）**：全局共扫描到 22 处 `innerHTML`，主要集中在 SVG 标记与静态控件模板。`template-core.ts:479` 与 `qr-core.ts:328` 均对文本与属性做了 `esc()` 转义；`vector-export.ts` 对文本做了 `xmlEscape()`；`shapepanel.ts` 与 `alignguide.ts` 仅插入内部常量配置。**当前未发现直接可控的用户文本 XSS 注入路径**。但 `shapepanel.ts:25` 与 `alignguide.ts:63` 仍建议统一改为 `textContent`/DOM 构造以保持纵深防御。
- **iframe 隔离缺失（ISS-18，事实）**：`template-convert.ts:1388` 创建隐藏同源 `iframe` 渲染 `public/templates/src/*.html` 未设置 `sandbox` 属性。虽模板均为仓库内置静态资源（未扫出外部 `http(s)://` 请求），但仍属防御薄弱点。
- **ZIP 解析防护（ISS-18，事实）**：`src/zip.ts:104-121` 仅检查 `pos + 46 > bytes.length` 与 `start + size > bytes.length`，未校验 `crc32`、未限制最大条目数与总展开字节数；`project-package.ts:68` 对文件名做了白名单正则 `/^[A-Za-z0-9_]{1,120}$/`（防 Zip Slip 做得不错）。另 `method !== 0` 会拒绝任何使用 deflate 的标准 `.zip` 备份包。
- **隐私声明核实（事实）**：除同源 `./version.json` 与 `./templates/*` 外，源码中未发现任何第三方域 `fetch`/`XMLHttpRequest` 请求，与离线声明一致。
- **错误与敏感信息**：纯前端无密钥/Token/Cookie 暴露风险。

### 7.3 可维护性风险

- 50 模块 SCC 与 `interaction.ts` / `qr.ts` 超大文件（ISS-15）。
- 34 个测试文件包含源码正则/字符串断言（ISS-20），任何等价重构（重命名局部变量、提取函数、改写表达式）都可能引发误报。
- 34 个离散 `z-index` 与 46 处 `!important`（ISS-25）。
- `.compare/` 50.93 MB 未被 `.gitignore` 忽略且当前工作区混杂大量未提交修改（ISS-21）。
- 缺乏统一错误日志与诊断收集（ISS-29）。

---

## 8. 测试、文档与工程化

- **测试现状（亮点与风险并存）**：
  - 亮点：Vitest 执行极快（8.21s 完成 69 文件 / 493 用例），核心纯逻辑（`*-core.test.ts`、`capabilities-unified.test.ts`、`qr-core.test.ts`、`vector-boolean.test.ts`）覆盖度好。
  - **高风险债务（ISS-20）**：**34 / 69 个测试文件使用 `readFileSync` / `read('../src/...')` 做源码文本断言**（Top：`text-tool-fixes.test.ts` 35 处、`line-cap.test.ts` 18 处、`text-fit.test.ts` 17 处、`stroke-line.test.ts` 13 处、`contextmenu.test.ts` 11 处）。
  - **测试盲区**：未覆盖多页面导出/打包/资源重映射往返（若覆盖则 ISS-01/ISS-02 可立即暴露）、`makeFill` 的 `radialSizeX/Y` 往返（ISS-03）、百分号编码 SVG 项目包往返（ISS-05）、多卡片 `vectorTemplateSvg` ID 唯一性（ISS-06）、`update.ts` 弹窗打开期间不强刷（ISS-04）、并发 `appConfirm`/`appPrompt`（ISS-09）。
  - **自检模块位置（ISS-16）**：`src/selftest.ts`（1,429 行 / 59 个 `check()`）被静态打入生产主包，应改动态 `import()`；部分用例直接操作当前全局 `state`/`localStorage`（如 `__selftest__`），需确保异常时也能完全恢复状态。
- **工程化缺口（ISS-20、ISS-21）**：
  - 无 ESLint / Prettier / Biome 配置及 `lint`、`format` npm scripts。
  - `.github/workflows/deploy.yml` 未在构建部署前执行 `npm test`。
  - `.gitignore` 缺失 `.compare/`。
- **文档滞后（ISS-24）**：
  - [README.md](file:///c:/Users/liao-/Desktop/canvas/README.md)（v1.4.0）与实际严重不符：测试数（写 243/48 文件，实为 493/69）、图标数（写 32，实为 40）、模板数（写 4 套，实为 21+50=71 套）、自检数（写 42，实为 59）、依赖描述（README 写「仅 `ag-psd`」，`#aboutModal` 写「零依赖」，实际 3 个运行时依赖）、删除快捷键（写 `Delete / Backspace`，实际仅 `Delete`）。

---

## 9. 优先级路线图

### 阶段一：立即处理（建议 1–3 天，止血与基线安全）

1. **ISS-21**：将 `.compare/` 加入 `.gitignore`，整理并按主题提交当前 45+32 处未提交改动，建立可回滚基线。
2. **ISS-01 + ISS-02 + ISS-05**：修复多页面导出/打包/资源收集/重映射、`clipMaskIdSet` 错用与多页 PDF 未排序、`assetExtension` 与 `DATA_IMAGE_RE` 兼容百分号编码 SVG；补齐对应集成单测。
3. **ISS-03**：在 `makeFill()` 中保留并校验 `radialSizeX` / `radialSizeY`，补齐往返单测。
4. **ISS-04**：改造 `update.ts` 自动强刷逻辑为「非侵入式提示条 / 安全空闲且无弹窗才提示更新，确认后等待落盘再刷新」。
5. **ISS-20（最小闭环）**：在 `.github/workflows/deploy.yml` 加入 `npm test` 门禁。

### 阶段二：近期处理（建议 1–2 周，稳定性 + 瘦身 + 基础设施）

1. **缺陷修复批次**：ISS-06（SVG ID 碰撞）、ISS-07（模板导入原子事务/回滚）、ISS-08（多页面光组克隆/自定义弹窗/删除确认/文字清单与字体全页覆盖）、ISS-09（弹窗队列、删使用中字体确认、裁剪上限与 resize、项目切换状态复位）、ISS-10（`qr.ts` 线宽契约与解绑、SVG 解组清理、`collapseAllGroups` 语义、`styles.ts` 复用 `capabilities` 与背景多色标）。
2. **体积与离线优化**：ISS-16（`selftest`/`qr`/`templates` 动态导入；去重 `public/templates/src/fonts/` 23.27 MB；精简 SW `PRECACHE` 并为模板 PNG 设缓存上限；评估 PNG 转 WebP）。
3. **安全与工程化**：ISS-18（`iframe` `sandbox`、`zip.ts` 校验与上限、PSD 单层容错与离线提示修正）、ISS-20（接入 ESLint/Prettier 或 Biome，冻结新增源码正则测试）、ISS-23/ISS-24（清理死导出、同步 README 与 `#aboutModal`）。

### 阶段三：后续优化（建议 3–6 周，通用层与架构解耦）

1. **统一 UI 基础设施**：ISS-11（`ui/modal.ts`）→ ISS-12（`ui/popover.ts` + 单一 Escape/resize 栈）→ ISS-19（14 弹窗 ARIA/焦点陷阱、`type="button"` 补全）。
2. **公共能力合并**：ISS-13（`cloneElements`、`copyTextToClipboard`、`pickScreenHex`、`ingestImageAsset`、`color-utils.ts`）→ ISS-26（集中 storage keys 与可变状态）。
3. **通用面板重构**：ISS-14（`controls.ts` + `paint-panel.ts` + `InspectorCard` + `renderFilteredCollection`），消除跨模块直接写对方 DOM。
4. **架构拆环与大文档性能**：ISS-15（拆分 `interaction.ts`/`qr.ts`/`template-convert.ts`/`actions.ts`，引入事件总线消除 50 模块 SCC 与伪动态导入）→ ISS-17（按需资产加载与孤儿 Blob GC、增量历史快照、组件缩略图缓存、图层列表增量渲染）。
5. **长期治理**：ISS-22（右键菜单/热键冲突/多选批调）、ISS-25（CSS 拆分与 `z-index` token 化）、ISS-27（契约细节）、ISS-28（交互预览与进度条）、ISS-29（本地错误诊断日志）、ISS-30（归档 `coreldraw-roadmap.html`）。

---

## 10. 待确认问题

以下业务规则或技术决策无法仅从代码确定，需由你确认后再决定重构细节：

1. **多页面产品定位**：多页面文档的正式语义是否要求「`.canvas` / `.cstudio` / `.zip` 完整包含全部页面、文字查找替换跨全页、自定义字体统计跨全页、Undo/Redo 按页独立还是全局共享」？
2. **模板静态资源与离线策略**：`public/templates/poster/`（101.48 MB PNG）是否必须随 GitHub Pages 全量发布并允许离线缓存？是否接受将其转换为 WebP/AVIF（体积通常可降 60–80%）或仅保留原生矢量模板 + `_thumbs/` 预览图，把高清 PNG 按需托管/导出时再渲染？
3. **模板 HTML 脚本与 `iframe` `sandbox`**：`public/templates/src/templates/*.html` 与 `engine.js` 的动态排版是否依赖访问宿主同源属性或仅需要 `sandbox="allow-same-origin allow-scripts"`？（未逐行审读 `engine.js` 与全部 17 个模板 HTML，暂标待确认。）
4. **内置字体 `lxgw-wenkai` 体积取舍**：`dist/assets/lxgw-wenkai-latin-500-normal-*.woff2` 单文件达 7.06 MB（且被首访预缓存），是否确需离线首屏预缓存全量字形，还是改为按需加载/用户首次选用该字体时再写入 SW 缓存？
5. **`Delete / Backspace` 与热键习惯**：是否需要恢复 `Backspace` 删除选中物件（与 README 对齐），以及 Photoshop / Illustrator 两套预设的默认方案应以哪套为准（当前 `db.ts` 默认 `'illustrator'`）？
6. **`collapseAllGroups` 预期语义**：是希望真正实现「图层组折叠/展开树状 UI」，还是仅修正函数名/按钮文案为「展开/选中全部组合」？
7. **自动更新策略（`update.ts`）**：检测到新版本时，倾向「顶部/底部非侵入横幅 + 用户点击立即刷新」，还是「允许在无弹窗且非异步任务空闲时静默刷新」？
8. **`.zip` 项目包压缩兼容性**：`zip.ts` 是否需要支持用户用系统工具解压修改后再 deflate 重新压缩的 `.zip`（可借助浏览器原生 `DecompressionStream('deflate-raw')`），还是仅支持应用自己生成的 store 无压缩包？
9. **当前未提交的工作区变更**：工作区现有 45 个已修改文件和 32 个未跟踪条目（含 `.compare/`），是否允许先按功能分批提交作为重构前的安全基线？
10. **国际化与规范工具偏好**：项目近期是否有多语言（如英文 UI）计划？Lint/格式化工具更倾向 ESLint + Prettier 还是 Biome？
