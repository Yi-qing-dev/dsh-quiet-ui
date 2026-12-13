// @ 源注册形状的离线校验：用假 scope 断言 registerSource 收到了什么。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(HERE, '..', 'client.js');

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fails.push(name); console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

let CURRENT_DOC = null;

function makeDoc() {
  const attrs = new Map();
  const root = {
    hasAttribute: (k) => attrs.has(k),
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  const doc = {
    documentElement: root,
    head: { appendChild() {} },
    createElement: () => ({ setAttribute() {}, getAttribute: () => null, remove() {}, textContent: '' }),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
  };
  CURRENT_DOC = doc;
  return doc;
}

function freshModule() {
  let m = null;
  const w = { __ModuleLoader__: { load: (d) => { m = d.factory(() => { throw new Error('no requires'); }); } } };
  new Function('window', 'document', fs.readFileSync(CLIENT, 'utf8'))(w, makeDoc());
  return m;
}

const mod = freshModule();
ok('factory 返回 apply/inject', mod && typeof mod.apply === 'function' && Array.isArray(mod.inject));

// 1) 正常路径：inject 回调拿到 inputTriggers，注册一个 @ 源
const registered = [];
const appliedDeps = [];
const fakeService = { registerSource: (src) => { registered.push(src); return () => {}; } };
const fakeScope = { get: (n) => (n === 'inputTriggers' ? fakeService : undefined), effect: (fn) => fn() };

mod.apply({ effect: (fn) => fn(), inject: (deps, cb) => { appliedDeps.push(deps.join()); cb(fakeScope); } });

ok('通过 ctx.inject 申请了 inputTriggers', appliedDeps[0] === 'inputTriggers');
ok('注册了两个 @ 源（技能 + 界面）', registered.length === 2);
const src = registered.find((s) => s.name === '技能') || {};
const toggleSrc = registered.find((s) => s.name === '隐藏的控件') || {};
ok('两个源都挂在 @ 上', registered.every((s) => s.trigger === '@'));
ok('技能源排在最前（order<0）', typeof src.order === 'number' && src.order < 0);
ok('操作台源也排在文件源之前', typeof toggleSrc.order === 'number' && toggleSrc.order < 0);
ok('技能源实现了 candidates/onPick/warm', typeof src.candidates === 'function' && typeof src.onPick === 'function' && typeof src.warm === 'function');
ok('操作台源实现了 candidates/onPick', typeof toggleSrc.candidates === 'function' && typeof toggleSrc.onPick === 'function');

// 2) candidates：收纳 → 下钻 → 过滤（fetch 打桩）
globalThis.fetch = () => Promise.resolve({
  ok: true,
  json: () => Promise.resolve({ skills: [
    { name: 'dsh-maintenance', description: '插件维护' },
    { name: 'editorial-layout', description: '报纸排版' },
  ] }),
});
const session = { sessionId: 's1' };
const req = (query, drilled) => ({ query, position: 'inline', drilled: drilled === true });

const collapsed = await src.candidates(session, req(''));
ok('空查询只返回一行收纳行', collapsed.length === 1 && collapsed[0].drill === true && String(collapsed[0].label).indexOf('2') >= 0);
const expandedRows = await src.candidates(session, req('技能/', true));
ok('下钻后展开全部技能', expandedRows.length === 2);
const drilledFilter = await src.candidates(session, req('技能/dsh', true));
ok('展开后继续按词过滤', drilledFilter.length === 1 && drilledFilter[0].name === 'dsh-maintenance');
const one = await src.candidates(session, req('dsh', false));
ok('直接打字也能过滤（无需下钻）', one.length === 1 && one[0].name === 'dsh-maintenance');
const none = await src.candidates(session, req('zzz', false));
ok('无匹配返回空数组', none.length === 0);

// 3) onPick：收纳行下钻、普通行插技能名
const drillPick = src.onPick({ candidate: collapsed[0], session, position: 'inline', via: 'menu', action: 'drill', span: {} });
ok('收纳行 onPick 返回下钻文本 @技能/', drillPick && drillPick.text === '@技能/');
const namePick = src.onPick({ candidate: one[0], session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('普通行 onPick 插入调用 token', namePick && namePick.text === '/dsh-maintenance ');

// 3b) 「隐藏的控件」源：每个被隐藏的控件一行 + 一行收起
const rows = await toggleSrc.candidates(session, req('', false));
ok('操作台列出 4 个控件 + 1 行收起', rows.length === 5);
ok('最后一行是收起', rows[rows.length - 1].name === '收起这些控件');
ok('有图像工作台这一行', rows.some((r) => r.label === '图像工作台'));
ok('name 与 label 一致（不产生尾缀别名）', rows.every((r) => r.name === r.label));

const widgetRow = rows.find((r) => r.label === '图像工作台');
const picked = toggleSrc.onPick({ candidate: widgetRow, session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('点控件行返回 handled（不改草稿）', picked === 'handled');
ok('点控件行会先放出隐藏的控件', CURRENT_DOC.documentElement.hasAttribute('data-uit-reveal'));

const hideRow = rows.find((r) => r.name === '收起这些控件');
toggleSrc.onPick({ candidate: hideRow, session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('点收起后恢复隐藏', !CURRENT_DOC.documentElement.hasAttribute('data-uit-reveal'));

const filtered = await toggleSrc.candidates(session, req('工作台', false));
ok('按名字过滤操作台', filtered.length === 1 && filtered[0].label === '图像工作台');
ok('查询无匹配时不给行', (await toggleSrc.candidates(session, req('zzz', false))).length === 0);

// 4) 接口失败但已有缓存：沿用旧列表（不闪空），不抛错
globalThis.fetch = () => Promise.reject(new Error('network down'));
const stale = await src.candidates(session, req('dsh', false));
ok('接口失败时沿用旧缓存', Array.isArray(stale) && stale.length === 1 && stale[0].name === 'dsh-maintenance');

// 4b) 全新实例 + 接口失败：返回空数组（分组静默消失）
const fresh = freshModule();
const freshRegs = [];
fresh.apply({
  effect: (fn) => fn(),
  inject: (deps, cb) => cb({ get: () => ({ registerSource: (s) => { freshRegs.push(s); return () => {}; } }), effect: (fn) => fn() }),
});
globalThis.fetch = () => Promise.reject(new Error('network down'));
const coldSrc = freshRegs.find((s) => s.name === '技能');
const cold = await coldSrc.candidates(session, req('', false));
ok('无缓存且接口失败时返回空数组', Array.isArray(cold) && cold.length === 0);

// 5) 服务缺失 / 老宿主：都不该抛
let threw = false;
try {
  mod.apply({ effect: (fn) => fn(), inject: (deps, cb) => cb({ get: () => undefined, effect: (fn) => fn() }) });
} catch (e) { threw = String(e); }
ok('inputTriggers 服务缺失时静默跳过', threw === false);

threw = false;
try { mod.apply({ effect: (fn) => fn() }); } catch (e) { threw = String(e); }
ok('没有 ctx.inject 时不崩', threw === false);

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
