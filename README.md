# dsh-quiet-ui

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin that hides noisy
third-party widgets around the composer, and puts them back on demand from the native `@` menu.

Add widgets by **clicking them on the page** — no code, no selector writing. Each hidden widget is
then one row in the `@` menu: pick it and every hidden widget appears, the picked one is clicked for
you and outlined, and the UI collapses again on demand or after 60 seconds.

```
Settings → UI tweaks → "Pick on page" → click the thing you want gone
@ → 「隐藏的控件」 → pick one → released + clicked + outlined → 「收起这些控件」
```

## Why CSS instead of patching plugins

The widgets this plugin hides belong to other packages that expose no toggle. Editing their
JavaScript is undone on every upgrade. This plugin owns a stylesheet instead: the rules are
generated from your widget list and match each target by a recorded selector, so the packages being
hidden can upgrade freely.

The trade-off is honest: if a package renames its markup, its rule stops matching and the widget
reappears — silently, with no error. Re-record it with "Pick on page".

## Install

```bash
# from npm
dsh plugin --profile <profile> add dsh-quiet-ui

# from GitHub
dsh plugin --profile <profile> add github:Yi-qing-dev/dsh-quiet-ui

# local development
dsh plugin --profile <profile> add link:/path/to/dsh-quiet-ui
```

No rules ship with the package: what to hide depends on which plugins you installed.

## Usage

1. **Settings → 界面微调 / UI tweaks**
   - **Pick on page**: the cursor turns into a picker; hovering outlines the element under the
     pointer with its generated selector; click to add it. `Esc` cancels.
   - Each row has an inline **label** (what the `@` menu shows), a **toggle**, and **Remove**.
   - **Advanced → extra raw CSS** is an escape hatch; normal use never needs it.
2. In the composer type `@` and choose an entry under **隐藏的控件**.
3. Every hidden widget appears; the one you picked is clicked for you and outlined for a moment.
4. Click **收起这些控件** in the same `@` group, or wait 60 seconds.

Entries whose element is missing from the page are skipped, so a list copied between machines does
not produce broken rows.

## Configuration

Stored at `~/.dsh/ui-tweaks.json`, outside the package, so reinstalling or upgrading cannot wipe it.

```json
{
  "enabled": true,
  "entries": [
    {
      "id": "e_skill_btn",
      "label": "技能按钮",
      "selector": "button[aria-label=\"技能\"]",
      "enabled": true
    }
  ],
  "extraCss": []
}
```

| Field | Type | Meaning |
|---|---|---|
| `enabled` | boolean | Master switch. `false` injects nothing and collapses any released widget. |
| `entries[]` | object[] | The widget list. `label` is shown in the `@` menu; `selector` is what gets hidden and released; `enabled: false` keeps an entry but stops hiding it. |
| `extraCss[]` | string[] | Raw CSS appended after the generated rules. |

The stylesheet is generated from `entries` as
`:root:not([data-uit-reveal]) <selector>{display:none!important}` — that attribute is set while
released widgets are visible, which is how the release works. Keep it in mind when writing
`extraCss`.

Settings writes through a small host route:

```
GET  /quiet-ui/config   → { ok, config, defaults }
POST /quiet-ui/config   → validated merge, persisted
```

## How a selector is chosen

`aria-label` → `id` → `data-testid`/`role`/`title` → a unique class → a `body > tag:nth-child(n)`
path. The first candidate that matches exactly one element wins, so recording the same widget twice
yields the same selector.

## Known limitations

- Automatic click prefers a `button`/`[role="button"]`/`a` inside the recorded element, because what
  you hide is often a wrapper. If a plugin's click target is something else, releasing still shows
  the widget but the automatic click may do nothing.
- Releasing is visual only: widgets stay in the DOM (`display: none` → visible), so state is
  preserved. Generated rules use `!important` and can be overridden by a higher-specificity
  `!important` rule.
- The picker mounts a full-screen overlay and intercepts clicks while active. It is removed as soon
  as picking stops (or on `Esc`).
- Tested on DSH `0.2.2-rc.3` on Windows. Settings copy is Chinese or English depending on the UI
  language.

## Development

```bash
node test/check.mjs        # host config v2, stylesheet generation, rows, selector building
node test/source-check.mjs # @ source: rows from config, release / click / highlight / collapse
npm pack --dry-run         # published file list
```

| File | Role |
|---|---|
| `index.js` | Host half: `/quiet-ui/config`, validation, persistence. |
| `client.js` | Client half: stylesheet, picker, `@` source, settings page. |
| `cordis.patch.yml` | Bundle row that mounts the plugin. |
| `locale/*.json` | Plugin manager metadata. |

A changed client bundle needs a full DSH restart; refreshing the page is not enough.

## License

MIT — see [LICENSE](LICENSE).

---

# 中文说明

DSH 插件：把输入框周围那些第三方插件的常驻 UI 藏起来，需要时从原生 `@` 菜单放出。

**添加方式不用写代码**：设置 →「界面微调」→「点选添加」→ 鼠标移到目标上（会高亮并显示生成的选择器）→ 点一下即加入。
每一行可以改显示名称、单独开关、删除；高级用法里还能贴原始 CSS。

**使用时**：输入框打 `@` →「隐藏的控件」→ 选一项 → 所有被藏的控件一起出现、你选的那个自动点一次并描高亮 → 点「收起这些控件」或 60 秒后自动收。

**为什么用 CSS**：那些插件没有开关，改它们的 JS 会在升级时被覆盖。本插件只注入自己生成的样式表，规则由你的隐藏列表生成，所以被藏的插件怎么升级都不受影响。代价是对方改标记后规则会静默失效（东西又冒出来），重新点选一次即可。

**配置**：`~/.dsh/ui-tweaks.json`，字段 `enabled` / `entries[]` / `extraCss[]`；包内不预置任何规则。
