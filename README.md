# 界面微调 / UI tweaks

给 DSH 网页界面做两件事，都不改别的插件的文件：

1. **收起噪音 UI**——用一份可编辑的全局 CSS，把第三方插件塞在输入框上下的常驻小组件隐藏掉（默认针对 token-saver 的摘要条和技能/MCP 两个按钮）。
2. **原生 `@` 菜单里的「技能」分组**——打 `@` 只多一行「技能（N）」，点它或按 Tab 才展开全部技能；也可以直接 `@dsh` 搜索。选中后插入 `/技能名 `，和 DSH 自带的技能预览接得上。

## 为什么用 CSS 而不是改别人的代码

那些插件没给开关，改它们的 JS 会在下次升级时被覆盖。CSS 规则按 DOM 特征（class / `aria-label`）选中目标，规则本身属于本插件，所以**被隐藏的插件怎么升级都不影响这里**。

代价是：对方哪天改了类名或 `aria-label`，规则会**静默失效**——表现是"东西又冒出来"或"唤不出来"，不会报错。到那时改选择器即可。

## 安装

```bash
dsh plugin --profile <profile> add dsh-quiet-ui
```

开发时可以用本地目录：

```bash
dsh plugin --profile desktop add link:<本仓库路径>
```

## 使用

- 设置 → **界面微调**：总开关、唤出字符、CSS 规则（一行一条）、保存 / 恢复默认。
- 输入框里打唤出字符（默认 `#`，草稿以它开头）：被隐藏的按钮临时出现，删掉字符即收起。
- 打 `@` → 顶部「技能（N）」一行 → 点它或按 Tab 展开。

## 配置存放

`<home>/.dsh/ui-tweaks.json`，不在包内，因此插件升级或重装都不会覆盖你的设置。接口是：

```text
GET  /quiet-ui/config   -> { ok, config, defaults }
POST /quiet-ui/config   -> 校验后合并并落盘
GET  /quiet-ui/skills   -> { ok, skills: [{ name, description }] }
```

## 已知边界

- 只读本机全局技能目录 `<home>/.dsh/skills/<name>/SKILL.md`（v0.1 不含项目级技能）。
- 技能目录为空或接口不可用时，「技能」分组自动消失，不影响其它分组和输入。
- 本插件不写别人的 DOM，只注入 `<style>` 和维护自己的设置页；禁用插件即全部撤销。

## 开发

```bash
node test/check.mjs        # 客户端样式/唤出/@ 候选 + 宿主技能解析/配置读写
node test/source-check.mjs # @ 源注册形状
```

---

# UI tweaks (English)

Two things for the DSH web UI, without touching other plugins' files:

1. **Quiet noisy widgets** with an editable global CSS sheet (by default: the token-saver strip and the two skill/MCP buttons above the composer).
2. **A native `@` menu group for Agent Skills** — `@` grows a single collapsed row `技能 (N)`; click it or press Tab to browse all skills, or type `@dsh` to search. Picking one inserts `/skill-name `, which plugs into DSH's own skill preview.

Why CSS: those plugins ship no toggle, and editing their JS is undone on every upgrade. The rules live in this plugin, so the widgets they hide can upgrade freely. The trade-off is silent breakage if the other plugin renames its classes or `aria-label`s — the widget simply reappears.

Configuration lives in `<home>/.dsh/ui-tweaks.json` (outside the package, so reinstalls keep it). Settings → **UI tweaks** edits it; changes apply immediately.
