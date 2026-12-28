// 解码结果的缓存：按占用的内存设上限，超出后丢掉最久没用的，玩得再久也不会一直涨。丢掉的下次用到时重新解码
//
// 显存不足或显卡进程重启时，浏览器会清空所有画布并发出 contextlost。缓存里的图片此后都是空白，因此要立即丢掉
const ENTRY_COST = 24 * 1024; // 每一项除像素之外的开销。Chrome 里一个小画布连同绘图环境实测约 24 KB

// 图片按像素算，每个 4 字节；地图、调色板等是普通数组，每个数约占 8 字节
const measure = (value) => ENTRY_COST + (value?.width ? value.width * value.height * 4 : (value?.length ?? 0) * 8);

export function createCache(capacity) {
  const entries = new Map(); // 键 → { value, cost }，最近用过的在后面
  let total = 0;

  function remove(key, entry) {
    if (entries.get(key) !== entry) return;
    entries.delete(key);
    total -= entry.cost;
  }

  return {
    // 取出缓存；没有时用 create 生成。生成不出来（undefined）的也记下，免得每次重画都再试一遍
    get(key, create) {
      let entry = entries.get(key);
      if (entry) {
        entries.delete(key);
      } else {
        const value = create(key);
        const created = { value, cost: measure(value) };
        value?.addEventListener?.('contextlost', () => remove(key, created));
        total += created.cost;
        entry = created;
      }
      entries.set(key, entry);
      for (const [oldKey, oldEntry] of entries) {
        if (total <= capacity || oldKey === key) break;
        remove(oldKey, oldEntry);
      }
      return entry.value;
    },
    values: () => [...entries.values()].map(({ value }) => value),
    getSize: () => ({ count: entries.size, bytes: total })
  };
}
