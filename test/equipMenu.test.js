// 装备菜单测试：穿脱装备时物品总数不变
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers/battleEnv.js';

/** @type {any} */ (document).getElementById = () => ({ style: {} });
const { state } = await import('../js/engine/state.js');
const { ESC } = await import('../js/esc/esc.js');
const { screens } = await import('../js/ui/screenStack.js');
const { Script } = await import('../js/engine/script.js');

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

test('使用列表里也有穿在身上的灵珠；再次打开停在上次的位置', async () => {
  const [HERB, BEAD] = [61, 263]; // 263 风灵珠，既能装备又能使用
  const isForOne = (id) => (state.items[id].flags & 17) === 1; // 能使用，并且要选一个人
  const herbs = Array.from({ length: 150 }, (_, i) => HERB + i).filter(isForOne).slice(0, 4);
  state.party[0].equipments = { 5: BEAD };
  state.ownItems = [...herbs];
  const opened = [];
  const { openItemUseMenu, openEquipComparison } = ESC;
  const { startItemScript } = Script;
  Script.startItemScript = (itemId) => { opened.push(itemId); }; // 灵珠对全体使用，不用选人
  ESC.openItemUseMenu = (itemId) => { opened.push(itemId); };
  ESC.openEquipComparison = (itemId) => { opened.push(itemId); };
  const press = async (...keys) => { for (const key of keys) await screens.onInput(key); };

  ESC.onUseItem();
  await press('down', 'right', 'blank');
  assert.deepEqual(opened, [BEAD]);
  screens.closeAll();
  ESC.onUseItem();
  await press('left', 'blank');
  assert.deepEqual(opened, [BEAD, herbs[3]]);
  screens.closeAll();
  ESC.onEquipItem();
  await press('right', 'blank');
  assert.equal(opened.length, 2, '装备列表里没有它');
  screens.closeAll();
  Object.assign(ESC, { openItemUseMenu, openEquipComparison });
  Script.startItemScript = startItemScript;
});

test('战斗中的道具菜单停在上次的位置，列表变短后退到最后一项，读档后回到第一项', async () => {
  const { UseItemMenu } = await import('../js/ui/useItemMenu.js');
  const { applySaveData, createSaveData } = await import('../js/esc/saveData.js');
  const usable = Array.from({ length: 234 }, (_, i) => 61 + i).filter((id) => state.items[id].flags & 1);
  const openAt = () => { UseItemMenu.open(1); const at = [UseItemMenu.selectedIndex, UseItemMenu.scrollRow]; screens.closeAll(); return at; };

  state.currentMode = 'battle';
  state.ownItems = usable.slice(0, 30);
  UseItemMenu.open(1);
  for (let i = 0; i < 9; i++) UseItemMenu.onInput('down');
  screens.closeAll();
  assert.deepEqual(openAt(), [27, 3]);
  state.ownItems = usable.slice(0, 4);
  assert.deepEqual(openAt(), [3, 0]);

  state.currentMode = 'game';
  applySaveData(createSaveData());
  assert.deepEqual(state.itemCursors, { map: 0, 1: 0, 4: 0 });
});
