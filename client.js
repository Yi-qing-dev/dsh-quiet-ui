window.__ModuleLoader__.load({
  id: 'dsh-quiet-ui',
  factory(require) {
    // Hide noisy third-party widgets around the composer; release them from the native @ menu.
    //
    // One source of truth: config.entries [{ id, label, selector, enabled }].
    //   - the stylesheet is generated from entries (so hiding can never drift from the @ list)
    //   - the @ list is generated from entries, filtered to those present on the page
    //   - picking an entry reveals every hidden widget, clicks the picked one, outlines it
    // Users never edit code: "点选添加" walks the page and records a selector for them.
    //
    // ponytail: the picker mounts two overlay nodes on document.body and intercepts clicks.
    // That is outside the "keep DOM inside your component" guideline on purpose — element
    // picking needs page-level hit testing. It is removed as soon as picking stops.
    const API = '/quiet-ui'
    const REVEAL_ATTR = 'data-uit-reveal'
    const TARGET_CLASS = 'uit-target'
    const HIDE_ROW = '收起这些控件'
    const RELEASE_MS = 60000

    // 语言：优先读宿主 locale（html[lang] 在这个应用里经常是空的），读不到再退回 html lang。
    const STRINGS = {
      zh: {
        title: '界面微调',
        intro: '把第三方插件挤在输入框周围的常驻 UI 藏起来。需要时在输入框打 @，从清单里放出，用完收起。',
        master: '总开关',
        on: '已启用（点此停用）',
        off: '已停用（点此启用）',
        hidden: '隐藏的控件',
        empty: '还没有隐藏项。点下面的「点选添加」，然后点页面上想藏起来的东西。',
        pick: '点选添加',
        pickHint: '进入点选模式：鼠标移到目标上会高亮，点一下就加进来。Esc 取消。',
        manual: '手动添加',
        remove: '删除',
        label: '名称',
        save: '保存',
        saved: '已保存',
        enabled: '启用',
        advanced: '高级：附加原始 CSS（一行一条）',
        advancedHint: '正常使用不需要这里。藏着的东西和 @ 清单都由上面的「隐藏项」生成。',
        noHost: '未连上宿主配置接口：当前显示的是默认值，改动无法保存。',
        restore: '恢复隐藏，界面回到干净状态',
      },
      en: {
        title: 'UI tweaks',
        intro: 'Hide the persistent widgets third-party plugins put around the composer. Release them from the @ menu when you need them, then collapse.',
        master: 'Master switch',
        on: 'Enabled (click to disable)',
        off: 'Disabled (click to enable)',
        hidden: 'Hidden widgets',
        empty: 'Nothing hidden yet. Click “Pick on page”, then click the thing you want hidden.',
        pick: 'Pick on page',
        pickHint: 'Pick mode: hover highlights the target, click to add it. Esc cancels.',
        manual: 'Add manually',
        remove: 'Remove',
        label: 'Label',
        save: 'Save',
        saved: 'Saved',
        enabled: 'Enabled',
        advanced: 'Advanced: extra raw CSS (one rule per line)',
        advancedHint: 'Not needed for normal use. Both the stylesheet and the @ list come from the widget list above.',
        noHost: 'Host config API unreachable: showing defaults, changes cannot be saved.',
        restore: 'Restore hiding',
      },
    }

    function detectLang() {
      try {
        const lang = String((document.documentElement && document.documentElement.lang) || '').toLowerCase()
        return lang.indexOf('zh') === 0 ? 'zh' : 'en'
      } catch (e) {
        return 'en'
      }
    }

    let T = STRINGS[detectLang()]

    const state = { enabled: true, entries: [], extraCss: [] }

    const React = (function () {
      try {
        return require('react')
      } catch (e) {
        return null
      }
    })()
    const h = React ? React.createElement : null

    /** 用宿主 locale 决定文案；读不到就保留探测结果。 */
    function applyLang(locale) {
      try {
        const active = String((locale && typeof locale.getLocale === 'function' ? locale.getLocale().active : '') || '').toLowerCase()
        if (active.indexOf('zh') === 0) T = STRINGS.zh
        else if (active.indexOf('en') === 0) T = STRINGS.en
      } catch (e) {
        /* 保持探测结果 */
      }
    }

    // ---------- stylesheet from entries ----------
    /** Pure: entry list -> stylesheet text. */
    function cssOf(cfg) {
      if (!cfg || cfg.enabled === false) return ''
      const rules = []
      for (const e of Array.isArray(cfg.entries) ? cfg.entries : []) {
        if (e === null || typeof e !== 'object' || e.enabled === false) continue
        const sel = String(e.selector || '').trim()
        if (sel === '') continue
        rules.push(':root:not([' + REVEAL_ATTR + ']) ' + sel + '{display:none!important}')
      }
      for (const r of Array.isArray(cfg.extraCss) ? cfg.extraCss : []) {
        if (String(r).trim() !== '') rules.push(String(r))
      }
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

    // 高亮标记样式（独立表，不混进用户的规则）。颜色跟 DSH 主题走，半透明 + 柔和外圈。
    const BRAND = 'var(--dsw-alias-brand-primary,#4D6BFE)'
    const MARKER_CSS = [
      '@keyframes uit-target-pulse{' +
        '0%,100%{outline-color:color-mix(in srgb,' + BRAND + ' 62%, transparent);box-shadow:0 0 0 6px color-mix(in srgb,' + BRAND + ' 14%, transparent)}' +
        '50%{outline-color:color-mix(in srgb,' + BRAND + ' 26%, transparent);box-shadow:0 0 0 6px color-mix(in srgb,' + BRAND + ' 5%, transparent)}' +
      '}',
      '.' + TARGET_CLASS + '{' +
        'outline:2px solid color-mix(in srgb,' + BRAND + ' 62%, transparent)!important;' +
        'outline-offset:2px;border-radius:8px;' +
        'box-shadow:0 0 0 6px color-mix(in srgb,' + BRAND + ' 14%, transparent)!important;' +
        'animation:uit-target-pulse 1.15s ease-in-out 3' +
      '}',
    ].join('\n')

    function writeMarker() {
      let el = document.querySelector('style[data-dsh-ui-tweaks-marker]')
      if (!el) {
        el = document.createElement('style')
        el.setAttribute('data-dsh-ui-tweaks-marker', '')
        document.head.appendChild(el)
      }
      el.textContent = MARKER_CSS
    }

    function applyConfig(cfg) {
      if (!cfg) return
      state.enabled = cfg.enabled !== false
      state.entries = Array.isArray(cfg.entries) ? cfg.entries.slice() : []
      state.extraCss = Array.isArray(cfg.extraCss) ? cfg.extraCss.slice() : []
      writeStyle(cssOf(state))
      if (!state.enabled) collapse()
    }

    let configLoaded = false
    let configAttempts = 0

    function loadConfig() {
      configAttempts += 1
      return fetch(API + '/config', { headers: { accept: 'application/json' } })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.ok && data.config) {
            configLoaded = true
            applyConfig(data.config)
          }
          return state
        })
        .catch(() => {
          if (!configLoaded && configAttempts < 2) setTimeout(() => void loadConfig(), 2000)
          return state
        })
    }

    // ---------- release / collapse ----------
    let releasedEl = null
    let releaseTimer = null

    function markTarget(el) {
      if (releasedEl !== null && releasedEl.classList) releasedEl.classList.remove(TARGET_CLASS)
      releasedEl = el
      if (el !== null && el.classList) el.classList.add(TARGET_CLASS)
    }

    function collapse() {
      const root = document.documentElement
      if (root.hasAttribute(REVEAL_ATTR)) root.removeAttribute(REVEAL_ATTR)
      if (releasedEl !== null && releasedEl.classList) releasedEl.classList.remove(TARGET_CLASS)
      releasedEl = null
      if (releaseTimer !== null) {
        clearTimeout(releaseTimer)
        releaseTimer = null
      }
    }

    function releaseWidget(selector, doClick) {
      const el = document.querySelector(selector)
      if (el === null || el === undefined) return false
      document.documentElement.setAttribute(REVEAL_ATTR, '')
      markTarget(el)
      if (doClick === true) {
        // 藏起来的往往是外层容器；真正带 onClick 的通常是它内部的 button。
        try {
          const actionable = /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.getAttribute('role') === 'button'
            ? el
            : el.querySelector('button,[role="button"],a,input,select,textarea') || el
          actionable.click()
        } catch (e) {
          /* target not clickable */
        }
      }
      if (releaseTimer !== null) clearTimeout(releaseTimer)
      releaseTimer = setTimeout(() => collapse(), RELEASE_MS)
      return true
    }

    // ---------- @ rows from entries ----------
    /** Pure: entries (+ a presence predicate) -> menu rows (+ trailing collapse row). */
    function buildRows(entries, has) {
      const rows = []
      const seen = new Map()
      for (const e of Array.isArray(entries) ? entries : []) {
        if (e === null || typeof e !== 'object' || e.enabled === false) continue
        const sel = String(e.selector || '').trim()
        if (sel === '') continue
        let present = false
        try {
          present = has(sel) === true
        } catch (err) {
          present = false
        }
        if (!present) continue
        const base = String(e.label || sel).trim() || sel
        const n = (seen.get(base) || 0) + 1
        seen.set(base, n)
        // name === label keeps the menu from rendering a trailing alias; duplicates get a suffix.
        const name = n === 1 ? base : base + ' (' + n + ')'
        rows.push({ name, label: name, description: sel })
      }
      if (rows.length > 0) rows.push({ name: HIDE_ROW, label: HIDE_ROW, description: T.restore })
      return rows
    }

    // ---------- locator for the picker ----------
    /** Build a CSS selector for an element, preferring short stable attributes. */
    function locatorOf(el) {
      if (!el || el.nodeType !== 1) return ''
      const unique = (sel) => {
        try {
          return document.querySelectorAll(sel).length === 1
        } catch (e) {
          return false
        }
      }
      const tag = el.tagName.toLowerCase()
      const byAttr = (name) => {
        const v = el.getAttribute ? el.getAttribute(name) : null
        if (!v) return ''
        const sel = tag + '[' + name + '="' + String(v).replace(/["\\]/g, '\\$&') + '"]'
        return unique(sel) ? sel : ''
      }
      const byLabel = byAttr('aria-label')
      if (byLabel) return byLabel
      if (el.id) {
        const sel = '#' + el.id
        if (unique(sel)) return sel
      }
      for (const name of ['data-testid', 'role', 'title']) {
        const sel = byAttr(name)
        if (sel) return sel
      }
      const classes = String(el.className || '')
        .split(/\s+/)
        .filter(Boolean)
        .filter((c) => !/^(is-|has-)/.test(c))
      for (const c of classes) {
        const sel = tag + '.' + c
        if (unique(sel)) return sel
      }
      for (const c of classes) {
        const sel = '.' + c
        if (unique(sel)) return sel
      }
      const parts = []
      let node = el
      while (node && node.nodeType === 1 && node !== document.body && parts.length < 8) {
        const parent = node.parentElement
        if (!parent) break
        const idx = Array.prototype.indexOf.call(parent.children, node) + 1
        parts.unshift(node.tagName.toLowerCase() + ':nth-child(' + idx + ')')
        node = parent
      }
      return parts.length === 0 ? '' : 'body > ' + parts.join(' > ')
    }

    // ---------- pick mode ----------
    let picker = null

    function startPicker(onPick) {
      if (picker !== null) return
      const box = document.createElement('div')
      box.setAttribute('data-uit-picker', 'box')
      box.style.cssText =
        'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #2563eb;border-radius:6px;display:none;box-shadow:0 0 0 9999px rgba(15,23,42,0.08)'
      const tip = document.createElement('div')
      tip.setAttribute('data-uit-picker', 'tip')
      tip.style.cssText =
        'position:fixed;z-index:2147483647;pointer-events:none;background:#111827;color:#f9fafb;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;padding:4px 8px;border-radius:6px;max-width:70vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:none'
      document.body.appendChild(box)
      document.body.appendChild(tip)

      let hovered = null
      const onMove = (ev) => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)
        if (!el || (el.closest && el.closest('[data-uit-picker]'))) return
        hovered = el
        const r = el.getBoundingClientRect()
        box.style.display = 'block'
        box.style.left = r.left + 'px'
        box.style.top = r.top + 'px'
        box.style.width = r.width + 'px'
        box.style.height = r.height + 'px'
        tip.style.display = 'block'
        tip.textContent = locatorOf(el) || '?'
        tip.style.left = Math.max(8, r.left) + 'px'
        tip.style.top = Math.max(8, r.top - 30) + 'px'
      }
      const onClick = (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        const el = hovered || document.elementFromPoint(ev.clientX, ev.clientY)
        const selector = el ? locatorOf(el) : ''
        stop()
        if (selector !== '') onPick(selector, el)
      }
      const onKey = (ev) => {
        if (ev.key === 'Escape') {
          stop()
        }
      }
      function stop() {
        document.removeEventListener('mousemove', onMove, true)
        document.removeEventListener('click', onClick, true)
        document.removeEventListener('keydown', onKey, true)
        box.remove()
        tip.remove()
        picker = null
      }
      document.addEventListener('mousemove', onMove, true)
      document.addEventListener('click', onClick, true)
      document.addEventListener('keydown', onKey, true)
      picker = { stop }
    }

    // ---------- settings page (own controls, theme tokens) ----------
    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760, fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      item: { display: 'flex', flexDirection: 'column', gap: 6, padding: 10, border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10, background: 'var(--dsw-alias-bg-layer-1)' },
      mono: { fontFamily: 'ui-monospace,SFMono-Regular,Consolas,monospace', fontSize: 11, color: 'var(--dsw-alias-label-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      input: { boxSizing: 'border-box', height: 28, minWidth: 160, padding: '0 8px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 6, background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', font: 'inherit' },
      btn: { height: 28, padding: '0 12px', borderRadius: 6, cursor: 'pointer', font: 'inherit', border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)' },
      btnPrimary: { height: 28, padding: '0 12px', borderRadius: 6, cursor: 'pointer', font: 'inherit', border: '1px solid var(--dsw-alias-brand-primary)', background: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-label-inverse,#fff)' },
      hint: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: '18px' },
      ok: { color: 'var(--dsw-alias-state-success-primary)', fontSize: 12 },
      err: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 },
      area: { boxSizing: 'border-box', width: '100%', minHeight: 90, padding: 8, border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8, background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', fontFamily: 'ui-monospace,SFMono-Regular,Consolas,monospace', fontSize: 12, resize: 'vertical' },
    }

    function Settings() {
      const R = React
      const [rows, setRows] = R.useState(function () {
        return state.entries.map(function (e) {
          return { id: e.id, label: e.label, selector: e.selector, enabled: e.enabled !== false }
        })
      })
      const [extra, setExtra] = R.useState(state.extraCss.join('\n'))
      const [enabled, setEnabled] = R.useState(state.enabled)
      const [status, setStatus] = R.useState('')
      const [error, setError] = R.useState('')
      const [busy, setBusy] = R.useState(false)

      function push(nextRows, nextExtra, nextEnabled, okText) {
        setBusy(true)
        setStatus('')
        setError('')
        fetch(API + '/config', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            enabled: nextEnabled,
            entries: nextRows,
            extraCss: String(nextExtra).split('\n').filter(function (x) {
              return x.trim() !== ''
            }),
          }),
        })
          .then((res) => res.json())
          .then((data) => {
            if (!data || !data.ok) throw new Error((data && data.error) || 'save failed')
            configLoaded = true
            applyConfig(data.config)
            setRows(data.config.entries.map((e) => ({ id: e.id, label: e.label, selector: e.selector, enabled: e.enabled !== false })))
            setExtra(data.config.extraCss.join('\n'))
            setEnabled(data.config.enabled)
            setStatus(okText || T.saved)
          })
          .catch((e) => setError(String((e && e.message) || e)))
          .finally(() => setBusy(false))
      }

      function pickOne() {
        setError('')
        startPicker(function (selector, el) {
          const auto =
            (el && el.getAttribute && el.getAttribute('aria-label')) ||
            (el && el.textContent ? el.textContent.trim().slice(0, 24) : '') ||
            selector
          const next = rows.concat([{ id: '', label: auto, selector: selector, enabled: true }])
          setRows(next)
          push(next, extra, enabled, T.saved)
        })
      }

      return h(
        'div',
        { style: S.wrap },
        h('div', { style: S.hint }, T.intro),
        h(
          'div',
          { style: S.row },
          h('span', { style: { color: 'var(--dsw-alias-label-secondary)', minWidth: 72 } }, T.master),
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': enabled,
            style: S.btn,
            onClick: () => push(rows, extra, !enabled, !enabled ? T.saved : T.saved),
          }, enabled ? T.on : T.off),
        ),
        h('div', { style: { ...S.hint, marginTop: 4 } }, T.hidden),
        rows.length === 0
          ? h('div', { style: S.hint }, T.empty)
          : rows.map((r, i) =>
              h(
                'div',
                { style: S.item, key: r.id || 'row-' + i },
                h(
                  'div',
                  { style: S.row },
                  h('input', {
                    style: { ...S.input, flex: '1 1 220px' },
                    value: r.label,
                    placeholder: T.label,
                    onChange: (ev) => {
                      const next = rows.slice()
                      next[i] = { ...r, label: ev.target.value }
                      setRows(next)
                    },
                    onBlur: () => push(rows, extra, enabled),
                  }),
                  h('button', {
                    type: 'button',
                    style: S.btn,
                    title: T.enabled,
                    onClick: () => {
                      const next = rows.slice()
                      next[i] = { ...r, enabled: !r.enabled }
                      setRows(next)
                      push(next, extra, enabled)
                    },
                  }, r.enabled === false ? '○' : '●'),
                  h('button', {
                    type: 'button',
                    style: S.btn,
                    onClick: () => {
                      const next = rows.slice()
                      next.splice(i, 1)
                      setRows(next)
                      push(next, extra, enabled)
                    },
                  }, T.remove),
                ),
                h('div', { style: S.mono, title: r.selector }, r.selector),
              ),
            ),
        h(
          'div',
          { style: S.row },
          h('button', { type: 'button', style: S.btnPrimary, disabled: busy, onClick: pickOne }, T.pick),
          h('button', {
            type: 'button',
            style: S.btn,
            disabled: busy,
            onClick: () => {
              const next = rows.concat([{ id: '', label: '', selector: '', enabled: true }])
              setRows(next)
            },
          }, T.manual),
          h('span', { style: S.hint }, T.pickHint),
        ),
        h(
          'details',
          null,
          h('summary', { style: { ...S.hint, cursor: 'pointer' } }, T.advanced),
          h('div', { style: S.hint }, T.advancedHint),
          h('textarea', {
            style: { ...S.area, marginTop: 6 },
            value: extra,
            spellCheck: false,
            onChange: (ev) => setExtra(ev.target.value),
            onBlur: () => push(rows, extra, enabled),
          }),
        ),
        h(
          'div',
          { style: S.row },
          h('button', { type: 'button', style: S.btnPrimary, disabled: busy, onClick: () => push(rows, extra, enabled) }, busy ? '…' : T.save),
          status ? h('span', { style: S.ok }, status) : null,
          error ? h('span', { style: S.err }, error) : null,
        ),
        configLoaded ? null : h('div', { style: S.hint }, T.noHost),
      )
    }

    // ---------- @ source ----------
    function registerHiddenSource(scope) {
      // locale 就绪后再定文案，并在这里注册设置页（标题也要跟着语言走）。
      if (typeof scope.get === 'function') applyLang(scope.get('locale'))
      const service = typeof scope.get === 'function' ? scope.get('inputTriggers') : undefined
      if (!service || typeof service.registerSource !== 'function') return
      if (typeof scope.effect !== 'function') return
      scope.effect(
        () =>
          service.registerSource({
            trigger: '@',
            name: T.hidden,
            order: -1,
            candidates: function (session, req) {
              const all = buildRows(state.entries, function (sel) {
                return document.querySelector(sel) !== null
              })
              const q = String((req && req.query) || '').trim().toLowerCase()
              if (q === '') return Promise.resolve(all)
              const hits = all.filter(function (r) {
                return r.name !== HIDE_ROW && (r.label + ' ' + r.description).toLowerCase().indexOf(q) >= 0
              })
              if (hits.length === 0) return Promise.resolve([])
              // 过滤时保留「收起」行，否则打字后就无法收起了。
              const hideRow = all.find(function (r) {
                return r.name === HIDE_ROW
              })
              return Promise.resolve(hideRow === undefined ? hits : hits.concat([hideRow]))
            },
            onPick: function (pick) {
              const name = String(pick.candidate.name)
              if (name === HIDE_ROW) {
                collapse()
                return 'handled'
              }
              const row = buildRows(state.entries, function () {
                return true
              }).find(function (r) {
                return r.name === name
              })
              if (row !== undefined) releaseWidget(row.description, true)
              return 'handled'
            },
          }),
        'quiet-ui: @ hidden-widgets source',
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const install = function () {
          writeStyle(cssOf(state))
          writeMarker()
          void loadConfig()
          return function () {
            collapse()
            if (picker !== null) picker.stop()
            const el = document.querySelector('style[data-dsh-ui-tweaks]')
            if (el) el.remove()
            const marker = document.querySelector('style[data-dsh-ui-tweaks-marker]')
            if (marker) marker.remove()
          }
        }
        if (typeof ctx.effect === 'function') ctx.effect(install, 'quiet-ui: styles')
        else install()
        // locale 与 inputTriggers 都就绪后再注册：分组名和设置页标题都要用最终语言。
        const wire = function (scope) {
          registerHiddenSource(scope)
          if (React !== null && ctx.slots && typeof ctx.slots.inject === 'function') {
            ctx.slots.inject('settings.section', function () {
              return ctx.slots.register({ name: 'settings.section', id: 'quiet-ui', order: 440, label: T.title }, Settings)
            })
          }
        }
        if (typeof ctx.inject === 'function') ctx.inject(['inputTriggers', 'locale'], wire)
        else wire(ctx)
      },
      // Offline test surface (unused at runtime).
      _test: { cssOf, buildRows, locatorOf, HIDE_ROW },
    }
  },
})
