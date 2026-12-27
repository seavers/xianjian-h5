// 物件小图测试：没有造型的物件也要有图可看
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window ??= /** @type {any} */ (globalThis);
Object.assign(globalThis.window, { React: { createElement() {}, createContext: () => ({}), Component: class {} }, htm: () => null });
const { getNpcPicture } = await import('../dashboard/cards/npcPicture.js');
const { describeNpc } = await import('../js/data/world.js');
const { state } = await import('../js/engine/state.js');

const getPicture = (id) => getNpcPicture(describeNpc(id));

test('有造型的用造型，藏着物品的用物品图标，其余用所在位置的地图', () => {
  assert.match(getPicture(343).key, /^mgo/);
  assert.deepEqual([getPicture(393).title, getPicture(394).title], ['金创药', '行军丹']);
  assert.match(getPicture(342).key, /^map9 /);
  assert.match(getPicture(831).key, /^map/, '鲤鱼没有图标，改用地图');
});

test('每个场景里的物件都有图可取', () => {
  const missing = state.eventObjects.map((_, id) => describeNpc(id)).filter((npc) => npc?.sceneId > 0 && getNpcPicture(npc).key === 'none');
  assert.deepEqual(missing.map(({ id }) => id), []);
});
