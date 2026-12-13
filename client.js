window.__ModuleLoader__.load({
  id: 'dsh-quiet-ui',
  factory(require) {
    // 本地全局 UI 微调 + 原生 @ 菜单增强。
    //   1) 按配置注入全局 CSS：隐藏第三方插件的噪音 UI（不碰对方文件，插件升级不受影响）。
    //   2) 在 DSH 原生 @ 触发菜单里加收纳式「技能」分组，数据来自 host 半的只读接口。
    //   3) 输入框打唤出字符（默认 #）时，临时放出被隐藏的按钮。
    //   4) 设置 →「界面微调」里能改总开关、唤出字符和 CSS 规则，改动写回 profile 配置层。
    //
    // ponytail: 天花板 —— CSS 规则靠对方的 DOM 特征（class / aria-label）选中，对方改了标记会
    // 静默失效（"东西又冒出来"或"唤不出来"），不报错；candidates 忽略 req.signal（目录小、缓存 30s）。
    const API = '/quiet-ui'
    const REVEAL_ATTR = 'data-uit-reveal'
    const SKILLS_TTL = 30000
    const MAX_ROWS = 40
    const DRILL = '技能/'

    // 宿主不可用时（接口没起来）也要能隐藏，所以客户端保留一份同样的默认值。
    // 改默认规则时两处（client.js / index.js）必须同步。
    const DEFAULT_CSS = [
      '.st-strip{display:none!important}',
      ':root:not([data-uit-reveal]) button[aria-label="技能"],:root:not([data-uit-reveal]) button[aria-label="MCP"]{display:none!important}',
      ':root:not([data-uit-reveal]) .dsh-ig-pill-root,:root:not([data-uit-reveal]) .dsh-image-quick-button{display:none!important}',
    ]

    // 运行期配置；宿主接口不可用时退回默认值，保证隐藏功能本身不依赖网络。
    const state = {
      enabled: true,
      triggerChar: '#',
      css: DEFAULT_CSS.slice(),
      // @ 菜单里「显出被隐藏的控件」的开关状态（本页有效，刷新复位）。
      pinned: false,
    }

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
      return el
    }

    function applyConfig(cfg) {
      if (!cfg) return
      state.enabled = cfg.enabled !== false
      if (typeof cfg.triggerChar === 'string' && cfg.triggerChar !== '') state.triggerChar = cfg.triggerChar
      if (Array.isArray(cfg.css)) state.css = cfg.css.slice()
      writeStyle(cssOf(state))
      syncReveal()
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
          // 宿主路由可能比页面晚就绪：只重试一次，之后按默认值工作并在设置页如实提示。
          if (!configLoaded && configAttempts < 2) {
            setTimeout(function () {
              void loadConfig()
            }, 2000)
          }
          return state
        })
    }

    // ---- 技能目录 ----
    let cache = null
    let cacheAt = 0
    let inflight = null

    function loadSkills() {
      const now = Date.now()
      if (cache !== null && now - cacheAt < SKILLS_TTL) return Promise.resolve(cache)
      if (inflight !== null) return inflight
      inflight = fetch(API + '/skills', { headers: { accept: 'application/json' } })
        .then(function (res) {
          return res.ok ? res.json() : { skills: [] }
        })
        .then(function (data) {
          cache = Array.isArray(data && data.skills) ? data.skills : []
          cacheAt = Date.now()
          return cache
        })
        .catch(function () {
          return cache === null ? [] : cache
        })
        .finally(function () {
          inflight = null
        })
      return inflight
    }

    /** 纯函数：按查询词过滤技能。 */
    function matchSkills(list, query) {
      const q = String(query == null ? '' : query).trim().toLowerCase()
      const rows = Array.isArray(list) ? list : []
      const hit = q === ''
        ? rows
        : rows.filter(function (s) {
            return String((s && s.name) || '').toLowerCase().indexOf(q) >= 0
              || String((s && s.description) || '').toLowerCase().indexOf(q) >= 0
          })
      return hit.slice(0, MAX_ROWS).map(function (s) {
        const row = { name: String(s.name) }
        if (s.description) row.description = String(s.description)
        return row
      })
    }

    /** 纯函数：决定这一轮往 @ 菜单放什么（收纳行 / 下钻后的全部 / 直接过滤）。 */
    function buildCandidates(list, query, drilled) {
      const rows = Array.isArray(list) ? list : []
      if (rows.length === 0) return []
      const raw = String(query == null ? '' : query)
      const expanded = drilled === true || raw.indexOf(DRILL) === 0
      if (expanded) return matchSkills(rows, raw.slice(DRILL.length))
      if (raw.trim() === '') {
        return [{
          name: DRILL,
          label: '技能（' + rows.length + '）',
          description: '展开全部技能',
          drill: true,
        }]
      }
      return matchSkills(rows, raw)
    }

    // ---- 草稿里的唤出字符 ----
    function draftOf(el) {
      if (!el) return ''
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return el.value || ''
      if (el.isContentEditable) return el.textContent || ''
      return ''
    }

    /** 纯函数：此刻是否该放出被隐藏的控件（钉住了，或草稿以唤出字符开头）。 */
    function revealOn(pinned, draft, trigger) {
      if (pinned === true) return true
      const d = String(draft == null ? '' : draft).trimStart()
      return d.startsWith(String(trigger == null || trigger === '' ? '#' : trigger))
    }

    function syncReveal() {
      const root = document.documentElement
      if (!state.enabled) {
        if (root.hasAttribute(REVEAL_ATTR)) root.removeAttribute(REVEAL_ATTR)
        return
      }
      const on = revealOn(state.pinned, draftOf(document.activeElement), state.triggerChar)
      if (on) {
        if (!root.hasAttribute(REVEAL_ATTR)) root.setAttribute(REVEAL_ATTR, '')
      } else if (root.hasAttribute(REVEAL_ATTR)) {
        root.removeAttribute(REVEAL_ATTR)
      }
    }

    function installStyles() {
      const cleanups = []
      writeStyle(cssOf(state))
      cleanups.push(function () {
        const el = document.querySelector('style[data-dsh-ui-tweaks]')
        if (el) el.remove()
      })
      ;['input', 'keyup', 'focusin', 'focusout', 'click'].forEach(function (evt) {
        document.addEventListener(evt, syncReveal, true)
        cleanups.push(function () {
          document.removeEventListener(evt, syncReveal, true)
        })
      })
      return function () {
        cleanups.forEach(function (fn) {
          try {
            fn()
          } catch (e) {
            /* 已移除 */
          }
        })
        document.documentElement.removeAttribute(REVEAL_ATTR)
      }
    }

    // ---- 设置页（自带控件，不依赖 host primitives） ----
    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 720, fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      label: { color: 'var(--dsw-alias-label-secondary)', minWidth: 84 },
      input: {
        boxSizing: 'border-box', height: 30, minWidth: 120, padding: '0 10px',
        border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', font: 'inherit',
      },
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
      const [trigger, setTrigger] = React_.useState(state.triggerChar)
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
            setTrigger(data.config.triggerChar)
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
        h('div', { style: S.hint }, '这里的改动写进本插件的配置层，插件升级后仍然保留；立刻生效，不必重启。临时放出被隐藏的控件有两条路：打 @ →「界面」→ 显出；或在输入框打唤出字符。'),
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
              save({ enabled: next }, next ? '已启用' : '已停用')
            },
          }, enabled ? '已启用（点此停用）' : '已停用（点此启用）'),
        ),
        h(
          'div',
          { style: S.row },
          h('span', { style: S.label }, '唤出字符'),
          h('input', {
            style: Object.assign({}, S.input, { width: 80 }),
            value: trigger,
            maxLength: 2,
            onChange: function (e) {
              setTrigger(e.target.value)
            },
            onBlur: function () {
              save({ triggerChar: trigger }, '唤出字符已保存')
            },
          }),
          h('span', { style: S.hint }, '在输入框里打这个字符（草稿以它开头）时，被隐藏的按钮会临时出现。'),
        ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('span', { style: S.label }, 'CSS 规则（一行一条）'),
          h('textarea', {
            style: S.area,
            value: text,
            spellCheck: false,
            onChange: function (e) {
              setText(e.target.value)
            },
          }),
          h('span', { style: S.hint }, '规则按 DOM 特征选中目标；对方改类名或 aria-label 时会静默失效（东西又冒出来），删到空则不隐藏任何东西。'),
        ),
        h(
          'div',
          { style: S.row },
          h('button', {
            type: 'button',
            style: S.btnPrimary,
            disabled: busy,
            onClick: function () {
              save({ enabled: enabled, triggerChar: trigger, css: text.split('\n') }, '已保存')
            },
          }, busy ? '保存中…' : '保存'),
          h('button', {
            type: 'button',
            style: S.btn,
            disabled: busy,
            onClick: function () {
              save({ enabled: true, triggerChar: '#', css: DEFAULT_CSS.slice() }, '已恢复默认')
            },
          }, '恢复默认'),
          status ? h('span', { style: S.note }, status) : null,
          error ? h('span', { style: S.error }, error) : null,
        ),
        configLoaded ? null : h('div', { style: S.hint }, '未连上宿主配置接口：当前显示的是默认值，改动无法保存。'),
      )
    }

    // ---- @ 菜单里的两个分组：「技能」目录 + 「隐藏的控件」操作台 ----
    // 操作台每一行 = 一个被我们隐藏的控件。点它 = 先临时放出该控件，再触发它自己的 click，
    // 于是它原本的弹窗/侧边栏在原位出现——等价于用户亲手点了它，操作它的界面却一直没常驻。
    // 操作台里"收起"那一行的名字；name 与 label 必须一致，否则菜单会把它当别名尾缀显示。
    const HIDE_ROW = '收起这些控件'

    const WIDGETS = [
      { label: '技能按钮', description: 'dsh-skill-mcp-market 的 ⚡技能', selector: 'button[aria-label="技能"]' },
      { label: 'MCP 按钮', description: 'dsh-skill-mcp-market 的 ⇄MCP', selector: 'button[aria-label="MCP"]' },
      { label: '图像模型胶囊', description: 'dsh-image-gen 的模型/供应商选择', selector: '.dsh-ig-pill-root button' },
      { label: '图像工作台', description: 'dsh-image-gen 的侧边栏入口', selector: '.dsh-image-quick-button' },
    ]

    function clickWidget(selector) {
      // 先钉住（让隐藏的控件真正显示出来，弹窗才能锚定到它原本的位置），再点它。
      state.pinned = true
      syncReveal()
      const el = document.querySelector(selector)
      if (el === null || el === undefined) return false
      try {
        el.click()
        return true
      } catch (e) {
        return false
      }
    }

    /** 纯函数：一行被选中之后该干什么。导出给离线测试。 */
    function pickPlan(name) {
      const key = String(name)
      if (key === HIDE_ROW) return { kind: 'hide' }
      const w = WIDGETS.find(function (x) {
        return x.label === key
      })
      if (w === undefined) return { kind: 'none' }
      return { kind: 'widget', selector: w.selector, label: w.label }
    }

    function registerSkillsSource(scope) {
      const service = typeof scope.get === 'function' ? scope.get('inputTriggers') : undefined
      if (!service || typeof service.registerSource !== 'function') return
      if (typeof scope.effect !== 'function') return
      // 每个源各自一个 effect：一个注册失败不会把另一个一起带走（上一次两者共用一个 effect，
      // 一旦第二个抛错，第一个也会被一起回收，表现为分组闪一下就不见了）。
      scope.effect(function () {
        return service.registerSource({
          trigger: '@',
          name: '技能',
          order: -2,
          candidates: function (session, req) {
            return loadSkills().then(function (list) {
              return buildCandidates(list, req && req.query, req && req.drilled)
            })
          },
          // 收纳行是「展开器」：下钻把草稿变成 `@技能/`；其余行插入真正的调用 token。
          onPick: function (pick) {
            if (pick.candidate.drill === true) return { text: '@' + DRILL }
            return { text: '/' + pick.candidate.name + ' ' }
          },
          warm: function () {
            void loadSkills()
          },
        })
      }, 'quiet-ui: @ skills source')

      scope.effect(function () {
        return service.registerSource({
          trigger: '@',
          name: '隐藏的控件',
          order: -1,
          candidates: function (session, req) {
            const q = String((req && req.query) || '').trim().toLowerCase()
            const rows = WIDGETS.map(function (w) {
              // name 与 label 一致：菜单会把"不同名的 name"当成尾缀别名显示出来（widget:xxx），难看。
              return { name: w.label, label: w.label, description: w.description }
            })
            rows.push({ name: HIDE_ROW, label: HIDE_ROW, description: '恢复隐藏，界面回到干净状态' })
            if (q === '') return Promise.resolve(rows)
            return Promise.resolve(rows.filter(function (r) {
              return (r.label + r.description + r.name).toLowerCase().indexOf(q) >= 0
            }))
          },
          onPick: function (pick) {
            const plan = pickPlan(pick.candidate.name)
            if (plan.kind === 'hide') {
              state.pinned = false
              syncReveal()
              return 'handled'
            }
            if (plan.kind === 'widget') clickWidget(plan.selector)
            return 'handled'
          },
        })
      }, 'quiet-ui: @ hidden-widgets source')
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const install = function () {
          const disposeStyles = installStyles()
          void loadConfig()
          return disposeStyles
        }
        if (typeof ctx.effect === 'function') {
          ctx.effect(install, 'quiet-ui: styles + reveal')
        } else {
          install()
        }
        if (typeof ctx.inject === 'function') {
          ctx.inject(['inputTriggers'], registerSkillsSource)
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
      _test: { matchSkills: matchSkills, buildCandidates: buildCandidates, cssOf: cssOf, revealOn: revealOn, pickPlan: pickPlan, WIDGETS: WIDGETS, DRILL: DRILL, DEFAULT_CSS: DEFAULT_CSS },
    }
  },
})
