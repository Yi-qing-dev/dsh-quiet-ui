# 界面微调 / dsh-quiet-ui

把第三方插件常驻在输入框上下的噪音 UI 藏起来；想用时打 `@`，从「隐藏的控件」里挑一项：**全部被藏的控件一起出现，你选的那个自动被点一下并高亮一圈**，用完点「收起这些控件」恢复。

## 只有一套逻辑

```
平时：CSS 规则把目标藏起来（display:none）
要用：输入框打 @ →「隐藏的控件」→ 挑一项
      → 被藏的都出现 + 你选的那个自动点一次 + 描一圈高亮（告诉你点中的是哪个）
之后：点「收起这些控件」收起，或 60 秒后自动收
```

**不因为点别处就收起**——误点一下不会让全部消失。没有唤出暗号、没有钉住开关。一个前缀、一种语义。

## 为什么用 CSS 而不是改别人的代码

那些插件没给开关，改它们的 JS 会在下次升级时被覆盖。CSS 规则按 DOM 特征（class / `aria-label`）选中目标，规则属于本插件，所以**被隐藏的插件怎么升级都不影响这里**。

代价：对方改了类名或 `aria-label`，规则会**静默失效**（东西又冒出来），不报错。

## 安装与使用

```bash
dsh plugin --profile <profile> add dsh-quiet-ui
# 开发：dsh plugin --profile desktop add link:<本仓库路径>
```

设置 → **界面微调**：总开关、CSS 规则（一行一条）、保存 / 恢复默认。

包内**不预置任何规则**——该藏什么取决于你装了哪些插件，预置别人的规则对你是噪音。

## 已知边界

- 只抛出本插件登记的 4 个控件（技能按钮 / MCP 按钮 / 图像模型胶囊 / 图像工作台），且只列出页面上真实存在的。藏别的插件需要改 `client.js` 里的 `WIDGETS`（v0.2 计划做成设置页点选）。
- 放出的控件如果打开了弹窗，点弹窗内部不会收起；点弹窗外部立即收起——极端情况下可能提前收起。
- 本插件只注入 `<style>` 和维护自己的设置页；禁用插件即全部撤销。配置在 `<home>/.dsh/ui-tweaks.json`，重装不丢。

## 开发

```bash
node test/check.mjs        # 配置校验/落盘 + 样式拼装 + 行过滤
node test/source-check.mjs # @ 源注册 + 临时放出/自动收起
```

---

# dsh-quiet-ui (English)

Hides the noisy third-party widgets that sit around the composer. When you need one: type `@`, pick it under **隐藏的控件**, and it appears for as long as you need it — click it yourself, then clicking elsewhere collapses it again.

One prefix, one meaning, one action. No reveal key, no sticky toggle, and the plugin never clicks another plugin's button for you.

Rules are CSS (matched by class / `aria-label`), so the plugins being hidden can upgrade freely. The trade-off is silent breakage if they rename their markup. Settings → **UI tweaks** edits the rules; the package ships **no default rules**, because what to hide depends on which plugins you installed.
