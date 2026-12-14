// @ 源注册与"放出 + 自动点击 + 高亮"行为的离线校验。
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
const headChildren = [];

function makeTarget() {
  const classes = new Set();
  return {
    clicks: 0,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    click() { this.clicks += 1; },
    contains: () => false,
    closest: () => null,
  };
}

function boot(present) {
  const target = makeTarget();
  const doc = {
    documentElement: {
      hasAttribute: (k) => rootAttrs.has(k),
      setAttribute: (k, v) => rootAttrs.set(k, v),
      removeAttribute: (k) => rootAttrs.delete(k),
    },
    head: { appendChild: (c) => headChildren.push(c) },
    activeElement: null,
    createElement: () => ({ setAttribute() {}, getAttribute: () => null, remove() {}, textContent: '' }),
    querySelector(sel) {
      if (sel.indexOf('style[data-dsh-ui-tweaks') >= 0) return null;
      return present.indexOf(sel) >= 0 ? target : null;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  let mod = null;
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
  return { mod, registered, deps, target };
}

const session = { sessionId: 's1' };
const req = (query) => ({ query, position: 'inline', drilled: false });

// 1) 注册形状
const a = boot(['.dsh-ig-pill-root button']);
ok('factory 返回 apply/inject', a.mod && typeof a.mod.apply === 'function');
ok('只申请了 inputTriggers', a.deps.length === 1 && a.deps[0] === 'inputTriggers');
ok('只注册一个 @ 源', a.registered.length === 1);
const src = a.registered[0] || {};
ok('触发器是 @', src.trigger === '@');
ok('分组名是「隐藏的控件」', src.name === '隐藏的控件');
ok('排在文件源之前（order<0）', typeof src.order === 'number' && src.order < 0);

// 2) 候选行：存在的控件 + 一行收起
const rows = await src.candidates(session, req(''));
ok('只有 1 个控件存在时给出 2 行（含收起）', rows.length === 2);
ok('最后一行是收起', rows[rows.length - 1].label === '收起这些控件');
ok('name 与 label 一致（无尾缀别名）', rows.every((r) => r.name === r.label));

// 3) 选中控件 = 放出全部 + 高亮 + 自动点一次
ok('放出前没有标记', !rootAttrs.has('data-uit-reveal'));
const outcome = src.onPick({ candidate: rows[0], session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('onPick 返回 handled（不改草稿）', outcome === 'handled');
ok('放出后被放出标记打上', rootAttrs.has('data-uit-reveal'));
ok('选中的控件被加了高亮类', a.target.classList.contains('uit-target'));
ok('选中后自动点了一次', a.target.clicks === 1);

// 4) 再选另一个控件：不重复叠加，只是换目标
const b = boot(['.dsh-ig-pill-root button', '.dsh-image-quick-button']);
const srcB = b.registered[0];
const rowsB = await srcB.candidates(session, req(''));
ok('两个控件存在时给出 3 行', rowsB.length === 3);
srcB.onPick({ candidate: rowsB.find((r) => r.label === '图像工作台'), session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('换目标时也被点了一次', b.target.clicks === 1);

// 5) 收起行：清标记与高亮
const hideRow = rowsB.find((r) => r.label === '收起这些控件');
srcB.onPick({ candidate: hideRow, session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('点收起后标记被清', !rootAttrs.has('data-uit-reveal'));
ok('点收起后高亮类被清', !b.target.classList.contains('uit-target'));

// 6) 过滤与边界
ok('按名字过滤', (await srcB.candidates(session, req('工作台'))).length === 1);
ok('无匹配时不给行', (await srcB.candidates(session, req('zzz'))).length === 0);
const c = boot([]);
ok('一个控件都不存在时整组不出行', (await c.registered[0].candidates(session, req(''))).length === 0);
const kept = c.registered[0].onPick({ candidate: { name: '图像模型胶囊' }, session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('点不存在的控件也不崩', kept === 'handled');

// 7) 服务缺失不崩
let threw = false;
try { c.mod.apply({ effect: (fn) => fn() }); } catch (e) { threw = String(e); }
ok('没有 ctx.inject 时不崩', threw === false);

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
