// 商店测试：用原版物品数据画出卖出菜单
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers/battleEnv.js';

const { state } = await import('../js/engine/state.js');
const { Shop } = await import('../js/ui/shop.js');
const { Confirm } = await import('../js/ui/confirm.js');

const isThrowable = (id) => (state.items[id].flags & 4) !== 0;
const isSellable = (id) => (state.items[id].flags & 32) !== 0;
const find = (condition) => Array.from({ length: 234 }, (_, i) => 61 + i).find(condition);
const ITEM = {
  herb: find((id) => isSellable(id) && !isThrowable(id) && state.items[id].gold > 1),
  dart: find((id) => isSellable(id) && isThrowable(id)),
  poison: find((id) => !isSellable(id) && isThrowable(id)),
  plot: find((id) => !isSellable(id) && !isThrowable(id))
};

test('卖出菜单只列出可卖出的物品，与能否投掷无关', async () => {
  state.ownItems = [ITEM.herb, ITEM.dart, ITEM.poison, ITEM.plot, ITEM.herb];
  state.money = 0;
  Object.assign(Shop, { isSelling: true, selectedIndex: 0, scrollIndex: 0 });
  Shop.draw();
  assert.deepEqual(Shop.sellableItems, [ITEM.herb, ITEM.dart]);

  const { open } = Confirm;
  Confirm.open = async () => true;
  await Shop.onInput('blank');
  Confirm.open = open;
  assert.deepEqual(state.ownItems, [ITEM.dart, ITEM.poison, ITEM.plot, ITEM.herb], '卖掉一件');
  assert.equal(state.money, Math.floor(state.items[ITEM.herb].gold / 2));
});
