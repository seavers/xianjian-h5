// 全局时间倍率：2 表示快一倍。场景、剧情、战斗的等待都经过 sleep，因此一起变快或变慢
export const timing = { speed: 1 };

export function sleep(millisecond) {
  return new Promise(function(resolve) {
    setTimeout(resolve, millisecond / timing.speed);
  });
}
