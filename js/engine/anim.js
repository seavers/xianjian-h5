import { refreshWalkFrame, resetWalkFrame } from './actor.js';
import { standParty } from './party.js';
import { state } from './state.js';

export function calcNpcDir(o, x, y) {
  // 某些NPC原地出现时没有方向偏移，不作处理
  if (x !== o.x || y !== o.y) {
    if (y < o.y) o.dir = x < o.x ? 1 : 2;
    else o.dir = x < o.x ? 0 : 3;
  }
  refreshWalkFrame(o);
}

export const Npc = {
  anim(o, x, y, half, speed, isOddEvenAlg) {
    const zx = x * 32 + half * 16;
    const zy = y * 16 + half * 8;

    // npcWalk增加奇偶帧逻辑，参考巫后在地牢中的运动，NPC4272
    if(isOddEvenAlg) {
      o.walkCount = o.walkCount || 0;
      if(o.walkCount++ % 2 == 1) {
        return Math.abs(zy - o.y);
      }
    }

    // 计算移动时的朝向，并更新步态动画帧
    calcNpcDir(o, zx, zy);

    const cx = o.x;
    const cy = o.y;
    const dx = zx - cx;
    const dy = zy - cy;
    const absDy = Math.abs(dy);

    if (absDy > speed) {
      o.x = cx + Math.sign(dx) * speed * 2;
      o.y = cy + Math.sign(dy) * speed;
      return absDy - speed; // 未到站，返回剩余像素距离（非 0）以安全挂起指令
    } else {
      o.x = zx;
      o.y = zy;
      resetWalkFrame(o);
      return 0; // 已到站，返回 0 结束当前移动指令
    }
  },

  animTeam(o, x, y, half, speed, isStand) {
    const cx = o.x;
    const cy = o.y;
    const zx = x * 32 + half * 16;
    const zy = y * 16 + half * 8;

    const dx = zx - cx;
    const dy = zy - cy;
    const absDy = Math.abs(dy);

    // 1. 计算移动时的朝向，并更新步态动画帧
    if (!isStand) {
      calcNpcDir(o, zx, zy);
    }

    if (absDy > speed) {
      const nx = cx + Math.sign(dx) * speed * 2;
      const ny = cy + Math.sign(dy) * speed;

      const leader = state.party[0] || state.roles[0];
      // 不是主角，只移动位置
      if (leader !== o) {
        o.x = nx;
        o.y = ny;
        return absDy - speed;
      }
      
      // 同步移动主角（Role 0）的坐标与相机偏移坐标
      if (leader) {
        leader.x = nx;
        leader.y = ny;
      }
      state.mapX = nx;
      state.mapY = ny;

      // 同步估算当前的瓦片坐标以保持逻辑状态一致
      state.mx = Math.floor(nx / 32);
      state.my = Math.floor(ny / 16);
      state.mhalf = Math.round((nx - state.mx * 32) / 16);

      return absDy - speed; // 未到站，返回剩余像素距离（非 0）以安全挂起指令
    } else {
      // 3. 移动结束，修正误差并准确对齐到目标像素与瓦片位置
      const leader = state.party[0] || state.roles[0];
      if (leader) {
        leader.x = zx;
        leader.y = zy;
      }
      state.mapX = zx;
      state.mapY = zy;

      if (o !== leader) {
        o.x = zx;
        o.y = zy;
      }

      state.mx = x;
      state.my = y;
      state.mhalf = half;
      if (!isStand) {
        resetWalkFrame(o);
        standParty();
      }

      return 0; // 已到站，返回 0 结束当前移动指令
    }
  },
};
