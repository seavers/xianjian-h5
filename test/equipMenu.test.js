// 装备菜单测试：穿脱装备时物品总数不变
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers/battleEnv.js';

/** @type {any} */ (document).getElementById = () => ({ style: {} });
const { state } = await import('../js/engine/state.js');
const { ESC } = await import('../js/esc/esc.js');
const { screens } = await import('../js/ui/screenStack.js');

const HEADBAND = 196; // 头巾，两人都能戴

test('只有一件装备时，一人穿上后另一人穿不了，先脱下来才行', async () => {
  state.party = [state.roles[0], state.roles[1]].map((role) => Object.assign(role, { equipments: {} }));
  state.ownItems = [HEADBAND];
  const worn = () => state.party.map(({ equipments }) => equipments[0] || 0);
  const press = async (...keys) => { for (const key of keys) await screens.onInput(key); };

  ESC.openEquipComparison(HEADBAND);
  await press('blank');
  assert.deepEqual([worn(), state.ownItems], [[HEADBAND, 0], []]);
  await press('down', 'blank');
  assert.deepEqual([worn(), state.ownItems], [[HEADBAND, 0], []], '背包里已经没有了');
  await press('up', 'blank');
  assert.deepEqual([worn(), state.ownItems], [[0, 0], [HEADBAND]], '还能脱下');
  await press('down', 'blank');
  assert.deepEqual([worn(), state.ownItems], [[0, HEADBAND], []]);
  screens.closeAll();
});
