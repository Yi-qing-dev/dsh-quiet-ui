// 离线校验 @local/dsh-ui-tweaks：client 半（CSS/唤出/@ 菜单候选）+ host 半（技能解析/目录）。
// 不碰真实界面，不依赖任何 DOM 库。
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
const listeners = new Map();
const headChildren = [];
const rootAttrs = new Map();

function el(tag) {
  const node = {
    tagName: String(tag).toUpperCase(),
    isContentEditable: false,
    value: '',
    _textContent: '',
    attrs: new Map(),
    children: [],
    style: {},
    setAttribute(k, v) { node.attrs.set(k, v); },
    getAttribute(k) { return node.attrs.has(k) ? node.attrs.get(k) : null; },
    hasAttribute(k) { return node.attrs.has(k); },
    removeAttribute(k) { node.attrs.delete(k); },
    appendChild(c) { node.children.push(c); return c; },
    remove() { const i = headChildren.indexOf(node); if (i >= 0) headChildren.splice(i, 1); },
  };
  Object.defineProperty(node, 'textContent', {
    get() { return node._textContent; },
    set(v) { node._textContent = v; },
  });
  return node;
}

const documentElement = el('html');
documentElement.attrs = rootAttrs;
documentElement.setAttribute = (k, v) => rootAttrs.set(k, v);
documentElement.hasAttribute = (k) => rootAttrs.has(k);
documentElement.removeAttribute = (k) => rootAttrs.delete(k);

const head = el('head');
head.children = headChildren;

const document = {
  documentElement,
  head,
  activeElement: null,
  createElement: el,
  querySelector(sel) {
    if (sel.indexOf('style[data-dsh-ui-tweaks]') >= 0) {
      return headChildren.find((c) => c.attrs.has('data-dsh-ui-tweaks')) || null;
    }
    return null;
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
};
function fire(evt) {
  (listeners.get(evt) || []).slice().forEach((fn) => fn({ type: evt }));
}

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

ok('module id 正确且暴露 apply/inject', plugin && typeof plugin.apply === 'function' && Array.isArray(plugin.inject));

let dispose = null;
plugin.apply({ effect: (fn) => { dispose = fn(); } });

const style = headChildren[0];
ok('注入了样式表', !!style && style.tagName === 'STYLE');
const css = style ? style.textContent : '';
ok('含 token-saver 永久隐藏规则', css.indexOf('.st-strip{display:none!important}') >= 0);
ok('按钮规则受 data-uit-reveal 门控', css.indexOf(':root:not([data-uit-reveal]) button[aria-label="技能"]') >= 0);

const ta = el('textarea');
ta.value = '';
document.activeElement = ta;
fire('input');
ok('空草稿时按钮保持隐藏', !rootAttrs.has('data-uit-reveal'));
ta.value = '#';
fire('input');
ok('输入 # 后唤出', rootAttrs.has('data-uit-reveal'));
ta.value = '  #技能';
fire('input');
ok('前置空格也认', rootAttrs.has('data-uit-reveal'));
ta.value = '帮我总结';
fire('input');
ok('删掉 # 后收起', !rootAttrs.has('data-uit-reveal'));
ta.value = '正文里有 # 号';
fire('input');
ok('正文中间的 # 不误触发', !rootAttrs.has('data-uit-reveal'));
document.activeElement = null;
fire('focusout');
ok('失焦后收起', !rootAttrs.has('data-uit-reveal'));

// ---- @ 菜单候选（纯函数） ----
const matchSkills = plugin._test && plugin._test.matchSkills;
ok('导出 matchSkills 供测试', typeof matchSkills === 'function');

const sample = [
  { name: 'dsh-maintenance', description: '插件变更后先 reload' },
  { name: 'editorial-layout', description: '报纸排版网格' },
  { name: 'canvas-design', description: '海报与视觉设计' },
];

ok('空查询返回全部', matchSkills(sample, '').length === 3);
ok('按名称过滤', matchSkills(sample, 'editor').map((x) => x.name).join() === 'editorial-layout');
ok('按描述过滤', matchSkills(sample, '排版').map((x) => x.name).join() === 'editorial-layout');
ok('大小写不敏感', matchSkills(sample, 'DSH').length === 1);
ok('无匹配返回空数组', matchSkills(sample, 'zzzz').length === 0);
ok('非数组输入兜底为空', matchSkills(null, 'x').length === 0);
ok('候选只暴露 name/description', Object.keys(matchSkills(sample, '')[0]).sort().join() === 'description,name');
const many = Array.from({ length: 100 }, (_, i) => ({ name: 'skill-' + i }));
ok('结果最多 40 条', matchSkills(many, '').length === 40);

const buildCandidates = plugin._test && plugin._test.buildCandidates;
ok('导出 buildCandidates 供测试', typeof buildCandidates === 'function');
ok('空查询收成一行收纳行', (function () {
  const r = buildCandidates(sample, '', false);
  return r.length === 1 && r[0].drill === true && String(r[0].label).indexOf('3') >= 0;
})());
ok('下钻后给全部', buildCandidates(sample, '技能/', true).length === 3);
ok('下钻后按词过滤', buildCandidates(sample, '技能/editor', true).map((x) => x.name).join() === 'editorial-layout');
ok('直接打字不出收纳行', buildCandidates(sample, 'editor', false).map((x) => x.name).join() === 'editorial-layout');
ok('空列表不给收纳行', buildCandidates([], '', false).length === 0);

if (typeof dispose === 'function') dispose();
ok('销毁后清掉样式表与监听', headChildren.length === 0 && (listeners.get('input') || []).length === 0 && !rootAttrs.has('data-uit-reveal'));

// ---------------- host 半：真文件系统 ----------------
const host = await import(pathToFileURL(HOST).href);
ok('host 导出 apply 且 inject 含 webServer', typeof host.apply === 'function' && Array.isArray(host.inject) && host.inject.includes('webServer'));

const doc = '---\nname: my-skill\ndescription: 做某件事\n---\n\n# 正文';
const parsed = host.parseSkillDoc(doc);
ok('解析 frontmatter 的 name/description', parsed && parsed.name === 'my-skill' && parsed.description === '做某件事');
ok('带引号的值去掉引号', host.parseSkillDoc('---\nname: "quoted"\ndescription: \'单引号\'\n---\n').description === '单引号');
ok('无 frontmatter 返回 null', host.parseSkillDoc('# 只有正文') === null);
ok('缺 name 返回 null', host.parseSkillDoc('---\ndescription: 只有描述\n---\n') === null);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quiet-ui-'));
fs.mkdirSync(path.join(tmp, 'zeta'));
fs.writeFileSync(path.join(tmp, 'zeta', 'SKILL.md'), '---\nname: zeta\ndescription: 最后一个\n---\n');
fs.mkdirSync(path.join(tmp, 'alpha'));
fs.writeFileSync(path.join(tmp, 'alpha', 'SKILL.md'), '---\nname: alpha\ndescription: 第一个\n---\n');
fs.mkdirSync(path.join(tmp, 'broken'));
fs.writeFileSync(path.join(tmp, 'broken', 'SKILL.md'), '没有 frontmatter');
fs.mkdirSync(path.join(tmp, 'noskill'));

const listed = await host.listSkills(tmp);
ok('列出 2 条并按名排序', listed.length === 2 && listed[0].name === 'alpha' && listed[1].name === 'zeta');
ok('跳过坏文件与无 SKILL.md 的目录', listed.every((s) => s.name !== 'broken'));
ok('目录不存在返回空数组', (await host.listSkills(path.join(tmp, 'nope'))).length === 0);

fs.rmSync(tmp, { recursive: true, force: true });

// ---- 配置：校验与落盘 ----
ok('客户端声明 inject 含 slots', plugin.inject.indexOf('slots') >= 0);
ok('normalizeConfig 坏输入退回默认', (function () {
  const c = host.normalizeConfig(null, undefined);
  return c.enabled === true && c.triggerChar === '#' && c.css.length === 3;
})());
ok('normalizeConfig 只取第一个字符', host.normalizeConfig({ triggerChar: '工具' }, host.DEFAULTS).triggerChar === '工');
ok('normalizeConfig 过滤空规则', host.normalizeConfig({ css: ['  ', 'a{}', ''] }, host.DEFAULTS).css.join() === 'a{}');
ok('normalizeConfig 保留布尔开关', host.normalizeConfig({ enabled: false }, host.DEFAULTS).enabled === false);

const cfgFile = path.join(os.tmpdir(), 'quiet-ui-config-' + process.pid + '.json');
ok('读不存在的配置文件不炸', (await host.readConfig(cfgFile)).triggerChar === '#');
await host.writeConfig({ enabled: false, triggerChar: '!', css: ['x{}'] }, cfgFile);
const round = await host.readConfig(cfgFile);
ok('配置往返一致', round.enabled === false && round.triggerChar === '!' && round.css.join() === 'x{}');
fs.rmSync(cfgFile, { force: true });

ok('cssOf 关掉总开关时为空', plugin._test.cssOf({ enabled: false, css: ['a{}'] }) === '');
ok('cssOf 拼接多条规则', plugin._test.cssOf({ enabled: true, css: ['a{}', 'b{}'] }) === 'a{}\nb{}');

// ---- 唤出判定（钉住 / 草稿前缀） ----
const revealOn = plugin._test.revealOn;
ok('导出 revealOn 供测试', typeof revealOn === 'function');
ok('钉住时始终唤出', revealOn(true, '', '#') === true);
ok('草稿以 # 开头时唤出', revealOn(false, '#技能', '#') === true);
ok('前置空格也认', revealOn(false, '   #', '#') === true);
ok('普通草稿不唤出', revealOn(false, '帮我总结', '#') === false);
ok('换过唤出字符后旧字符不生效', revealOn(false, '#x', '!') === false);
ok('换过唤出字符后新字符生效', revealOn(false, '!x', '!') === true);
ok('空唤出字符兜底为 #', revealOn(false, '#x', '') === true);

// ---- 操作台：一行被选中后干什么 ----
const pickPlan = plugin._test.pickPlan;
ok('导出 pickPlan 供测试', typeof pickPlan === 'function');
ok('收起行 -> hide', pickPlan('hide-all').kind === 'hide');
const plan = pickPlan('widget:图像工作台');
ok('控件行 -> 带选择器的 widget 计划', plan.kind === 'widget' && plan.selector === '.dsh-image-quick-button');
ok('未知行 -> none', pickPlan('widget:不存在').kind === 'none');
ok('默认登记了 4 个被隐藏的控件', plugin._test.WIDGETS.length === 4);
ok('每个控件都有 label/selector', plugin._test.WIDGETS.every((w) => w.label && w.selector && w.description));

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
