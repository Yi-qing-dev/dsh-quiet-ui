// @ source behaviour: rows come from config entries; picking releases + clicks + highlights.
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

const CFG = {
  ok: true,
  config: {
    enabled: true,
    entries: [
      { id: 'a', label: '甲控件', selector: '.outer-a', enabled: true },
      { id: 'b', label: '乙控件', selector: '.outer-b', enabled: false },
      { id: 'c', label: '丙控件', selector: '.gone', enabled: true },
    ],
    extraCss: [],
  },
};

function makeTarget() {
  const classes = new Set();
  const inner = { clicks: 0, click() { this.clicks += 1; } };
  const outer = {
    nodeType: 1,
    tagName: 'DIV',
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    click() { inner.clicks += 100 }, // 用 100 区分「点了外层」
    querySelector: (sel) => (sel.indexOf('button') >= 0 ? inner : null),
    getAttribute: () => null,
    contains: () => false,
    closest: () => null,
    hasCls: (c) => classes.has(c),
    inner,
  };
  return outer;
}

const rootAttrs = new Map();
const target = makeTarget();
const present = new Set(['.outer-a']);

const doc = {
  documentElement: { lang: 'zh-CN', hasAttribute: (k) => rootAttrs.has(k), setAttribute: (k, v) => rootAttrs.set(k, v), removeAttribute: (k) => rootAttrs.delete(k) },
  head: { appendChild() {} },
  body: { appendChild() {} },
  createElement: () => ({ setAttribute() {}, remove() {}, textContent: '', style: {}, appendChild() {} }),
  querySelector(sel) {
    if (sel.indexOf('style[') >= 0) return null;
    return present.has(sel) ? target : null;
  },
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
  elementFromPoint: () => null,
};

globalThis.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(CFG) });

let mod = null;
const w = { __ModuleLoader__: { load: (d) => { mod = d.factory(() => { throw new Error('no requires'); }); } } };
new Function('window', 'document', fs.readFileSync(CLIENT, 'utf8'))(w, doc);

const registered = [];
mod.apply({
  effect: (fn) => fn(),
  inject: (list, cb) => {
    if (list.indexOf('inputTriggers') < 0) return;
    cb({ get: (n) => (n === 'inputTriggers' ? { registerSource: (src) => { registered.push(src); return () => {}; } } : undefined), effect: (fn) => fn() });
  },
});

await new Promise((r) => setTimeout(r, 10));

ok('注册了一个 @ 源', registered.length === 1);
const src = registered[0] || {};
ok('触发器是 @', src.trigger === '@');
ok('分组名随语言（中文）', src.name === '隐藏的控件');
ok('排在文件源之前（order<0）', typeof src.order === 'number' && src.order < 0);

const session = { sessionId: 's1' };
const req = (query) => ({ query, position: 'inline', drilled: false });

const rows = await src.candidates(session, req(''));
ok('只列启用且页面上存在的项（+收起行）', rows.length === 2);
ok('第一行来自条目 label', rows[0].name === '甲控件');
ok('第二行是收起', rows[1].name === '收起这些控件');
ok('description 是选择器', rows[0].description === '.outer-a');
ok('按名称过滤', (await src.candidates(session, req('甲'))).length === 2);
ok('过滤也匹配选择器', (await src.candidates(session, req('outer'))).length === 2);
ok('无匹配时不给行', (await src.candidates(session, req('zzz'))).length === 0);

ok('放出前无标记', !rootAttrs.has('data-uit-reveal'));
const outcome = src.onPick({ candidate: rows[0], session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('onPick 返回 handled', outcome === 'handled');
ok('放出后打上标记', rootAttrs.has('data-uit-reveal'));
ok('目标被加高亮类', target.hasCls('uit-target'));
ok('点击落在内层可点元素上', target.inner.clicks === 1);

const collapsed = src.onPick({ candidate: rows[1], session, position: 'inline', via: 'menu', action: 'pick', span: {} });
ok('收起返回 handled', collapsed === 'handled');
ok('收起后标记被清', !rootAttrs.has('data-uit-reveal'));
ok('收起后高亮被清', !target.hasCls('uit-target'));

ok('点不存在的行不崩', src.onPick({ candidate: { name: '不存在' }, session, position: 'inline', via: 'menu', action: 'pick', span: {} }) === 'handled');

console.log('\n' + (fails.length === 0 ? 'ALL PASS (' + pass + ')' : 'FAILED ' + fails.length + '/' + (pass + fails.length)));
process.exit(fails.length === 0 ? 0 : 1);
