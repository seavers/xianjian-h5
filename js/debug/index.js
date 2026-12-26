// 把调试接口接到真实的游戏引擎上，功能区统一从这里引入 game
import { lastMainLoopTime } from '../app.js';
import { setAutoPlay, setBattleResult, start as startBattle } from '../battle/battle.js';
import { currentMagicEffect } from '../battle/battleAnim.js';
import { loadBattleFields, loadEnemyTeam } from '../battle/battleData.js';
import { enemies, field, players } from '../battle/field.js';
import { describeNpc } from '../data/world.js';
import { getTeamCount, inferBattlefield } from '../data/xref.js';
import { refreshRoleFrame, setRolePos } from '../engine/actor.js';
import { equipItem, obtain } from '../engine/command.js';
import { consumeItem } from '../engine/inventory.js';
import { onProbe, setGate } from '../engine/probe.js';
import { Script } from '../engine/script.js';
import { state } from '../engine/state.js';
import { listSaveSlots, loadArchive, restoreSave, saveArchive } from '../esc/archive.js';
import { createSaveData } from '../esc/saveData.js';
import { file_caches } from '../resources/loader.js';
import { caches } from '../resources/pal.js';
import { getEquipPart } from '../rules/roleStats.js';
import { update, updateCount } from '../ui/draw.js';
import { fadeIn, fadeOut } from '../ui/fade.js';
import { createSimulator } from '../sim/simulator.js';
import { timing } from '../utils/timer.js';
import { createGame } from './createGame.js';
import { findLanding, findLandingBeside, inspectTile } from './landing.js';
import { createBrowserStore } from './snapshots.js';

export { CommandError } from './errors.js';
export { MAX_FIGHTS } from './createGame.js';
export { ROLE_FIELDS, getSetupEditor } from './setup.js';
export { SPEEDS } from './commands.js';
export { findSceneEntries, inspectTile } from './landing.js';
export { describeKey, formatChange, formatValue, getEditor, isStoryKey } from './values.js';
export { formatPatchFile, parsePatchFile } from './patcher.js';
export { ANY_ID, describeChange } from './watches.js';

const FIRST_PART_COMMAND = 0x0B; // 穿戴指令里部位从 0x0B 起编号

const getLive = () => ({
  battle: field.running ? { field, players, enemies, magicEffect: currentMagicEffect } : null,
  script: { active: Script.activeThread, queued: Script.nextThreads },
  performance: {
    frameTime: lastMainLoopTime,
    draws: { scene: updateCount[0], screen: updateCount[1] },
    files: Object.keys(file_caches).length,
    images: Object.keys(caches).length
  }
});

// 与菜单里对一名队员使用道具相同：执行使用脚本，成功后才扣除
async function useItemOn(itemId, role) {
  const item = state.items[itemId];
  state.scriptSuccess = true;
  const nextId = await Script.runTriggerScript(item.useScr, role, 'item');
  if (state.scriptSuccess === false) return false;
  item.useScr = nextId;
  consumeItem(itemId);
  return true;
}

function turnLeader(dir) {
  const leader = state.party[0];
  if (!leader) return;
  leader.dir = dir;
  leader.frame = 0;
  refreshRoleFrame(leader);
}

export const game = createGame({
  state,
  getLive,
  onProbe,
  setGate,
  timing,
  // 已经排队的脚本与场景切换下一帧就会执行，也算在内
  isScriptRunning: () => Script.isExec() || Script.nextThreads.length > 0 || state.nextSceneId !== -1,
  startItemScript: (itemId) => Script.startItemScript(itemId),
  useItemOn,
  getEquipPart: (itemId) => getEquipPart(itemId, state),
  equipItem: (role, part, itemId) => equipItem.call(role, part + FIRST_PART_COMMAND, itemId),
  setRolePos,
  turnLeader,
  enterScene: (sceneId) => Script.enterScene(sceneId),
  redraw: () => update(true),
  fadeOut,
  fadeIn,
  obtain,
  listSaveSlots,
  saveArchive,
  loadArchive,
  createSave: () => createSaveData().slice(0),
  restoreSave,
  snapshotStore: createBrowserStore(),
  hasTeam: (teamId) => Number.isInteger(teamId) && teamId >= 0 && teamId < getTeamCount() && loadEnemyTeam(teamId).length > 0,
  battlefieldCount: () => loadBattleFields().length,
  startBattle: (teamId, isBoss) => startBattle(teamId, 0, isBoss ? 0 : 1),
  setAutoPlay,
  setBattleResult,
  simulator: createSimulator(
    () => new Worker(new URL('../sim/worker.js', import.meta.url), { type: 'module' }),
    () => Object.fromEntries(Object.entries(file_caches).map(([name, { buffer, byteOffset, length }]) => [name, buffer.slice(byteOffset, byteOffset + length)]))
  ),
  builtInSaves: 5, // 服务器上自带 1～5 号存档
  findLanding,
  findLandingBeside,
  inferBattlefield,
  describeNpc,
  inspectTile
});
