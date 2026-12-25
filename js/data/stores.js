// 商店货物表（data.mkf #0），首次使用时载入，之后直接返回
import { state } from '../engine/state.js';
import { loadMkf } from '../resources/loader.js';

const ITEMS_PER_STORE = 9;

export function loadStores() {
  if (state.stores?.length) return state.stores;
  const data = loadMkf('data.mkf', 0);
  if (!data) return [];

  const view = data.toDataView();
  const storeCount = Math.floor(data.length / (ITEMS_PER_STORE * 2));
  state.stores = Array.from({ length: storeCount }, () =>
    Array.from({ length: ITEMS_PER_STORE }, () => view.nextShort()).filter((itemId) => itemId !== 0));
  console.log(`载入商店数据 ${state.stores.length} 个`);
  return state.stores;
}
