// 角色与事件物体的基础操作：主角坐标、行走帧、触发脚本。指令、动画和输入层共用
import { loadMgoCount } from '../resources/pal.js';
import { state } from './state.js';

export function calcMap() {
  state.mapX = state.mx * 32 + state.mhalf * 16; // mhalf 则加一半
  state.mapY = state.my * 16 + state.mhalf * 8;

  const leader = state.party[0] || state.roles[0];
  if (leader) {
    leader.x = state.mapX;
    leader.y = state.mapY;
  }
}

export function setRolePos(sx, sy, shalf) {
  state.mx = sx;
  state.my = sy;
  state.mhalf = shalf;
  calcMap();
}

export function getFrameWalkCount(role) {
  return role.frameWalkCount || 0;
}

export function refreshRoleFrame(role) {
  const frameWalkCount = getFrameWalkCount(role);
  
  // 比如开局的送酒，这个酒本身就没有walkCount，直接返回
  if (frameWalkCount <= 0) {
    return;
  }

  let frame = role.frame % frameWalkCount;
  
  switch (role.dir) {
    case 0: // down
      frame += 0 * frameWalkCount;
      break;
    case 1: // left
      frame += 1 * frameWalkCount;
      break;
    case 2: // up
      frame += 2 * frameWalkCount;
      break;
    case 3: // right
      frame += 3 * frameWalkCount;
      break;
  }

  role.frame = frame;
}

// 每个朝向只有三帧时，迈步的次序是站立、左脚、站立、右脚
export const THREE_FRAME_WALK = [0, 1, 0, 2];

// 走一步换一帧。没有分朝向的物件（例如移动的地板）依次播放自己的全部帧
export function refreshWalkFrame(role) {
  const frameWalkCount = getFrameWalkCount(role);
  if (frameWalkCount <= 0) {
    const total = role.mgoId ? loadMgoCount(role.mgoId) : 0;
    if (total > 0) role.frame = (role.frame + 1) % total;
    return;
  }

  role.count = (role.count ?? -1) + 1;
  role.frame = frameWalkCount === 3 ? THREE_FRAME_WALK[role.count % 4] : role.count % frameWalkCount;
  refreshRoleFrame(role);
}

// 走到目的地后收脚站好
export function resetWalkFrame(role) {
  role.count = 0;
  role.frame = 0;
  refreshRoleFrame(role);
}

export function startEventTrig(obj) {
  // 步骤 1：仅设置下一次需要触发的 trigger 脚本信息，在下一 tick 的中央主循环中安全执行
  // 这里只设置触发对象，因为 trigScr 可能在这里之后被修改，参考酒剑仙讨酒脚本39661
  state.nextTriggerScriptObject = obj;
  console.log('开启Npc触发脚本', obj.id, obj.type, obj.mgoId, obj.trigSrc, obj);
}
