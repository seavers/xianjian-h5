// 战斗成员当前能做什么。状态（乱、定、眠等）记在角色数据里，体力真气以战场上的为准
import { state } from '../engine/state.js';
import { STATUS, canControl, canCooperate, hasStatus } from '../rules/battleRules.js';

export const getStatus = (player) => state.roles[player.index]?.status;
export const getCondition = (player) => ({ hp: player.hp, maxHp: player.maxHp, status: getStatus(player) });
export const isControllable = (player) => canControl(player.hp, getStatus(player));
export const isHealthy = (player) => canCooperate(getCondition(player));

// 仙术的物品编号换成仙术数据，并记下编号供特效显示名称
export function getMagic(magicId) {
  const magic = state.magics[state.items[magicId]?.roleId];
  if (magic) magic.id = magicId;
  return magic;
}

export const isSilenced = (player) => hasStatus(getStatus(player), STATUS.silence);
export const canCast = (player, magic) => player.mp >= magic.wCostMP && !isSilenced(player);
