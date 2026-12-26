// 反向引用、场景通路、物件称呼与搜索测试：与原版数据里已知的事实核对
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { searchObjects } = await import('../js/data/search.js');
const { describeUse } = await import('../dashboard/purpose.js');
const { getStoreName } = await import('../js/data/stores.js');
const { describePurpose, getFacts, getIncomingJumps, getOwners, getUsers, getXrefVersion, inferBattlefield, listEntrances, listExits, onXrefReset, resetXref } = await import('../js/data/xref.js');

test('十里香：三处脚本送出，商店 #18 出售，能从敌人 #400 偷到', () => {
  const obtained = getUsers('item', 91).filter(({ scriptId }) => state.scripts[scriptId].code === 0x1F).map(({ scriptId }) => scriptId);
  assert.deepEqual(obtained, [2034, 2997, 6350]);
  const facts = getFacts('item', 91).map(({ kind, id }) => `${kind}${id}`);
  assert.ok(facts.includes('store18') && facts.includes('enemy400'));
});

test('一开始就有的仙术与装备列为来源，不受角色现状影响', () => {
  const original = state.roles[0].magics;
  state.roles[0].magics = [];
  resetXref();
  const rolesOf = (kind, id, label) => getFacts(kind, id).filter((fact) => fact.label === label).map(({ id: role }) => role);
  assert.deepEqual(rolesOf('magic', 296, '谁一开始就会'), [0]); // 气疗术
  assert.deepEqual(rolesOf('magic', 297, '谁一开始就会'), [1]); // 观音咒
  assert.deepEqual(rolesOf('item', 166, '谁一开始就穿戴'), [0]); // 木剑
  state.roles[0].magics = original;
});

test('灵葫炼丹的产物不当作商店出售', () => {
  const [fact] = getFacts('item', 72).filter(({ kind, id }) => kind === 'store' && id === 0); // 舍利子
  assert.equal(fact.label, '怎样炼成');
  assert.equal(getStoreName(0), '灵葫炼丹');
  assert.ok(getUsers('store', 0).every(({ scriptId }) => state.scripts[scriptId].code === 0x34) && getUsers('store', 0).length > 0);
});

test('敌队 #3 由脚本 #40155 触发，它属于四个物件', () => {
  assert.ok(getUsers('team', 3).some(({ scriptId }) => scriptId === 40155));
  assert.deepEqual(getOwners(40155).map(({ id }) => id).sort((a, b) => a - b), [160, 646, 1268, 4597]);
});

test('成批改状态的指令：首尾与中间的物件都查得到它，范围外的查不到', () => {
  const { id, param1, param2 } = state.scripts[32791]; // 物件 #3877 到 #3882
  assert.deepEqual([param1, param2], [3877, 3882]);
  const isListed = (npcId) => getUsers('npc', npcId).filter(({ scriptId }) => scriptId === id).length;
  assert.deepEqual([3876, 3877, 3878, 3881, 3882, 3883].map(isListed), [0, 1, 1, 1, 1, 0]);
});

test('跳转来源与跳转目标对得上', () => {
  assert.ok(getIncomingJumps(42244).some(({ scriptId }) => scriptId === 42234));
});

test('出口与入口互相对应', () => {
  const exits = listExits(3);
  assert.ok(exits.some(({ sceneId }) => sceneId === 4));
  const entrance = listEntrances(4).find(({ sceneId }) => sceneId === 3);
  assert.ok(exits.some(({ scriptId }) => scriptId === entrance.scriptId));
  assert.ok(entrance.landing);
});

test('战斗背景：自己设定的用自己的，没有设定的沿用来路上最近的', () => {
  assert.deepEqual(inferBattlefield(68, 3), { id: 6, sceneId: 68 });
  assert.deepEqual(inferBattlefield(288, 68), { id: 16, sceneId: 279 });
  assert.equal(inferBattlefield(288, 279), null); // 从隔壁走过去，本来就沿用现在的
});

test('物件的称呼取自对白', () => {
  assert.equal(describePurpose(83).speaker, '丁大伯');
  assert.equal(describePurpose(10).speaker, '李大娘');
});

test('物件做什么用：商店、金钱、移动队伍、台词都写得出来', () => {
  assert.deepEqual(describePurpose(2321).stores, [20]);
  assert.ok(describeUse(2321).effects.includes('买东西：商店 #20'));
  assert.deepEqual(describeUse(1915), { speaker: '', effects: [`买东西：商店 #${describePurpose(1915).stores[0]}`] });
  assert.match(describeUse(42).effects[0], /^得到 \d+ 文/);
  assert.deepEqual(describeUse(3103).effects, ['带队伍移动']);
  assert.deepEqual(describeUse(993).effects, ['改变物件 #987 等 2 个']);
  assert.match(describeUse(237).effects[0], /^“.+”$/);
});

test('能触发的物件都说得出用途', () => {
  const blank = state.eventObjects.map((_, id) => id).slice(1).filter((id) => {
    const { trigScr, trigMode, mgoId } = state.eventObjects[id];
    const { speaker, effects } = describeUse(id);
    return trigScr > 0 && (mgoId > 0 || trigMode > 0) && !speaker && effects.length === 0;
  });
  assert.deepEqual(blank, []);
});

test('数据表被修改后重建索引并通知', () => {
  const version = getXrefVersion();
  let calls = 0;
  const stop = onXrefReset(() => calls++);
  resetXref();
  stop();
  resetXref();
  assert.equal(calls, 1);
  assert.equal(getXrefVersion(), version + 2);
  assert.ok(getUsers('item', 91).length > 0);
});

const kindsOf = (groups) => groups.map(({ kind }) => kind);
const first = (groups, kind) => groups.find((group) => group.kind === kind)?.results[0];

test('搜索名字：完全相同的排在前面', () => {
  assert.equal(first(searchObjects('十里香'), 'item').id, 91);
  assert.equal(first(searchObjects('灯笼'), 'enemy').id, 399);
  assert.equal(first(searchObjects('木剑'), 'item').id, 166);
  assert.equal(first(searchObjects('丁大伯'), 'npc').id, 83);
});

test('搜索编号：带不带 # 都可以，列出各种类里的同号对象', () => {
  assert.deepEqual(kindsOf(searchObjects('#40155')), ['script']);
  const groups = searchObjects('91');
  assert.equal(first(groups, 'item').name, '十里香');
  assert.ok(kindsOf(groups).includes('scene') && kindsOf(groups).includes('npc'));
  assert.deepEqual(searchObjects('99999'), []);
});

test('搜索台词：指向说这句话的指令', () => {
  const found = first(searchObjects('挂著灯笼'), 'message');
  assert.equal(state.scripts[found.id].code, 0xFFFF);
  assert.match(found.name, /挂著灯笼/);
  assert.equal(found.sceneId, 84);
});

test('搜索空白、查不到的内容与限定种类', () => {
  assert.deepEqual(searchObjects('  '), []);
  assert.deepEqual(searchObjects('不存在的东西'), []);
  assert.deepEqual(kindsOf(searchObjects('灯笼', { kinds: ['enemy'] })), ['enemy']);
  assert.equal(searchObjects('客栈', { getSceneName: (id) => (id === 3 ? '客栈大堂' : ''), kinds: ['scene'] })[0].results[0].id, 3);
});
