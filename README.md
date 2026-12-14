# dsh-quiet-ui

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin that hides noisy
third-party widgets around the composer, and puts them back on demand from the native `@` menu.

Pick a hidden widget once and it is released, clicked for you, and outlined — so you always know
which one you asked for. Click **收起这些控件** (or wait 60 s) and the UI is clean again.

```
@  →  隐藏的控件  →  技能按钮 / MCP 按钮 / 图像模型胶囊 / 图像工作台
                        ↓ pick one
   every hidden widget appears  +  the picked one is clicked automatically  +  outlined
```

## Why CSS instead of patching plugins

The widgets this plugin hides belong to other packages that expose no toggle. Editing their
JavaScript is undone on every upgrade. This plugin owns a stylesheet instead: rules are injected
into the page and match the target by DOM features (`class`, `aria-label`), so the packages being
hidden can upgrade freely.

The trade-off is honest: if such a package renames its markup, the rule stops matching and the
widget reappears — silently, with no error. Adjust the rule in Settings when that happens.

## Install

```bash
# from npm
dsh plugin --profile <profile> add dsh-quiet-ui

# from GitHub
dsh plugin --profile <profile> add github:Yi-qing-dev/dsh-quiet-ui

# local development
dsh plugin --profile <profile> add link:/path/to/dsh-quiet-ui
```

No default rules ship with the package: what to hide depends on which plugins you installed, and a
built-in default would be noise for everyone else. Add your rules in Settings.

## Usage

1. **Settings → 界面微调** — write one CSS rule per line, then **保存**. The page applies
   immediately; no restart.
2. In the composer, type `@` and choose an entry under **隐藏的控件**.
3. Every hidden widget appears, the one you picked is clicked for you, and it is outlined for a
   moment. Use it as you normally would.
4. Click **收起这些控件** in the same `@` group, or wait 60 seconds.

The `@` group only lists widgets whose element is currently present, so entries for plugins you do
not have never appear.

## Configuration

Stored at `~/.dsh/ui-tweaks.json`, outside the package, so reinstalling or upgrading cannot wipe it.

```json
{
  "enabled": true,
  "css": [
    ".st-strip{display:none!important}",
    ":root:not([data-uit-reveal]) .my-widget{display:none!important}"
  ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `enabled` | boolean | Master switch. `false` injects nothing and collapses any released widget. |
| `css` | string[] | Global CSS rules, one per entry. Empty means nothing is hidden. |

Rules that should be temporarily lifted when a widget is released must be gated on the
`:root:not([data-uit-reveal])` prefix — that attribute is set while released widgets are visible.

The settings page writes through a small host route:

```
GET  /quiet-ui/config   → { ok, config, defaults }
POST /quiet-ui/config   → validated merge, persisted
```

## Known limitations

- The `@` group knows **four** widgets (skill button, MCP button, image model pill, image studio
  button). Hiding other widgets with CSS works, but they will not appear in the release list; a
  settings-page picker is not implemented yet.
- Automatic click depends on the target's current `onClick`. If a plugin changes what clicking does,
  releasing still works but the automatic click may do nothing.
- Releasing is visual only: the widgets stay in the DOM (`display: none` → visible), so state is
  preserved. Rules are `!important` and can be overridden by a higher-specificity `!important` rule.
- Settings page copy is Chinese only. The plugin has been tested on DSH `0.2.2-rc.3` on Windows.

## Development

```bash
node test/check.mjs        # config validation/persistence, CSS assembly, widget row filtering
node test/source-check.mjs # @ source registration, release / auto-click / highlight / collapse
npm pack --dry-run         # verify the published file list (8 files)
```

Layout:

| File | Role |
|---|---|
| `index.js` | Host half: the `/quiet-ui/config` route, config validation and persistence. |
| `client.js` | Client half: stylesheet injection, the `@` source, the settings page. |
| `cordis.patch.yml` | Bundle row that mounts the plugin. |
| `locale/*.json` | Plugin manager metadata (`meta.title`, `meta.description`). |

The client half needs a full DSH restart to load a changed bundle; refreshing the page is not enough.

## License

MIT — see [LICENSE](LICENSE).

---

# 中文说明

DSH 插件：把输入框上下那些第三方插件的常驻 UI 藏起来，需要时说一声把它们放出来。

打 `@` →「隐藏的控件」→ 选一项：全部被藏的控件一起出现，**你选的那个会自动被点一次并描一圈高亮**，
用完点「收起这些控件」或等 60 秒。

**为什么用 CSS**：那些插件没有开关，改它们的 JS 会在升级时被覆盖。本插件只注入自己的一张样式表，
按 DOM 特征（`class` / `aria-label`）选中目标，所以被藏的插件怎么升级都不受影响。代价是对方改标记后
规则会静默失效（东西又冒出来），改规则即可。

**安装**：`dsh plugin --profile <profile> add dsh-quiet-ui`（或 `github:Yi-qing-dev/dsh-quiet-ui`）。

**配置**：`~/.dsh/ui-tweaks.json`，字段 `enabled` 与 `css`（一行一条规则）。包内不预置任何规则，
因为该藏什么取决于你装了哪些插件。设置页：设置 →「界面微调」。

**已知限制**：`@` 清单只认 4 个控件（技能按钮 / MCP 按钮 / 图像模型胶囊 / 图像工作台），藏别的东西只能
自己写 CSS，暂不支持在设置页点选；自动点击依赖对方按钮当前的 `onClick`；设置页文案目前只有中文。
