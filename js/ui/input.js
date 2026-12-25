import * as Battle from '../battle/battle.js';
import { state } from '../engine/state.js';
import { Script } from '../engine/script.js';
import { refreshRoleFrame, refreshWalkFrame, setRolePos, startEventTrig } from '../engine/actor.js';
import { canWalk, update } from './draw.js';
import { ESC } from '../esc/esc.js';

import { Talk } from './talk.js';
import { screens } from './screenStack.js';

// 保留空函数以维持兼容性，防止其它模块导入失败
export function registerBlank(callback) {}
export function bind(callback, scope) {}
export function unbind() {}

function convertKeyToInput(keyCode) {
  switch (keyCode) {
    case 38: // 上箭头
    case 73: // I
      return 'up';
    case 40: // 下箭头
    case 75: // K
      return 'down';
    case 37: // 左箭头
    case 74: // J
      return 'left';
    case 39: // 右箭头
    case 76: // L
      return 'right';
    case 32: // 空格
    case 13: // 回车
      return 'blank';
    case 27: // ESC
      return 'ESC';
    default:
      // 字母键 A-Z
      if (keyCode >= 65 && keyCode <= 90) {
        return String.fromCharCode(keyCode).toLowerCase();
      }
      return null;
  }
}

// 按当前交互状态，把键盘按键交给对应的模块
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (ev) => {
    const input = convertKeyToInput(ev.keyCode);
    if (!input) return;

    if (state.uiMode === 'operate' && state.currentMode === 'game') {
      handleGameInput(input, ev);
      return;
    }

    ev.preventDefault();
    if (state.uiMode === 'talk') {
      Talk.onInput(input);
    } else if (state.uiMode === 'menu') {
      screens.onInput(input);
    } else if (state.uiMode === 'operate' && state.currentMode === 'battle') {
      Battle.onInput(input);
    }
    // 其余情况（'block'：动作结算、前置脚本执行等交互未就绪阶段）拦截全部输入
  });
}

function handleGameInput(input, ev) {
  // 步骤 2：如果当前处于硬暂停，丢弃输入
  if (state.isPaused) {
    ev.preventDefault();
    return;
  }

  // 步骤 3：脚本正在运行阻塞中，只允许空格或回车（blank）操作
  if (Script.isExec()) {
    return;
  }

  // 步骤 3.5：如果当前禁用了队伍行走，除了交互外不响应方向键
  if (state.canPartyWalk === false) {
    if (['up', 'down', 'left', 'right'].includes(input)) {
      ev.preventDefault();
      return;
    }
  }

  
  // 步骤 4：常规移动和按键交互分发
  switch (input) {
    // 步骤 1：特殊快捷键激活 ESC 系统模块
    case 'ESC': {
      ev.preventDefault();
      ESC.onMenu();
      break;
    }
    case 's': {
      ev.preventDefault();
      ESC.onStatus();
      break;
    }
    case 'w': {
      ev.preventDefault();
      ESC.onEquipItem();
      break;
    }
    case 'e': {
      ev.preventDefault();
      ESC.onUseItem();
      break;
    }
    case 'f': {
      ev.preventDefault();
      ESC.onMagic();
      break;
    }
    case 'q': {
      ev.preventDefault();
      console.log('系统设置 - 结束游戏选项选中');
      break;
    }
    case 'blank': {
      ev.preventDefault();
      onBlank();
      break;
    }
    case 'left': {
      ev.preventDefault();
      onLeft();
      break;
    }
    case 'right': {
      ev.preventDefault();
      onRight();
      break;
    }
    case 'up': {
      ev.preventDefault();
      onUp();
      break;
    }
    case 'down': {
      ev.preventDefault();
      onDown();
      break;
    }
  }
}

// 触屏：以画面中心为界分成四块，对应四个方向。只响应游戏区域，不影响按钮、链接和旁边的面板
const isGameTouch = (ev) => ev.target.closest('#game-section') && !ev.target.closest('a, button');

function toTapDirection({ clientX, clientY }) {
  const { left, top, width, height } = document.getElementById('canvas-container').getBoundingClientRect();
  const isLeft = clientX < left + width / 2;
  const isTop = clientY < top + height / 2;
  if (isLeft) return isTop ? 'left' : 'down';
  return isTop ? 'up' : 'right';
}

if (typeof document !== 'undefined') {
  document.addEventListener('touchmove', (ev) => {
    if (isGameTouch(ev)) ev.preventDefault();
  }, { passive: false });

  document.addEventListener('touchend', (ev) => {
    if (!isGameTouch(ev)) return;
    ev.preventDefault();

    // 步骤 1：在剧情对话模式期间，点击屏幕任意区域交由 Talk 模块处理
    if (state.uiMode === 'talk') {
      Talk.onInput('blank');
      return;
    }

    // 步骤 2：分发触屏输入
    const input = toTapDirection(ev.changedTouches[0]);
    if (state.uiMode === 'menu') {
      screens.onTap(input);
    } else if (state.uiMode === 'operate' && state.currentMode === 'battle') {
      Battle.onInput(input);
    } else if (state.uiMode === 'operate' && state.currentMode === 'game') {
      handleGameInput(input, ev);
    }
  });
}

export function onLeft() {
  let x = state.mx;
  let y = state.my;
  let half = state.mhalf;

  if (half) {
    half = 0;
  } else {
    x--;
    y--;
    half = 1;
  }
  if (state.party[0]) {
    state.party[0].dir = 1;
  }

  onXY(x, y, half, 1);
}

export function onRight() {
  let x = state.mx;
  let y = state.my;
  let half = state.mhalf;

  if (!half) {
    half = 1;
  } else {
    x++;
    y++;
    half = 0;
  }
  if (state.party[0]) {
    state.party[0].dir = 3;
  }

  onXY(x, y, half, 3);
}

export function onUp() {
  let x = state.mx;
  let y = state.my;
  let half = state.mhalf;

  if (!half) {
    y--;
    half = 1;
  } else {
    x++;
    half = 0;
  }
  if (state.party[0]) {
    state.party[0].dir = 2;
  }

  onXY(x, y, half, 2);
}

export function onDown() {
  let x = state.mx;
  let y = state.my;
  let half = state.mhalf;

  if (!half) {
    x--;
    half = 1;
  } else {
    y++;
    half = 0;
  }
  if (state.party[0]) {
    state.party[0].dir = 0;
  }

  onXY(x, y, half, 0);
}

function onXY(x, y, half, dir) {
  if (state.party[0]) {
    refreshWalkFrame(state.party[0]);
  }

  // 0能走, 1不能走
  if (canWalk(x, y, half) !== 0) {
    return;
  }

  setRolePos(x, y, half);

  const posX = x * 32 + half * 16;
  const posY = y * 16 + half * 8;

  for (let i = state.startEventId + 1; i <= state.endEventId; i++) {
    const o = state.eventObjects[i];
    if (!o || o.state === 0 || o.nouse !== 0) continue;

    const s = Math.abs(o.x - posX) + Math.abs(o.y - posY) * 2;

    switch (o.trigMode) {
      case 4: // 近距离触发，踩机关
      case 5: // 中距离触发，主要是切换场景
      case 6: // 远距离触发
      case 7: // 远距离触发
      case 8: // 最远距离触发
        if (s < (o.trigMode - 4) * 32 + 16) {    
          const leader = state.party[0] || state.roles[0];
          if (leader) {
            adjustDirectionsForTouchTrigger(leader, o);
          }
          startEventTrig(o);
        }
        break;
    }
  }
}

export function onBlank() {
  // 计算主角脚底的像素坐标
  const x = state.mx * 32 + state.mhalf * 16;
  const y = state.my * 16 + state.mhalf * 8;

  // 根据主角朝向计算搜索方向的偏移量
  const leader = state.party[0] || state.roles[0];
  const dir = leader ? leader.dir : 0;
  const xOffset = (dir === 2 || dir === 3) ? 16 : -16;
  const yOffset = (dir === 0 || dir === 3) ? 8 : -8;

  // 生成 13 个搜索检查点：位置 0 为主角脚下，位置 1-12 沿朝向展开为 4 排每排 3 个
  const checkpoints = [{ x, y }];
  let cx = x, cy = y;
  for (let i = 0; i < 4; i++) {
    checkpoints.push({ x: cx + xOffset, y: cy + yOffset });
    checkpoints.push({ x: cx, y: cy + yOffset * 2 });
    checkpoints.push({ x: cx + 2 * xOffset, y: cy });
    cx += xOffset;
    cy += yOffset;
  }

  // 遍历 13 个检查点，由近到远
  for (let i = 0; i < 13; i++) {
    const cp = checkpoints[i];
    // 将检查点像素坐标转换为瓦片坐标
    const dh = (cp.x % 32) ? 1 : 0;
    const dx = Math.floor(cp.x / 32);
    const dy = Math.floor(cp.y / 16);

    for (let j = state.startEventId + 1; j <= state.endEventId; j++) {
      const o = state.eventObjects[j];
      if (!o || o.state === 0 || o.nouse !== 0) continue;

      // 只处理 Search 模式（trigMode 1-3），且检查点索引不超过该模式允许的范围
      if (o.trigMode < 1 || o.trigMode > 3 || o.trigMode * 6 - 4 < i) continue;

      // 将事件对象的像素坐标转换为瓦片坐标，精确匹配
      const eh = (o.x % 32) ? 1 : 0;
      const ex = Math.floor(o.x / 32);
      const ey = Math.floor(o.y / 16);

      if (dx === ex && dy === ey && dh === eh) {
        const leader = state.party[0] || state.roles[0];
        if (leader) {
          adjustDirectionsForSearchTrigger(leader, o);
        }
        startEventTrig(o);
        return;
      }
    }
  }
}

// 按空格与 NPC 交互时，让双方互相面对
function adjustDirectionsForSearchTrigger(leader, npc) {
  // 步骤 1：判断 NPC 是否有可转向的朝向（若其帧数不足或处于特殊动作播放状态，则跳过转向）
  if (!(npc.frameWalkCount * 4 > npc.frame)) {
    return;
  }

  // 步骤 2：使 NPC 面对主角队伍（即设置为主角当前朝向的相反朝向，并将当前帧设为站立帧 0）
  npc.frame = 0;
  npc.dir = (leader.dir + 2) % 4;
  refreshRoleFrame(npc);

  // 步骤 3：使队伍中的所有角色朝向 NPC（即与主角 leader 当前的朝向一致，并重置为站立帧 0）
  for (let i = 0; i < state.party.length; i++) {
    const role = state.party[i];
    if (role) {
      role.dir = leader.dir;
      role.frame = 0;
      refreshRoleFrame(role);
    }
  }

  // 步骤 4：强制刷新屏幕以使朝向变换生效
  update(true);
}

// 走近触发 NPC 时，让 NPC 面向主角
function adjustDirectionsForTouchTrigger(leader, npc) {
  // 步骤 1：如果 NPC 本身没有任何移动朝向帧，则直接跳过朝向调整
  if (!npc.frameWalkCount) {
    return;
  }

  // 步骤 2：重置 NPC 帧为站立状态，并根据玩家与 NPC 的坐标相对偏移方向，调整 NPC 朝向使其面对玩家
  npc.frame = 0;

  const xOffset = leader.x - npc.x;
  const yOffset = leader.y - npc.y;

  if (xOffset > 0) {
    npc.dir = (yOffset > 0) ? 3 : 2; // East (3) or North (2)
  } else {
    npc.dir = (yOffset > 0) ? 0 : 1; // South (0) or West (1)
  }

  refreshRoleFrame(npc);

  // 步骤 3：强制刷新屏幕以使朝向变换生效
  update(true);
}
