// 角色与事件物体的基础操作：主角坐标、行走帧、触发脚本。指令、动画和输入层共用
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

export function refreshWalkFrame(role) {
  const frameWalkCount = getFrameWalkCount(role);

  // 比如开局移动的地板就是 frameWalkCount == 0
  if (frameWalkCount <= 0) {
    if (role.baseFrame) {
      role.count = role.count ?? -1; // 默认为 -1
      role.count++;

      role.frame = role.baseFrame + (role.count % 4);
    }
    return;
  }

  role.count = role.count ?? -1; // 默认为 -1
  role.count++;
  
  if (frameWalkCount == 2) {
    role.frame = 0;
  } else if (frameWalkCount == 2) {
    role.frame = role.count % 2;
  } else if (frameWalkCount == 3) {
    role.frame = [0, 1, 0, 2][role.count % 4];
  } else if (frameWalkCount > 3) {
    role.frame = role.count % frameWalkCount;
  }
  refreshRoleFrame(role);
}

export function startEventTrig(obj) {
  // 步骤 1：仅设置下一次需要触发的 trigger 脚本信息，在下一 tick 的中央主循环中安全执行
  // 这里只设置触发对象，因为 trigScr 可能在这里之后被修改，参考酒剑仙讨酒脚本39661
  state.nextTriggerScriptObject = obj;
  console.log('开启Npc触发脚本', obj.id, obj.type, obj.mgoId, obj.trigSrc, obj);
}
