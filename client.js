window.__ModuleLoader__.load({
  id: 'dsh-quiet-ui',
  factory(require) {
    // 一句话：把第三方插件常驻在输入框上下的 UI 藏起来；要用时打 @ 挑一项，它临时出现，你点完就收。
    //
    // 只有一套逻辑：@ →「隐藏的控件」→ 一行一个被藏起来的控件 → 点行 = 临时放出它。
    // 不放 `#` 暗号，不区分"钉住/收起"，也不替用户点按钮——放出来后你自己点，点别处自动收。
    //
    // ponytail: 天花板 —— 规则按 DOM 特征（class / aria-label）选中目标，对方改了标记会静默
    // 失效（东西又冒出来）；放出的控件若开着弹窗，收起时机靠"点外部"判断，可能提前收起。
    const API = '/quiet-ui'
    const REVEAL_ATTR = 'data-uit-reveal'

    // 已知的、会被本插件藏起来的控件。放出来的方式统一：临时显示 → 用户自己点。
    const WIDGETS = [
      { label: '技能按钮', description: 'dsh-skill-mcp-market 的 ⚡技能', selector: 'button[aria-label="技能"]' },
      { label: 'MCP 按钮', description: 'dsh-skill-mcp-market 的 ⇄MCP', selector: 'button[aria-label="MCP"]' },
      { label: '图像模型胶囊', description: 'dsh-image-gen 的模型/供应商选择', selector: '.dsh-ig-pill-root' },
      { label: '图像工作台', description: 'dsh-image-gen 的侧边栏入口', selector: '.dsh-image-quick-button' },
    ]

    // 运行期配置；宿主接口不可用时退回默认值（默认不藏任何东西）。
    const state = { enabled: true, css: [] }

    const React = (function () {
      try {
        return require('react')
      } catch (e) {
        return null
      }
    })()
    const h = React ? React.createElement : null

    // ---- 配置 ----
    function cssOf(cfg) {
      if (!cfg || cfg.enabled === false) return ''
      const rules = Array.isArray(cfg.css) ? cfg.css : []
      return rules.join('\n')
    }

    function writeStyle(css) {
      let el = document.querySelector('style[data-dsh-ui-tweaks]')
      if (!el) {
        el = document.createElement('style')
        el.setAttribute('data-dsh-ui-tweaks', '')
        document.head.appendChild(el)
      }
      el.textContent = css
    }

    function applyConfig(cfg) {
      if (!cfg) return
      state.enabled = cfg.enabled !== false
      if (Array.isArray(cfg.css)) state.css = cfg.css.slice()
      writeStyle(cssOf(state))
      if (!state.enabled) collapse()
    }

    let configLoaded = false
    let configAttempts = 0

    function loadConfig() {
      configAttempts += 1
      return fetch(API + '/config', { headers: { accept: 'application/json' } })
        .then(function (res) {
          return res.ok ? res.json() : null
        })
        .then(function (data) {
          if (data && data.ok && data.config) {
            configLoaded = true
            applyConfig(data.config)
          }
          return state
        })
        .catch(function () {
          // 宿主路由可能比页面晚就绪：只重试一次。
          if (!configLoaded && configAttempts < 2) {
            setTimeout(function () {
              void loadConfig()
            }, 2000)
          }
          return state
        })
    }

    // ---- 放出 / 收起 ----
    let releasedEl = null
    let guard = null

    /** 纯函数：只给"页面上确实存在"的控件出行。 */
    function widgetRows(has) {
      return WIDGETS.filter(function (w) {
        try {
          return has(w.selector) === true
        } catch (e) {
          return false
        }
      }).map(function (w) {
        // name 与 label 必须一致，否则菜单会把 name 当尾缀别名显示出来。
        return { name: w.label, label: w.label, description: w.description }
      })
    }

    function insidePopover(target) {
      if (!target || typeof target.closest !== 'function') return false
      return target.closest('[role="dialog"],[role="menu"],[role="listbox"],[role="tooltip"]') !== null
    }

    function collapse() {
      const root = document.documentElement
      if (root.hasAttribute(REVEAL_ATTR)) root.removeAttribute(REVEAL_ATTR)
      releasedEl = null
      if (guard !== null) {
        document.removeEventListener('pointerdown', guard, true)
        guard = null
      }
    }

    /**
     * 临时放出某个控件（不替用户点它）。点它自己或它弹出的浮层不收起；
     * 点别处、或 20 秒后自动收起。
     */
    function releaseWidget(selector) {
      const el = document.querySelector(selector)
      if (el === null || el === undefined) return false
      releasedEl = el
      document.documentElement.setAttribute(REVEAL_ATTR, '')
      if (guard !== null) document.removeEventListener('pointerdown', guard, true)
      guard = function (ev) {
        const t = ev && ev.target
        if (t && (t === releasedEl || (releasedEl && releasedEl.contains(t)))) return
        if (insidePopover(t)) return
        collapse()
      }
      document.addEventListener('pointerdown', guard, true)
      setTimeout(function () {
        if (releasedEl === el) collapse()
      }, 20000)
      return true
    }

    // ---- 设置页（自带控件，不依赖 host primitives） ----
    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 720, fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      label: { color: 'var(--dsw-alias-label-secondary)', minWidth: 84 },
      area: {
        boxSizing: 'border-box', width: '100%', minHeight: 180, padding: 10,
        border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12, lineHeight: '20px', resize: 'vertical',
      },
      btn: {
        height: 30, padding: '0 14px', borderRadius: 8, cursor: 'pointer', font: 'inherit',
        border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
      },
      btnPrimary: {
        height: 30, padding: '0 14px', borderRadius: 8, cursor: 'pointer', font: 'inherit',
        border: '1px solid var(--dsw-alias-brand-primary)', background: 'var(--dsw-alias-brand-primary)',
        color: 'var(--dsw-alias-label-inverse, #fff)',
      },
      hint: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: '18px' },
      note: { color: 'var(--dsw-alias-state-success-primary)', fontSize: 12 },
      error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 },
    }

    function Settings() {
      const React_ = React
      const [enabled, setEnabled] = React_.useState(state.enabled)
      const [text, setText] = React_.useState(state.css.join('\n'))
      const [status, setStatus] = React_.useState('')
      const [error, setError] = React_.useState('')
      const [busy, setBusy] = React_.useState(false)

      function save(payload, okText) {
        setBusy(true)
        setStatus('')
        setError('')
        fetch(API + '/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(payload),
        })
          .then(function (res) {
            return res.json()
          })
          .then(function (data) {
            if (!data || !data.ok) throw new Error((data && data.error) || '保存失败')
            configLoaded = true
            applyConfig(data.config)
            setEnabled(data.config.enabled)
            setText(data.config.css.join('\n'))
            setStatus(okText)
          })
          .catch(function (e) {
            setError(String((e && e.message) || e))
          })
          .finally(function () {
            setBusy(false)
          })
      }

      return h(
        'div',
        { style: S.wrap },
        h('div', { style: S.hint }, '这里写的 CSS 规则把第三方插件的常驻 UI 藏起来。想用时在输入框打 @，从「隐藏的控件」里挑一项，它临时出现，你点完、点到别处就自动收。'),
        h(
          'div',
          { style: S.row },
          h('span', { style: S.label }, '总开关'),
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': enabled,
            style: S.btn,
            onClick: function () {
              const next = !enabled
              setEnabled(next)
              save({ enabled: next, css: text.split('\n') }, next ? '已启用' : '已停用（所有隐藏都会撤销）')
            },
          }, enabled ? '已启用（点此停用）' : '已停用（点此启用）'),
        ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('span', { style: S.label }, 'CSS 规则（一行一条）'),
          h('textarea', {
            style: S.area,
            value: text,
            spellCheck: false,
            placeholder: '.st-strip{display:none!important}',
            onChange: function (e) {
              setText(e.target.value)
            },
          }),
          h('span', { style: S.hint }, '规则按 DOM 特征选中目标；对方改类名或 aria-label 时会静默失效（东西又冒出来）。删到空则不藏任何东西。'),
        ),
        h(
          'div',
          { style: S.row },
          h('button', {
            type: 'button',
            style: S.btnPrimary,
            disabled: busy,
            onClick: function () {
              save({ enabled: enabled, css: text.split('\n') }, '已保存')
            },
          }, busy ? '保存中…' : '保存'),
          h('button', {
            type: 'button',
            style: S.btn,
            disabled: busy,
            onClick: function () {
              // 恢复默认 = 不藏任何东西（包内不预置别人的插件规则）。
              save({ enabled: true, css: [] }, '已恢复默认（不再隐藏任何东西）')
            },
          }, '恢复默认'),
          status ? h('span', { style: S.note }, status) : null,
          error ? h('span', { style: S.error }, error) : null,
        ),
        configLoaded ? null : h('div', { style: S.hint }, '未连上宿主配置接口：当前显示的是默认值，改动无法保存。'),
      )
    }

    // ---- @ 菜单里的「隐藏的控件」 ----
    function registerHiddenSource(scope) {
      const service = typeof scope.get === 'function' ? scope.get('inputTriggers') : undefined
      if (!service || typeof service.registerSource !== 'function') return
      if (typeof scope.effect !== 'function') return
      scope.effect(function () {
        return service.registerSource({
          trigger: '@',
          name: '隐藏的控件',
          order: -1,
          candidates: function (session, req) {
            const rows = widgetRows(function (sel) {
              return document.querySelector(sel) !== null
            })
            const q = String((req && req.query) || '').trim().toLowerCase()
            if (q === '') return Promise.resolve(rows)
            return Promise.resolve(rows.filter(function (r) {
              return (r.label + r.description).toLowerCase().indexOf(q) >= 0
            }))
          },
          onPick: function (pick) {
            const w = WIDGETS.find(function (x) {
              return x.label === String(pick.candidate.name)
            })
            if (w !== undefined) releaseWidget(w.selector)
            return 'handled'
          },
        })
      }, 'quiet-ui: @ hidden-widgets source')
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const install = function () {
          writeStyle(cssOf(state))
          void loadConfig()
          return function () {
            collapse()
            const el = document.querySelector('style[data-dsh-ui-tweaks]')
            if (el) el.remove()
          }
        }
        if (typeof ctx.effect === 'function') {
          ctx.effect(install, 'quiet-ui: styles')
        } else {
          install()
        }
        if (typeof ctx.inject === 'function') {
          ctx.inject(['inputTriggers'], registerHiddenSource)
        }
        if (React !== null && ctx.slots && typeof ctx.slots.inject === 'function') {
          ctx.slots.inject('settings.section', function () {
            return ctx.slots.register(
              { name: 'settings.section', id: 'quiet-ui', order: 440, label: '界面微调' },
              Settings,
            )
          })
        }
      },
      // 离线测试用的纯函数出口（运行时不使用）。
      _test: { cssOf: cssOf, widgetRows: widgetRows, WIDGETS: WIDGETS },
    }
  },
})
