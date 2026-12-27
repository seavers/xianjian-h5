// 中毒发作：我方脚本在 useScr，敌方脚本在 dropScr。三尸蛊等每次只执行一段，下次从停下的地方继续
import { state } from './state.js';

const NOT_POISON = 99; // 寿葫芦等装备借中毒机制回复体力，等级为 99，不算中毒

export const isRealPoison = (poisonId) => (state.items[poisonId]?.roleId ?? 0) < NOT_POISON;

export async function runPoison(engine, target, type, poisonId) {
  const progress = target.poisonScripts ??= {};
  const scriptId = progress[poisonId] ?? state.items[poisonId]?.[type === 'role' ? 'useScr' : 'dropScr'];
  if (!(scriptId > 0)) return;
  console.log(`[Poison] 毒素 ID ${poisonId} 发作, 脚本 ID ${scriptId}`);
  progress[poisonId] = await engine.runTriggerScript(scriptId, target, type);
  if (!target.poisons.includes(poisonId)) delete progress[poisonId];
}

// 染上一种毒并立即发作一次；已经中了同一种毒则不变
export async function addPoison(engine, target, type, poisonId) {
  target.poisons ??= [];
  if (target.poisons.includes(poisonId)) return;
  target.poisons.push(poisonId);
  delete target.poisonScripts?.[poisonId]; // 从头发作
  await runPoison(engine, target, type, poisonId);
}
