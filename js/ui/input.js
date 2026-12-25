import * as Battle from '../battle/battle.js';
import { state } from '../engine/state.js';
import { Script } from '../engine/script.js';
import { refreshRoleFrame, startEventTrig } from '../engine/actor.js';
import { update } from './draw.js';
import { heldDirection } from './heldDirection.js';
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

const DIRECTIONS = ['up', 'down', 'left', 'right'];

// 玩家此刻能否控制主角行走
const canControlParty = () => state.uiMode === 'operate' && state.currentMode === 'game' && !state.isPaused && !Script.isExec();

// 按当前交互状态，把键盘按键交给对应的模块
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (ev) => {
    const input = convertKeyToInput(ev.keyCode);
    if (!input) return;

    const isDirection = DIRECTIONS.includes(input);
    // 按住 Cmd 等组合键时，系统不会通知方向键已松开，不能登记
    if (isDirection && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      heldDirection.press(input, !ev.repeat && canControlParty());
    }

    if (state.uiMode === 'operate' && state.currentMode === 'game') {
      if (isDirection) {
        ev.preventDefault();
        return;
      }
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

  document.addEventListener('keyup', (ev) => {
    const input = convertKeyToInput(ev.keyCode);
    if (input) heldDirection.release(input);
  });

  // 切走窗口后收不到松开按键的通知，回来时不能还在走
  window.addEventListener('blur', () => heldDirection.releaseAll());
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

  // 步骤 4：按键交互分发；方向键见 heldDirection，由主循环推进行走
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

let isTouchWalking = false; // 本次触摸是在控制行走，松手时不再当作点击

function walkByTouch(touch) {
  heldDirection.releaseAll();
  heldDirection.press(toTapDirection(touch), true);
}

if (typeof document !== 'undefined') {
  document.addEventListener('touchstart', (ev) => {
    isTouchWalking = isGameTouch(ev) && canControlParty();
    if (isTouchWalking) walkByTouch(ev.changedTouches[0]);
  });

  // 按住不放持续行走，手指移到另一块就换方向
  document.addEventListener('touchmove', (ev) => {
    if (!isGameTouch(ev)) return;
    ev.preventDefault();
    if (isTouchWalking) walkByTouch(ev.changedTouches[0]);
  }, { passive: false });

  document.addEventListener('touchcancel', () => {
    isTouchWalking = false;
    heldDirection.releaseAll();
  });

  document.addEventListener('touchend', (ev) => {
    if (!isGameTouch(ev)) return;
    ev.preventDefault();

    if (isTouchWalking) {
      isTouchWalking = false;
      heldDirection.release(toTapDirection(ev.changedTouches[0]));
      return;
    }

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
    }
  });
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
      if (!o || o.state <= 0 || o.nouse !== 0) continue;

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
