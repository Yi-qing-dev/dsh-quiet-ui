// 离线校验 dsh-quiet-ui：host 半（配置校验/落盘）+ client 半（样式拼装/@ 操作台）。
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

// ---------------- client 半：假 DOM ----------------
const rootAttrs = new Map();
const listeners = new Map();
const headChildren = [];

function makeEl(tag) {
  const node = {
    tagName: String(tag).toUpperCase(),
    attrs: new Map(),
    _textContent: '',
    setAttribute(k, v) { node.attrs.set(k, v); },
    getAttribute(k) { return node.attrs.has(k) ? node.attrs.get(k) : null; },
    hasAttribute(k) { return node.attrs.has(k); },
    removeAttribute(k) { node.attrs.delete(k); },
    appendChild(c) { headChildren.push(c); return c; },
    remove() { const i = headChildren.indexOf(node); if (i >= 0) headChildren.splice(i, 1); },
    contains: () => false,
    closest: () => null,
  };
  Object.defineProperty(node, 'textContent', {
    get() { return node._textContent; },
    set(v) { node._textContent = v; },
  });
  return node;
}

const documentElement = {
  hasAttribute: (k) => rootAttrs.has(k),
  setAttribute: (k, v) => rootAttrs.set(k, v),
  removeAttribute: (k) => rootAttrs.delete(k),
};

let present = new Set();

const document = {
  documentElement,
  head: { appendChild: (c) => headChildren.push(c) },
  activeElement: null,
  createElement: makeEl,
  querySelector(sel) {
    if (sel.indexOf('style[data-dsh-ui-tweaks]') >= 0) {
      return headChildren.find((c) => c.attrs.has('data-dsh-ui-tweaks')) || null;
    }
    return present.has(sel) ? makeEl('button') : null;
  },
  addEventListener(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, []);
    listeners.get(evt).push(fn);
  },
  removeEventListener(evt, fn) {
    const arr = listeners.get(evt) || [];
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  },
  firePointerDown(target) {
    (listeners.get('pointerdown') || []).slice().forEach((fn) => fn({ type: 'pointerdown', target }));
  },
};

let plugin = null;
const window = {
  __ModuleLoader__: {
    load(def) {
      if (def.id !== 'dsh-quiet-ui') throw new Error('unexpected module id: ' + def.id);
      plugin = def.factory(function () { throw new Error('no requires expected'); });
    },
  },
};
new Function('window', 'document', fs.readFileSync(CLIENT, 'utf8'))(window, document);

ok('module id 正确且声明 inject 含 slots', plugin && typeof plugin.apply === 'function' && plugin.inject.indexOf('slots') >= 0);
ok('导出 cssOf / widgetRows 供测试', typeof plugin._test.cssOf === 'function' && typeof plugin._test.widgetRows === 'function');
ok('内置 4 个已知控件', plugin._test.WIDGETS.length === 4);

// 样式：总开关与规则拼接
ok('关掉总开关 -> 空样式', plugin._test.cssOf({ enabled: false, css: ['a{}'] }) === '');
ok('多条规则按行拼接', plugin._test.cssOf({ enabled: true, css: ['a{}', 'b{}'] }) === 'a{}\nb{}');
ok('没有规则 -> 空样式', plugin._test.cssOf({ enabled: true, css: [] }) === '');

// 操作台行：只给页面上真实存在的控件，末尾附一行"收起"
const all = plugin._test.widgetRows(() => true);
ok('全存在时给出 4 控件 + 1 收起', all.length === 5 && all[4].label === '收起这些控件');
ok('行的 name 与 label 一致（不产生尾缀别名）', all.every((r) => r.name === r.label));
ok('按存在性过滤（含收起行）', plugin._test.widgetRows((sel) => sel === '.dsh-image-quick-button').length === 2);
ok('全不存在时不给行', plugin._test.widgetRows(() => false).length === 0);
ok('谓词抛异常时当作不存在', plugin._test.widgetRows(() => { throw new Error('x'); }).length === 0);

// apply 不崩（没有 inject/slots 的环境）
let threw = false;
try { plugin.apply({ effect: (fn) => { fn(); } }); } catch (e) { threw = String(e); }
ok('没有 ctx.inject/slots 时不崩', threw === false);

// ---------------- host 半 ----------------
const host = await import(pathToFileURL(HOST).href);
ok('host 导出 apply 且 inject 含 webServer', typeof host.apply === 'function' && Array.isArray(host.inject) && host.inject.includes('webServer'));
ok('默认不藏任何东西（发布版不预置别人的规则）', Array.isArray(host.DEFAULTS.css) && host.DEFAULTS.css.length === 0 && host.DEFAULTS.enabled === true);
ok('配置里没有唤出字符了', Object.keys(host.DEFAULTS).join() === 'enabled,css');

ok('坏输入退回默认', (function () {
  const c = host.normalizeConfig(null, undefined);
  return c.enabled === true && Array.isArray(c.css) && c.css.length === 0;
})());
ok('过滤空规则', host.normalizeConfig({ css: ['  ', 'a{}', ''] }, host.DEFAULTS).css.join() === 'a{}');
ok('保留布尔开关', host.normalizeConfig({ enabled: false }, host.DEFAULTS).enabled === false);
ok('未知字段被丢弃', Object.keys(host.normalizeConfig({ triggerChar: '#' }, host.DEFAULTS)).join() === 'enabled,css');

const cfgFile = path.join(os.tmpdir(), 'quiet-ui-config-' + process.pid + '.json');
ok('读不存在的配置不炸', (await host.readConfig(cfgFile)).enabled === true);
await host.writeConfig({ enabled: false, css: ['x{}'] }, cfgFile);
const round = await host.readConfig(cfgFile);
ok('配置往返一致', round.enabled === false && round.css.join() === 'x{}');
fs.rmSync(cfgFile, { force: true });

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
