# 项目优化复查与遗漏清单（PROJECT_REVIEW 复核）

> 复查日期：2026-12-25 · 复查模式：只读代码核查（未修改任何业务代码、配置、依赖或 `dist/`）
> 依据：[PROJECT_REVIEW.md](file:///c:/Users/liao-/Desktop/canvas/PROJECT_REVIEW.md) 与第 10 节待确认项决议（第 1–8、10 项已按决议落实，第 9 项按要求暂搁置）
> 目标仓库：`c:\Users\liao-\Desktop\canvas`（Canvas Studio v1.4.0）

---

## 1. 复查结论与实测基线

### 1.1 静态质量与体积基线（本次实测）

| 维度                            | 复查前（`PROJECT_REVIEW.md`）                                   | 本次实测                                                                            | 变化 / 状态                           |
| ----------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------- |
| `npm run typecheck`           | 通过（0 错误）                                                   | 通过（0 错误）                                                                        | 保持绿灯                              |
| `npm run lint`（Biome）         | 无                                                          | 通过（检查 213 文件，109ms，0 警告/错误）                                                     | 新增（但 CI 未接入）                      |
| `npm test`（Vitest）            | 69 文件 / 493 用例                                             | **76 文件 / 523 用例全绿**（9.36s）                                                     | +7 文件 / +30 用例                    |
| `public/templates/`           | 493 文件 / 126.41 MB                                         | **488 文件 / 16.22 MB**                                                           | **-110.19 MB**（去重字体 + PNG 转 WebP） |
| `public/templates/poster/`    | 222 PNG / 101.48 MB                                        | **222 WebP / 14.57 MB**                                                         | **-86.91 MB**（降幅 85.6%）           |
| `public/templates/src/fonts/` | 5 woff2 / 23.27 MB                                         | **已删除**                                                                         | **-23.27 MB**                     |
| `dist/`（现有构建产物）               | 805 文件 / 149.87 MB                                         | **805 文件 / 149.87 MB**（`sw.js` 仍预缓存 312 项）                                      | **尚未重新构建，仍是旧产物**                  |
| `src/` 运行时循环依赖（Tarjan SCC）    | 最大 SCC 50 + 底层 5，28 对双向循环                                  | **最大 SCC 48 + 底层 5，28 对双向循环**                                                   | 仅小幅收缩，核心环仍在                       |
| `src/` 文件数 / 扇出 Top           | 126 个 `.ts` + 1 CSS；`actions:56`                           | 134 个 `.ts` + 1 CSS；`actions:58`、`interaction:39`、`main:32`                     | `src/ui/` 尚未建立                    |
| `index.html` 无障碍              | 仅 1/14 弹窗有 `role="dialog"`，0 个 `aria-modal`，202 按钮缺 `type` | **14/14 弹窗含 `aria-modal="true"`，17 处 `role="dialog"`，0 个缺 `type` 的 `<button>`** | 静态属性已补齐（缺焦点陷阱）                    |
| `style.css` 复杂度               | 46 处 `!important`，34 个离散 `z-index`                         | 46 处 `!important`，**36 个离散 `z-index`**                                          | 未治理                               |
| 读源码文本测试比例                     | 34 / 69 文件                                                 | **34 / 76 文件**                                                                  | 存量未减，增量已转向行为测试                    |
| Git 工作区（第 9 项暂搁置）             | 45 修改 / 32 未跟踪                                             | 75 修改 / 1 删除 / 49 未跟踪（`.compare/` 已忽略）                                          | 搁置中，不作催促                          |

### 1.2 总体评价

本轮优化把 **P0 数据安全与主要功能缺陷** 基本都补扎实了（`ISS-01`、`ISS-02`、`ISS-03`、`ISS-04`、`ISS-05`、`ISS-06`、`ISS-07`、`ISS-08`、`ISS-09`、`ISS-10` 主体落地），模板静态体积直接砍掉 **110 MB**，`biome`、`logger`、`page-model`、`clipboard-utils`、`screen-picker`、`color-utils`、`busy`、`update-core` 也都切分得很干净。

但复查发现 **仍有 10 处明确的遗漏/小 Bug（含 1 个解压安全漏洞、1 个跨页定位 Bug、若干多页面/离线构建与资源引用尾巴）**，以及 **原本路线图中尚未启动的中长期重构项（通用 UI/面板、循环依赖拆环、大文档性能、CSS token 化）**。

---

## 2. 本轮新增发现与待补漏项（按优先级）

> 以下全部为核查当前磁盘代码与产物得到的事实。

| 编号     | 级别  | 关联项                     | 位置                                                                                                                                                                                                                                                                                                         | 问题描述                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 建议修复                                                                                                                                                              |
| ------ | --- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NEW-01 | P0  | 第 8 项 / ISS-18          | [zip.ts](file:///c:/Users/liao-/Desktop/canvas/src/zip.ts#L139), [zip.ts](file:///c:/Users/liao-/Desktop/canvas/src/zip.ts#L174)                                                                                                                                                                           | **Deflate ZIP 炸弹可绕过体积上限**：`parseZipHeaders` 仅累加 ZIP 头中**声明的** `uncompSize`；`readZipAsync` 直接 `new Response(stream).arrayBuffer()` 把整块解压数据读入内存后才比对 `data.length !== h.uncompSize`，伪造小 `uncompSize` 的压缩包可耗尽内存。                                                                                                                                                                                                                                                                                                                     | 改用 `stream.getReader()` 边解压边累计字节数，超过 `h.uncompSize` 或剩余 `MAX_ZIP_TOTAL_BYTES` 预算时立即 `reader.cancel()` 并抛错；补充对应单测。                                                 |
| NEW-02 | P1  | 第 1 项 / ISS-08          | [text-inventory.ts](file:///c:/Users/liao-/Desktop/canvas/src/text-inventory.ts#L114-L148)                                                                                                                                                                                                                 | **文字清单「定位」按钮在非当前页失效**：`collectProjectTexts()` 会为其他页条目生成 `source: '页面'`、`id: '${page.id}:${el.id}'`，但 `textEntryElement()` 只在 `state.model.elements` 中查找 `entry.id`，点击后报错「未找到对应的画布元素」，且按钮 `title` 仍显示「选中并居中定位到该文字」。                                                                                                                                                                                                                                                                                                               | 对 `source === '页面'` 的条目解析 `pageId:elId`，定位前先切换至目标页（调用复用 `showPage` 逻辑并记录历史），或暂禁用非当前页定位并给出准确提示。                                                                    |
| NEW-03 | P1  | 第 2、4 项 / ISS-16        | `dist/`、`dist/sw.js`、`dist/templates/src/fonts/`                                                                                                                                                                                                                                                           | **`dist/` 仍为旧构建产物**：当前 `dist/` 仍占 **149.87 MB**、`dist/templates/src/fonts/` 仍在、`dist/sw.js` 仍预缓存 **312 条目**（含全部字体与 `ag-psd`）。本次优化尚未执行 `npm run build` 刷新产物与做预览验证。                                                                                                                                                                                                                                                                                                                                                                | 运行 `npm run build` 重建，确认 `dist/` 体积降到 ~40 MB 以内、`sw.js` 不含字体文件，再用 `npm run preview` 实测首访与断网场景。                                                                    |
| NEW-04 | P1  | 第 2、3 项 / ISS-16        | [index.html](file:///c:/Users/liao-/Desktop/canvas/public/templates/src/index.html#L7-L36), [layouts.html](file:///c:/Users/liao-/Desktop/canvas/public/templates/src/layouts.html#L8-L12)                                                                                                                 | **模板源 HTML 残留已删除资源的死引用**：`public/templates/src/fonts/` 删除后，`index.html` 与 `layouts.html` 头部仍声明 5 条 `./fonts/Noto*.woff2`，`layouts.html` 还引用了不存在的 `./exports/*.png`（`public/templates/src/exports/` 目录不存在）。隐藏 iframe 加载模板时会触发 5 个 404 请求与控制台噪音。                                                                                                                                                                                                                                                                                   | 移除两份 HTML 中失效的 `@font-face`（`convertTemplateToElements` 已通过 `collectHostFontAliasCss()` 注入宿主可变思源字体），清理或更新 `layouts.html` 中失效的 `./exports/*.png` 链接。               |
| NEW-05 | P1  | 第 10 项 / ISS-20         | [deploy.yml](file:///c:/Users/liao-/Desktop/canvas/.github/workflows/deploy.yml#L26-L28), [biome.json](file:///c:/Users/liao-/Desktop/canvas/biome.json)                                                                                                                                                   | **CI 未运行 `npm run lint` 且 Biome 覆盖面偏窄**：`deploy.yml` 已补 `npm test`，但未加 `npm run lint`；`biome.json` 未包含 `vite.config.ts`，且 `preset: "none"` 仅开启 7 条规则（`noFallthroughSwitchClause` 与 `tsconfig.json` 重复）。                                                                                                                                                                                                                                                                                                                          | 在 `deploy.yml` 的 `npm test` 后追加 `- run: npm run lint`；将 `vite.config.ts` 纳入 `biome.json` `files.includes`，后续在不触碰 formatter 的前提下逐步加实用规则（如 `noVar`、`noSelfAssign`）。 |
| NEW-06 | P1  | 第 1 项 / ISS-08          | [main.ts](file:///c:/Users/liao-/Desktop/canvas/src/main.ts#L86-L106), [history.ts](file:///c:/Users/liao-/Desktop/canvas/src/history.ts#L22-L24), [history.ts](file:///c:/Users/liao-/Desktop/canvas/src/history.ts#L117), [lighting.ts](file:///c:/Users/liao-/Desktop/canvas/src/lighting.ts#L575-L576) | **三处文字/光效联动仍漏非当前页**：`main.ts` 的 `allTextEls()` 与 `history.ts` 的 `repairLoadedTextFit()`/`refitAllTextAfterFonts()` 仅处理 `elements + components`（未复用 `allModelElements()`）；跨页批量替换文字后 `syncBoundRimLights()` 仅在 `state.model.elements` 查找绑定目标，其他页轮廓逆光不会跟随文本框尺寸变化。                                                                                                                                                                                                                                                                   | 统一改用 `allModelElements(state.model)`；给 `syncBoundRimLights` 增加按页同步或切页时重算该页轮廓逆光。                                                                                   |
| NEW-07 | P1  | 第 2、4 项 / ISS-16        | [vite.config.ts](file:///c:/Users/liao-/Desktop/canvas/vite.config.ts#L86-L93), [vite.config.ts](file:///c:/Users/liao-/Desktop/canvas/vite.config.ts#L130-L134)                                                                                                                                           | **SW 缓存无淘汰上限 + `ag-psd` 懒加载 chunk 仍预缓存 + `_thumbs/` 未按承诺预缓存**：运行期把所有同源 GET（含 `poster/*.webp`、字体）永久写入缓存无 LRU 上限；`PRECACHE` 只排除字体后缀，按需 `ag-psd` chunk（366.7 KB）仍会被首访预缓存；若希望**断网即可看全部 222 张缩略图**，当前未把 `public/templates/_thumbs/*.webp`（1.04 MB）列入 `PRECACHE`。                                                                                                                                                                                                                                                                      | 从 `PRECACHE` 排除 `ag-psd` chunk；为模板大图与运行期缓存设置单独 cache 与条目上限（如 60 张 LRU）；按需决定是否将 `_thumbs/` 1.04 MB 显式加入 `PRECACHE`。                                                |
| NEW-08 | P1  | 第 7 项 / ISS-04          | [main.ts](file:///c:/Users/liao-/Desktop/canvas/src/main.ts#L48), [update.ts](file:///c:/Users/liao-/Desktop/canvas/src/update.ts#L37), [vite.config.ts](file:///c:/Users/liao-/Desktop/canvas/vite.config.ts#L32), [style.css](file:///c:/Users/liao-/Desktop/canvas/style.css#L1340)                     | **提示条模式下新 SW 仍立即 `SKIP_WAITING` + 更新判定细节**：用户尚未点击「立即更新」前，`install`/`main.ts`/`update.ts` 已主动激活新 SW（虽有 `stale.slice(0, -1)` 兜底旧页面懒加载，但点「稍后」后仍处于旧页 + 新 SW 混跑状态）；另 `#updateBanner` `z-index: 9000` 低于 `.modal`（`30000`），`canApplyUpdate` 也未校验 `modalOpen`；`canAutoReload` 在 `src/` 中已成为零调用导出。                                                                                                                                                                                                                                       | 更严谨的做法是仅在 `applyUpdate()` 点击时发 `SKIP_WAITING` 并监听 `controllerchange` 再 `reload()`（需同步调整 `tests/offline.test.ts`）；确认 `canAutoReload` 是否删除或保留注释说明。                  |
| NEW-09 | P2  | 第 5 项 / ISS-22          | [layerlist.ts](file:///c:/Users/liao-/Desktop/canvas/src/layerlist.ts#L86)                                                                                                                                                                                                                                 | **图层面板行内键盘未同步支持 `Backspace`**：全局热键已支持 `Delete                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Backspace`，但焦点停留在 `.layer-row` 上时仍仅判断 `e.key === 'Delete'`。                                                                                                       |
| NEW-10 | P2  | 第 8 项 / ISS-05 / ISS-24 | [zip.ts](file:///c:/Users/liao-/Desktop/canvas/src/zip.ts#L1), [zip.ts](file:///c:/Users/liao-/Desktop/canvas/src/zip.ts#L150), [constants.ts](file:///c:/Users/liao-/Desktop/canvas/src/constants.ts#L55), [README.md](file:///c:/Users/liao-/Desktop/canvas/README.md#L28)                               | **若干边界与文案小尾巴**：① `zip.ts` 顶部注释仍写「仅 store 无压缩」；store 分支未兼容带 data descriptor（`flags & 8`，`localCompSize === 0`）的 ZIP，对 ZIP64 也无专门提示；② `DATA_IMAGE_RE` 未含单引号 `'`（`encodeURIComponent` 不转义 `'`）、未含 `avif`/`x-icon`（但 `asset-core.ts` 支持）、无 `/i` 标志；③ `README.md` 第 28 行仍写「自动缓存整个应用（含内置字体）」（与第 4 项按需缓存冲突），第 266 行仍写 `constants.ts` 含快捷键表，第 298 行未提 CI 已跑 `npm test`/`lint`，也未写明多页面「Undo/Redo 全局共享」；④ `thumbFor()`（[template-gallery-core.ts](file:///c:/Users/liao-/Desktop/canvas/src/template-gallery-core.ts#L3775)）正则仍只匹配 `.png`。 | 逐项顺手对齐；`tests/zip-deflate.test.ts` 补齐伪造 `uncompSize`、CRC 损坏 deflate、data descriptor 用例。                                                                           |

---

## 3. 第 10 节「待确认问题」逐项验收表

| 序号  | 你的决议                                        | 代码核查结果                                                                                                                                                                   | 状态                                                                                          | 遗漏 / 下一步                                                                                                                           |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 文档=整本作品；Undo/Redo 全局共享                      | [page-model.ts](file:///c:/Users/liao-/Desktop/canvas/src/page-model.ts) 已抽齐；`.canvas`/`.cstudio`/`.zip`/资源收集/签名/重映射/字体统计/查找替换全页贯通；`history.ts` 保持全局历史栈                  | **基本完成**                                                                                    | 补 `NEW-02`（跨页定位）、`NEW-06`（`main.ts`/`history.ts`/`syncBoundRimLights`）、`README` 规则说明；可选在 `pages.ts` 弹窗 `await` 后重取 `active`        |
| 2   | 删重复字体、PNG 转 WebP、保留 `_thumbs` 离线可看          | `public/templates/src/fonts/` 已删；222 张海报已全转 `.webp`（14.57 MB）；目录路径全切 `.webp`                                                                                             | **部分完成**                                                                                    | 补 `NEW-03`（重建 `dist/`）、`NEW-04`（删死 `@font-face` 与死 `./exports/*.png`）、`NEW-07`（`_thumbs/` 是否显式入 `PRECACHE` + 缓存 LRU + 排除 `ag-psd`） |
| 3   | `sandbox="allow-same-origin allow-scripts"` | [template-convert.ts](file:///c:/Users/liao-/Desktop/canvas/src/template-convert.ts#L1386) 已添加；已扫 `public/templates/src/` 无外域请求、`parent.`、`top.`、`localStorage`、`fetch(` | **已完成**                                                                                     | 补一条测试守住 `sandbox` 属性；顺手清理 `NEW-04` 的 404 `@font-face`；文档注明未来若支持用户上传模板须另做隔离                                                         |
| 4   | 霞鹜文楷（及字体）移出首屏预缓存，首次选中时缓存                    | [vite.config.ts](file:///c:/Users/liao-/Desktop/canvas/vite.config.ts#L133) 已将所有 `woff2?/ttf/otf` 排除出 `PRECACHE`，由运行期 `fetch` 缓存                                         | **基本完成**                                                                                    | 补 `NEW-03`（重建 `dist/`）；改 [README.md](file:///c:/Users/liao-/Desktop/canvas/README.md#L28)「含内置字体」旧文案；弱网首次选中 7 MB 文楷可考虑加轻量加载提示       |
| 5   | 恢复 `Backspace` 删除；默认保持 Illustrator          | [hotkey-core.ts](file:///c:/Users/liao-/Desktop/canvas/src/hotkey-core.ts#L47) 已为 `Delete                                                                                | Backspace`；[db.ts](file:///c:/Users/liao-/Desktop/canvas/src/db.ts#L207) 默认 `'illustrator'` | **基本完成**                                                                                                                           |
| 6   | 不做折叠树，对齐语义为「展开全部组合」                         | `collapseAllGroups` 全局归零，已统一为 `expandAllGroups`                                                                                                                          | **已完成**                                                                                     | 无遗漏                                                                                                                                |
| 7   | 非侵入提示条 + 用户点击才刷新                            | [update.ts](file:///c:/Users/liao-/Desktop/canvas/src/update.ts) 与 `#updateBanner` 已上线，`applyUpdate()` 有编辑/忙态守卫并 `await` 落盘后再刷新                                          | **基本完成**                                                                                    | 评估 `NEW-08`（点击更新时才发 `SKIP_WAITING` + 清理或标注 `canAutoReload` 死导出 + 决定弹窗开启时是否允许点击/显示提示条）                                              |
| 8   | 支持 deflate 解压，写入保持 store                    | [zip.ts](file:///c:/Users/liao-/Desktop/canvas/src/zip.ts) 已支持 `DecompressionStream('deflate-raw')`、CRC32、条目/体积上限，写入仍为 store                                             | **存在安全漏洞**                                                                                  | **优先修 `NEW-01`**（流式解压字节上限防 ZIP 炸弹）；顺手修 `NEW-10`（`flags & 8`、ZIP64 提示、注释与测试补齐）                                                      |
| 9   | 未提交工作区变更                                    | 按你要求**暂时搁置**（当前 75 修改 / 1 删除 / 49 未跟踪，`.compare/` 已正确忽略）                                                                                                                 | **已搁置**                                                                                     | 等后续阶段准备提交时再按主题切分                                                                                                                   |
| 10  | 短期不做 i18n；Biome 仅开 lint 不开 format           | [biome.json](file:///c:/Users/liao-/Desktop/canvas/biome.json) 已关闭 formatter，启用 7 条 lint 规则；`package.json` 已加 `lint`/`lint:fix`                                          | **基本完成**                                                                                    | 补 `NEW-05`（`deploy.yml` 接入 `npm run lint`、`biome.json` 纳入 `vite.config.ts` 并按需增补规则）                                                |

---

## 4. `PROJECT_REVIEW.md` 全部 30 项进度总览

### 4.1 已闭环 / 基本完成（仅留极小尾项）

- **ISS-01**（P0 多页导出/打包/资源）：✅ 主体闭环，已有 [multipage-integrity.test.ts](file:///c:/Users/liao-/Desktop/canvas/tests/multipage-integrity.test.ts)（尾项见 `NEW-06`）。
- **ISS-02**（P0 导出蒙版作用域与多页 PDF 排序）：✅ `clipMaskIdSet(list)` / `clipMaskIdSet(els)` 与 `sortedPageElements(page)` 已修复并有 `export-mask-scope.test.ts`。
- **ISS-03**（P0 `makeFill` 丢 `radialSizeX/Y`）：✅ 已在 [model.ts](file:///c:/Users/liao-/Desktop/canvas/src/model.ts#L42-L46) 修复并有往返单测。
- **ISS-04**（P0 自动刷新）：✅ 改为非侵入提示条 + `runBusy` 守卫（尾项见 `NEW-08`）。
- **ISS-05**（P0 百分号编码 SVG 扩展名与正则）：✅ 已修复（尾项见 `NEW-10`：`DATA_IMAGE_RE` 单引号 / `avif` / `x-icon` / `/i`）。
- **ISS-06**（P1 `vectorTemplateSvg` ID 碰撞）：✅ 已改为模块级自增 `vTemplateDefSeq` 并有 `p1-regressions.test.ts`。
- **ISS-07**（P1 模板导入失败不回滚画布尺寸）：✅ [templates.ts](file:///c:/Users/liao-/Desktop/canvas/src/templates.ts#L618-L650) 改为成功后原子提交并校验 `projectId`。
- **ISS-08**（P1 多页面光组/弹窗/确认/查找替换/字体）：🟡 主体完成（尾项见 `NEW-02`、`NEW-06` 与 `pages.ts` 弹窗后重取 `active`）。
- **ISS-09**（P1 弹窗队列/删字体确认/裁剪上限与 resize/项目切换复位）：✅ 均已修复（细节：`switchProject` 在 `applySnapshot` 前已写入 `state.projectId`/`settings`，可调整为 `applySnapshot` 成功后再提交切换状态）。
- **ISS-10**（P1 `qr.ts` 线宽与解绑/SVG 解组清理/`expandAllGroups`/`capabilities` 复用/背景多色标）：✅ 已全部修复。
- **ISS-16**（P1 资源瘦身与离线策略）：🟡 源资源 -110 MB、字体移出预缓存、`selftest.ts` 动态导入已完成；**仍待**：重建 `dist/`（`NEW-03`）、删死引用（`NEW-04`）、排除 `ag-psd` 与缓存 LRU（`NEW-07`）、评估 `qr.ts`/`qr-vectorize.ts` 与 `templates.ts`/`template-convert.ts` 按需动态 `import()`（当前仍在主包静态引用）。
- **ISS-18**（P1 安全与健壮性）：🟡 `sandbox`、CRC32、条目/体积上限、PSD 单层跳过、离线错误文案均已完成；**仍待**：流式解压上限（`NEW-01`）、`flags & 8`（`NEW-10`）、长时导出取消按钮（原 ISS-18 附带）。
- **ISS-23**（P2 死导出清理）：✅ `SHORTCUTS`、`idbPut`、`idbGet`、`copyToClipboard`、`pasteFromClipboard`、`applyStyleChange`、`tupian` 残留全部归零（新增 1 处未使用导出 `canAutoReload`，见 `NEW-08`）。
- **ISS-24**（P2 文档与文案）：🟡 `#aboutModal` 与大部分 README 统计已更新；剩余 3 处小滞后见 `NEW-10`。
- **ISS-30**（P2 目录整洁）：✅ `coreldraw-roadmap.html` 已迁至 `docs/coreldraw-roadmap.html`。

### 4.2 部分完成（基础设施已起头，但目标未达成）

- **ISS-13**（P1 通用功能合并）：
  - ✅ 已完成：`clipboard-utils.ts`（3 处复用）、`screen-picker.ts`（2 处复用）、`color-utils.ts`（`mixHex` 已合并）。
  - ❌ **未完成**：`elements.ts` 的 `duplicateSelected`/`cloneSelectedInPlace` 与 `array.ts`/`pages.ts`/`clipboard.ts` 的元素克隆（`cloneElements()`）；`image.ts`/`cropper.ts`/`image-picker.ts` 的图片入库（`asset-service.ts`）；`template-convert.ts` 与 `color-sample.ts` 的 CSS 颜色解析收口。
- **ISS-19**（P1 可访问性）：
  - ✅ 已完成：14 弹窗 `role="dialog"` + `aria-modal="true"`，全部 `<button>` 补齐 `type="button"`。
  - ❌ **未完成**：弹窗 Tab 焦点陷阱与关闭后焦点归还；`contextmenu.ts` 补 `role="menu"` / `role="menuitem"` 与方向键导航。
- **ISS-20**（P1 工程化与测试）：
  - ✅ 已完成：CI 加 `npm test`、引入 Biome（仅 lint）。
  - ❌ **未完成**：CI 接入 `npm run lint`（`NEW-05`）；34 个读取源码文本做正则断言的测试文件仍待逐步转为行为测试。
- **ISS-22**（P1 功能边界/交互）：
  - ✅ 已完成：`Backspace` 删除、热键冲突 `appConfirm`、右键菜单粘贴图标统一为 `clipboard`。
  - ❌ **未完成**：`layerlist.ts` 行内 `Backspace`（`NEW-09`）、物件右键菜单补常用项（导出选中等）、`shapepanel.ts` 多选批量修改。
- **ISS-26**（P2 状态与配置规范）：
  - ✅ 已完成：`FAV_KEY`、`SELFTEST_KEY` 集中至 `constants.ts` 且 `resetToDefault()` 全部清理。
  - ❌ **未完成**：模块级可变状态收口（`exportScaleMult`、`layerAnchorId`、qr 离屏 canvas）。
- **ISS-27**（P2 接口与契约）：
  - ✅ 已完成：`db.ts` `onblocked` 增加用户提示。
  - ❌ **未完成**：`db.ts` 3 处 `getAllKeys+getAll` 样板合并、`contextmenu.ts` `fontItems()` 解耦 `#fontFamilyInput` DOM、`actions.ts` `arg!` 非空守卫、`visibleModalId()` 脱离 `style.display === 'flex'`。
- **ISS-29**（P2 日志与可观测性）：
  - ✅ 已完成：`logger.ts` + `main.ts` 全局 `error`/`unhandledrejection` 捕获与 `safeBoot()`。
  - ❌ **未完成**：「诊断」面板中展示最近错误日志列表与本地存储占用估计。

### 4.3 尚未开始（中长期架构与重构债务）

| 编号         | 级别  | 现状核实                                                                                                                                                                                                                    | 价值与建议时机                                                       |
| ---------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **ISS-11** | P1  | `src/ui/` 不存在；14 个弹窗仍各自写 `style.display = 'flex'`，通用 `closeModal` 仍寄生在 `cropper.ts`，`actions.ts:601` 仍硬编码弹窗 ID 列表                                                                                                       | 中期优先第 1 步（同时解决 ISS-19 焦点陷阱与 ISS-27 `visibleModalId`）          |
| **ISS-12** | P1  | `src/ui/popover.ts` 不存在；仍有 8 处 `key === 'Escape'` 判定与 6 处独立 `resize` 监听                                                                                                                                                 | 紧随 ISS-11 推进                                                  |
| **ISS-14** | P1  | 滑块+数值双绑、5 套填充/渐变/描边面板未抽象；`swatches.ts ↔ lightpanel.ts` 仍互写 `#blendMode`/`#lightBlendRows`，`styles.ts`/`image.ts`/`interaction.ts`/`shapepanel.ts` 仍直写 `#geoH`                                                           | 收益最大但需先迁移相关正则测试                                               |
| **ISS-15** | P1  | 最大 SCC 仍达 **48 模块** + 底层 5 模块 + 28 对双向循环；`interaction.ts` 2,018 行、`qr.ts` 1,244 行、`template-convert.ts` 1,400 行、`actions.ts` 711 行（扇出 58）；`clip-actions`/`components`/`fonts`/`layers`/`eyedropper` 仍保留绕环用动态 `import()` | 长期核心架构改造；可先拆分 `qr-to-elements.ts` 与 `css-parse.ts` 等零 DOM 纯函数 |
| **ISS-17** | P1  | `db.ts` 启动仍全量解码历史项目 Blob 至 `state.assets`；删项目不回收孤儿 Blob；`history.ts` 仍存 50 份全量 JSON 无字节上限；`layerlist.ts` 全量重建 DOM                                                                                                       | 用户项目/图片量增大后优先级上升；先做孤儿 Blob GC 与历史字节预算                         |
| **ISS-25** | P2  | `style.css` 仍有 46 处 `!important` 与 36 个离散 `z-index`（含新增 `.update-banner` `9000`）                                                                                                                                        | 与 ISS-11/12 同步收敛 `--z-*` token                                |
| **ISS-28** | P2  | 阵列/等分预览、批量导出进度条与取消按钮、`gradeditor` rAF 节流、文字批量替换超限确认等尚未补齐                                                                                                                                                                | 按体验优先级渐进打磨                                                    |

### 4.4 已搁置

- **ISS-21**（仓库卫生）：`.compare/` 已加入 `.gitignore` 并确认生效；工作区按主题拆分提交按你的要求**继续搁置**。

---

## 5. 推荐执行顺序（小步收尾 + 下一阶段）

### 第一批：收尾本轮遗漏（约 0.5 天，低风险高收益）

1. **安全修复**：修复 `NEW-01`（`zip.ts` 流式解压字节上限）并顺手收掉 `NEW-10` 中的 `flags & 8` / 注释 / 测试。
2. **功能小 Bug**：修复 `NEW-02`（文字清单跨页定位）、`NEW-06`（`main.ts`/`history.ts` 复用 `allModelElements` + 跨页轮廓逆光同步）、`NEW-09`（`layerlist.ts` `Backspace`）。
3. **静态资源与文档一致性**：修复 `NEW-04`（删 `index.html`/`layouts.html` 失效 `@font-face` 与死 `./exports/*.png`）与 `NEW-10`（同步 `README.md` 字体离线策略、`constants.ts` 注释、CI 说明、多页面 Undo/Redo 规则与 `DATA_IMAGE_RE`）。
4. **工程门禁与重建**：修复 `NEW-05`（`deploy.yml` 接入 `npm run lint`、`biome.json` 纳入 `vite.config.ts`）和 `NEW-07`（决定 `_thumbs/` 是否预缓存、排除 `ag-psd` chunk、为模板大图设 LRU）；随后执行 **`npm run build`（`NEW-03`）** 并用 `npm run preview` 做一次断网实测。
5. **更新策略打磨**：处理 `NEW-08`（点击更新时才 `SKIP_WAITING` + 清理或标注 `canAutoReload`）。

### 第二批：高性价比性能优化（约 1–2 天）

- 对 `qr.ts` / `qr-vectorize.ts` 与 `templates.ts` / `template-convert.ts` / `template-vector-extra-*.ts` 做打开弹窗时动态 `import()`，进一步把首屏主 JS（现 960.6 KB）压到约 300–400 KB。
- 完成 `ISS-13` 剩余两块：`cloneElements()` 与 `asset-service.ts`，彻底消灭克隆/入库漏步骤隐患。

### 第三批：中长期结构治理（可结合第 9 项提交基线后分期进行）

- `ISS-11`（`src/ui/modal.ts` + 焦点陷阱）→ `ISS-12`（`src/ui/popover.ts` + 单一 Esc/resize 栈）→ `ISS-25`（`--z-*` 令牌收口）。
- `ISS-14`（`controls.ts` / `paint-panel.ts`，消除跨面板直写 `#geoH` / `#blendMode`）→ `ISS-15`（拆超大模块 + 事件总线解环）→ `ISS-17`（孤儿 Blob GC 与增量快照）。
