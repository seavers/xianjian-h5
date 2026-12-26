// 背包：道具的扣除规则，地图菜单与战斗共用
import { state } from './state.js';

const FLAG_CONSUMING = 8; // 用一次少一个；没有此标志的（如五灵珠、紫金葫芦）可反复使用
const FLAG_SELLABLE = 32;

export function removeOwnItem(itemId) {
  const index = (state.ownItems || []).indexOf(itemId);
  if (index !== -1) state.ownItems.splice(index, 1);
}

// 使用道具后调用：只扣除消耗品
export function consumeItem(itemId) {
  if (state.items[itemId]?.flags & FLAG_CONSUMING) removeOwnItem(itemId);
}

export const isSellable = (itemId) => (state.items[itemId]?.flags & FLAG_SELLABLE) !== 0;
