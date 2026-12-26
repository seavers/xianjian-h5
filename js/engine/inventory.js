// 背包：道具的扣除规则，地图菜单与战斗共用
import { state } from './state.js';

const FLAG_USABLE = 1;
const FLAG_CONSUMING = 8; // 用一次少一个；没有此标志的（如五灵珠、紫金葫芦）可反复使用
const FLAG_SELLABLE = 32;

const isConsuming = (itemId) => (state.items[itemId]?.flags & FLAG_CONSUMING) !== 0;

export const MAX_OWN_COUNT = 99;

const countInBag = (itemId) => state.ownItems.filter((id) => id === itemId).length;
export const isBagFull = (itemId) => countInBag(itemId) >= MAX_OWN_COUNT;

// 放进背包，同一种最多 99 件，超出的丢弃
export function addOwnItem(itemId, amount = 1) {
  const added = Math.min(amount, MAX_OWN_COUNT - countInBag(itemId));
  for (let i = 0; i < added; i++) state.ownItems.push(itemId);
}

export function removeOwnItem(itemId) {
  const index = (state.ownItems || []).indexOf(itemId);
  if (index !== -1) state.ownItems.splice(index, 1);
}

const getPartyRoles = () => state.party.map(({ index }) => state.roles[index]);

// 拥有的数量，包括队员穿在身上的
export const countOwnItem = (itemId) => [...state.ownItems, ...getPartyRoles().flatMap(({ equipments }) => Object.values(equipments ?? {}))]
  .filter((id) => id === itemId).length;

// 交出若干件：先从背包里拿，不够再从队员身上脱
export function giveAway(itemId, amount) {
  for (let i = 0; i < amount; i++) {
    if (state.ownItems.includes(itemId)) {
      removeOwnItem(itemId);
      continue;
    }
    const wearer = getPartyRoles().find(({ equipments }) => Object.values(equipments ?? {}).includes(itemId));
    if (!wearer) return;
    const [part] = Object.entries(wearer.equipments).find(([, id]) => id === itemId);
    wearer.equipments[part] = 0;
  }
}

// 把物品归并成菜单里的格子：uniqueItems 为出现过的编号，itemCounts 为各自的数量
export function groupItems(itemIds) {
  const itemCounts = {};
  for (const id of itemIds) itemCounts[id] = (itemCounts[id] ?? 0) + 1;
  return { uniqueItems: [...new Set(itemIds)], itemCounts };
}

// 上次停留的位置，列表变短后改为最后一项
export const clampCursor = (index, length) => Math.max(0, Math.min(index, length - 1));

// 穿在身上、又能像道具一样使用的，例如圣灵珠与五灵珠
export const getWornUsableItems = () => getPartyRoles().flatMap(({ equipments }) => Object.values(equipments ?? {}))
  .filter((itemId) => state.items[itemId]?.flags & FLAG_USABLE);

// 使用道具后调用：只扣除消耗品
export function consumeItem(itemId) {
  if (isConsuming(itemId)) removeOwnItem(itemId);
}

// 执行这些战斗指令会用掉的物品；投出去的总会用掉
export const getReservedItems = (actions) => actions
  .filter((action) => action?.type === 'throwItem' || (action?.type === 'useItem' && isConsuming(action.itemId)))
  .map(({ itemId }) => itemId);

// 背包里除去 reservedItems 之后剩下的
export function getAvailableItems(reservedItems = []) {
  const available = [...(state.ownItems || [])];
  for (const itemId of reservedItems) {
    const index = available.indexOf(itemId);
    if (index !== -1) available.splice(index, 1);
  }
  return available;
}

export const isSellable = (itemId) => (state.items[itemId]?.flags & FLAG_SELLABLE) !== 0;
