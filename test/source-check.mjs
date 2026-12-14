// @ 源注册与"临时放出"行为的离线校验。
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

const rootAttrs = new Map();
const listeners = new Map();
const headChildren = [];
const released = { contains: () => false, closest: () => null };

function makeDoc(present) {
  return {
    documentElement: {
      hasAttribute: (k) => rootAttrs.has(k),
      setAttribute: (k, v) => rootAttrs.set(k, v),
      removeAttribute: (k) => rootAttrs.delete(k),
    },
    head: { appendChild: (c) => headChildren.push(c) },
    activeElement: null,
    createElement: () => ({ setAttribute() {}, getAttribute: () => null, remove() {}, textContent: '' }),
    querySelector(sel) {
      if (sel.indexOf('style[data-dsh-ui-tweaks]') >= 0) return null;
      return present.indexOf(sel) >= 0 ? released : null;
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
}

function firePointerDown(target) {
  (listeners.get('pointerdown') || []).slice().forEach((fn) => fn({ type: 'pointerdown', target }));
}

function boot(present) {
  let mod = null;
  const doc = makeDoc(present);
  const w = { __ModuleLoader__: { load: (d) => { mod = d.factory(() => { throw new Error('no requires'); }); } } };
  new Function('window', 'document', fs.readFileSync(CLIENT, 'utf8'))(w, doc);
  const registered = [];
  const deps = [];
  mod.apply({
    effect: (fn) => fn(),
    inject: (list, cb) => {
      deps.push(list.join());
      cb({ get: (n) => (n === 'inputTriggers' ? { registerSource: (src) => { registered.push(src); return () => {}; } } : undefined), effect: (fn) => fn() });
    },
  });
  return { mod, registered, deps, doc };
}

// 1) 注册形状
const a = boot(['.dsh-ig-pill-root']);
ok('factory 返回 apply/inject', a.mod && typeof a.mod.apply === 'function');
ok('只申请了 inputTriggers', a.deps.length === 1 && a.deps[0] === 'inputTriggers');
ok('只注册一个 @ 源', a.registered.length === 1);
const src = a.registered[0] || {};
ok('触发器是 @', src.trigger === '@');
ok('分组名是「隐藏的控件」', src.name === '隐藏的控件');
ok('排在文件源之前（order<0）', typeof src.order === 'number' && src.order < 0);

// 2) 候选行只含真实存在的控件
const session = { sessionId: 's1' };
const rows = await src.candidates(session, { query: '', position: 'inline', drilled: false });
ok('只给出页面上存在的控件', rows.length === 1 && rows[0].label === '图像模型胶囊');
ok('按名字过滤', (await src.candidates(session, { query: '胶囊', position: 'inline', drilled: false })).length === 1);
ok('无匹配时不给行', (await src.candidates(session, { query: 'zzz', position: 'inline', drilled: false })).length === 0);

// 3) 选中 = 临时放出（不改草稿、不替用户点）
ok('放出前没有标记', !rootAttrs.has('data-uit-reveal'));
const outcome = src.onPick({ candidate: rows[0], session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('onPick 返回 handled（不改草稿）', outcome === 'handled');
ok('放出后页面被打上标记', rootAttrs.has('data-uit-reveal'));
ok('注册了外部点击监听', (listeners.get('pointerdown') || []).length === 1);

// 点外部 -> 收起
firePointerDown({ closest: () => null });
ok('点外部后自动收起', !rootAttrs.has('data-uit-reveal'));
ok('收起后解除监听', (listeners.get('pointerdown') || []).length === 0);

// 点自己和它的浮层 -> 不收起
src.onPick({ candidate: rows[0], session, position: 'inline', via: 'menu', action: 'pick', span: {} });
firePointerDown(released);
ok('点放出控件自己不收起', rootAttrs.has('data-uit-reveal'));
firePointerDown({ closest: (sel) => (sel.indexOf('role="dialog"') >= 0 ? {} : null) });
ok('点它弹出的浮层不收起', rootAttrs.has('data-uit-reveal'));
firePointerDown({ closest: () => null });
ok('再点别处收起', !rootAttrs.has('data-uit-reveal'));

// 4) 不存在的控件：点了也不放出
const b = boot([]);
const emptySrc = b.registered[0];
b.mod.apply({ effect: (fn) => fn(), inject: (list, cb) => cb({ get: () => undefined, effect: (fn) => fn() }) });
ok('控件不存在时不给行', (await emptySrc.candidates(session, { query: '', position: 'inline', drilled: false })).length === 0);
const kept = emptySrc.onPick({ candidate: { name: '图像模型胶囊' }, session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('点不存在的控件也不崩', kept === 'handled');

// 5) 服务缺失不崩
let threw = false;
try { b.mod.apply({ effect: (fn) => fn() }); } catch (e) { threw = String(e); }
ok('没有 ctx.inject 时不崩', threw === false);

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
