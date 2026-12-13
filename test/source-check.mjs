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

function makeDoc() {
  const attrs = new Map();
  const root = {
    hasAttribute: (k) => attrs.has(k),
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  return {
    documentElement: root,
    head: { appendChild() {} },
    createElement: () => ({ setAttribute() {}, getAttribute: () => null, remove() {}, textContent: '' }),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
  };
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
ok('注册了恰好一个源', registered.length === 1);
const src = registered[0] || {};
ok('触发器是 @', src.trigger === '@');
ok('分组名是「技能」', src.name === '技能');
ok('分组排在最前（order<0）', typeof src.order === 'number' && src.order < 0);
ok('实现了 candidates/onPick/warm', typeof src.candidates === 'function' && typeof src.onPick === 'function' && typeof src.warm === 'function');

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
const cold = await freshRegs[0].candidates(session, req('', false));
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
