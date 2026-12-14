// Offline checks for dsh-quiet-ui: host config v2 + client stylesheet/rows/locator.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CLIENT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'client.js');
const HOST = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, 'index.js');

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fails.push(name + (extra ? ' :: ' + extra : '')); console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

// ---------------- fake DOM ----------------
const headChildren = [];
let registry = [];
function makeEl(tag, attrs, classes) {
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    className: classes || '',
    parentElement: null,
    children: [],
    attrs: new Map(Object.entries(attrs || {})),
    getAttribute(k) { return node.attrs.has(k) ? node.attrs.get(k) : null; },
    setAttribute(k, v) { node.attrs.set(k, v); },
    hasAttribute(k) { return node.attrs.has(k); },
    removeAttribute(k) { node.attrs.delete(k); },
    appendChild(c) { node.children.push(c); return c; },
    remove() {},
    get id() { return node.getAttribute('id') || ''; },
    classList: { add() {}, remove() {}, contains: () => false },
    contains: () => false,
    closest: () => null,
    querySelector: () => null,
    click() {},
  };
  return node;
}

function matches(el, sel) {
  const m1 = /^([a-z]+)\[aria-label="(.+)"\]$/.exec(sel);
  if (m1) return el.tagName === m1[1].toUpperCase() && el.getAttribute('aria-label') === m1[2];
  const m2 = /^([a-z]+)\.([\w-]+)$/.exec(sel);
  if (m2) return el.tagName === m2[1].toUpperCase() && String(el.className).split(/\s+/).includes(m2[2]);
  const m3 = /^\.([\w-]+)$/.exec(sel);
  if (m3) return String(el.className).split(/\s+/).includes(m3[1]);
  const m4 = /^#([\w-]+)$/.exec(sel);
  if (m4) return el.getAttribute('id') === m4[1];
  return false;
}

const document = {
  documentElement: { lang: 'zh-CN', hasAttribute: () => false, setAttribute() {}, removeAttribute() {} },
  head: { appendChild: (c) => headChildren.push(c) },
  body: makeEl('body'),
  createElement: (tag) => makeEl(tag),
  querySelector(sel) {
    if (sel.indexOf('style[') >= 0) return headChildren.find((c) => c.attrs.has(sel.includes('marker') ? 'data-dsh-ui-tweaks-marker' : 'data-dsh-ui-tweaks')) || null;
    return registry.find((el) => matches(el, sel)) || null;
  },
  querySelectorAll(sel) { return registry.filter((el) => matches(el, sel)); },
  addEventListener() {},
  removeEventListener() {},
  elementFromPoint: () => null,
};

let plugin = null;
const window = {
  __ModuleLoader__: {
    load(def) {
      if (def.id !== 'dsh-quiet-ui') throw new Error('unexpected module id: ' + def.id);
      plugin = def.factory(() => { throw new Error('no requires expected'); });
    },
  },
};
new Function('window', 'document', fs.readFileSync(CLIENT, 'utf8'))(window, document);

ok('module id 正确、inject 含 slots', plugin && typeof plugin.apply === 'function' && plugin.inject.indexOf('slots') >= 0);
ok('导出 cssOf/buildRows/locatorOf', ['cssOf', 'buildRows', 'locatorOf'].every((k) => typeof plugin._test[k] === 'function'));

// ---------------- stylesheet from entries ----------------
const cfg = {
  enabled: true,
  entries: [
    { id: 'a', label: 'A', selector: '.foo', enabled: true },
    { id: 'b', label: 'B', selector: '.bar', enabled: false },
    { id: 'c', label: 'C', selector: '  ', enabled: true },
  ],
  extraCss: ['/* raw */'],
};
const css = plugin._test.cssOf(cfg);
ok('启用项生成带门控的规则', css.indexOf(':root:not([data-uit-reveal]) .foo{display:none!important}') >= 0);
ok('停用项不生成规则', css.indexOf('.bar') < 0);
ok('空选择器被跳过', css.split('\n').length === 2);
ok('附加 CSS 原样拼在后面', css.split('\n')[1] === '/* raw */');
ok('总开关关掉 -> 空样式', plugin._test.cssOf({ ...cfg, enabled: false }) === '');

// ---------------- rows from entries ----------------
const rows = plugin._test.buildRows(
  [
    { id: 'a', label: '甲', selector: '.x', enabled: true },
    { id: 'b', label: '甲', selector: '.y', enabled: true },
    { id: 'c', label: '乙', selector: '.z', enabled: false },
    { id: 'd', label: '丙', selector: '.missing', enabled: true },
  ],
  (sel) => sel !== '.missing',
);
ok('只列存在且启用的项', rows.length === 3);
ok('重名自动加序号', rows[0].name === '甲' && rows[1].name === '甲 (2)');
ok('最后一行是收起', rows[rows.length - 1].name === plugin._test.HIDE_ROW);
ok('name 与 label 一致', rows.every((r) => r.name === r.label));
ok('全不存在时不给行', plugin._test.buildRows([{ label: 'x', selector: '.nope' }], () => false).length === 0);

// ---------------- locator ----------------
const btn = makeEl('button', { 'aria-label': '技能' });
const onlyClass = makeEl('div', {}, 'dsh-ig-pill-root');
const plain = makeEl('span', {}, 'no-such-class');
registry = [btn, onlyClass, plain];
ok('优先用 aria-label', plugin._test.locatorOf(btn) === 'button[aria-label="技能"]');
ok('其次用唯一 class', plugin._test.locatorOf(onlyClass) === 'div.dsh-ig-pill-root');
ok('无 aria-label 时用 class 组装', plugin._test.locatorOf(plain) === 'span.no-such-class');
ok('非元素返回空串', plugin._test.locatorOf(null) === '');

// apply 不崩（没有 inject/slots）
let threw = false;
try { plugin.apply({ effect: (fn) => { fn(); } }); } catch (e) { threw = String(e); }
ok('没有 ctx.inject/slots 时不崩', threw === false);

// ---------------- host ----------------
const host = await import(pathToFileURL(HOST).href);
ok('host 导出 apply/inject/normalizeEntry', typeof host.apply === 'function' && typeof host.normalizeEntry === 'function');
ok('默认三项为空', host.DEFAULTS.entries.length === 0 && host.DEFAULTS.extraCss.length === 0 && host.DEFAULTS.enabled === true);

const n1 = host.normalizeConfig({ entries: [{ label: '甲', selector: '.a' }] }, host.DEFAULTS);
ok('条目自动分配 id', /^e_/.test(n1.entries[0].id));
ok('缺 label 时用 selector 顶替', host.normalizeConfig({ entries: [{ selector: '.a' }] }, host.DEFAULTS).entries[0].label === '.a');
ok('空 selector 的条目被丢弃', host.normalizeConfig({ entries: [{ label: 'x', selector: '  ' }] }, host.DEFAULTS).entries.length === 0);
ok('继承 id 与 enabled', (function () {
  const c = host.normalizeConfig({ entries: [{ id: 'keep', label: 'L', selector: '.s', enabled: false }] }, host.DEFAULTS);
  return c.entries[0].id === 'keep' && c.entries[0].enabled === false;
})());
ok('legacy css 迁移到 extraCss', host.normalizeConfig({ css: ['.old{}', ''] }, host.DEFAULTS).extraCss.join() === '.old{}');
ok('未知字段被丢弃', Object.keys(host.normalizeConfig({ triggerChar: '#' }, host.DEFAULTS)).join() === 'enabled,entries,extraCss');

const cfgFile = path.join(os.tmpdir(), 'quiet-ui-v2-' + process.pid + '.json');
ok('读不存在的配置不炸', (await host.readConfig(cfgFile)).enabled === true);
await host.writeConfig({ enabled: false, entries: [{ label: 'L', selector: '.s' }], extraCss: ['.x{}'] }, cfgFile);
const round = await host.readConfig(cfgFile);
ok('配置往返一致', round.enabled === false && round.entries.length === 1 && round.extraCss.join() === '.x{}');
fs.rmSync(cfgFile, { force: true });

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
