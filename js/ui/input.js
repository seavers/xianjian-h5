import * as Battle from '../battle/battle.js';
import { emit } from '../engine/probe.js';
import { state } from '../engine/state.js';
import { Script } from '../engine/script.js';
import { refreshRoleFrame, startEventTrig } from '../engine/actor.js';
import { getSearchPoints, getSearchReach } from '../engine/walk.js';
import { update } from './draw.js';
import { heldDirection } from './heldDirection.js';
import { ESC } from '../esc/esc.js';

import { Talk } from './talk.js';
import { screens } from './screenStack.js';
import { initTouchPad } from './touchPad.js';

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

// 正在页面的输入框里打字，按键与游戏无关
const isTyping = (ev) => /** @type {Element} */ (ev.target).closest?.('input, textarea, select') != null;

// 按当前交互状态，把按键交给对应的模块；ev 为触发它的键盘或点击事件
function dispatchInput(input, ev) {
  // 处理完再报告。在商店里确认买下东西等，要等几个 Promise 依次完成，因此排到它们之后
  setTimeout(() => emit('input', { input }));

  if (state.uiMode === 'operate' && state.currentMode === 'game') {
    if (DIRECTIONS.includes(input)) {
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
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (ev) => {
    if (isTyping(ev)) return;
    const input = convertKeyToInput(ev.keyCode);
    if (!input) return;

    // 按住 Cmd 等组合键时，系统不会通知方向键已松开，不能登记
    if (DIRECTIONS.includes(input) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      heldDirection.press(input, !ev.repeat && canControlParty());
    }
    dispatchInput(input, ev);
  });

  // 触屏没有键盘，确认与取消由页面上的按钮代替。左手按着方向盘时，浏览器不会给右手的点按发 click，所以用 pointerdown
  document.addEventListener('pointerdown', (ev) => {
    const key = /** @type {Element} */ (ev.target).closest?.('[data-input]');
    if (key) dispatchInput(key.getAttribute('data-input'), ev);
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
      ESC.onQuit();
      break;
    }
    case 'blank': {
      ev.preventDefault();
      onBlank();
      break;
    }
  }
}

let touchPad = null; // 页面提供的方向盘，非触屏设备上是隐藏的
const isPadShown = () => touchPad !== null && touchPad.getClientRects().length > 0;

export function connectTouchPad(pad) {
  touchPad = pad;
  initTouchPad(pad, {
    // 在场景里（包括对话时）为斜向，与主角实际走的方向一致
    isDiagonal: () => state.currentMode === 'game' && state.uiMode !== 'menu',
    onChange(direction, ev) {
      heldDirection.releaseAll();
      if (!direction) return;
      heldDirection.press(direction, canControlParty());
      dispatchInput(direction, ev);
    },
    onRepeat: dispatchInput
  });
}

// 触摸画面：对话时点任意处继续。页面上没有方向盘时，还以画面中心为界分成四块，对应四个方向
const isOnGame = (ev) => ev.target.closest('#game-section') && !ev.target.closest('a, button');
const isGameTouch = (ev) => isOnGame(ev) && !ev.target.closest('#touch-pad');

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
  // 拦下默认动作，长按才不会选中文字、弹出系统菜单；按钮和链接不拦，否则点不动
  document.addEventListener('touchstart', (ev) => {
    if (isOnGame(ev) && ev.cancelable) ev.preventDefault();
    if (!isGameTouch(ev)) return;
    isTouchWalking = !isPadShown() && canControlParty();
    if (isTouchWalking) walkByTouch(ev.changedTouches[0]);
  }, { passive: false });

  // 长按按钮和链接也会弹出系统菜单；鼠标右键照常
  document.addEventListener('contextmenu', (ev) => {
    const isTouch = /** @type {PointerEvent} */ (ev).pointerType === 'touch';
    if (isTouch && /** @type {Element} */ (ev.target).closest('#game-section')) ev.preventDefault();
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

    // 步骤 2：分发触屏输入；有方向盘时，点画面不再换算成方向
    const input = isPadShown() ? null : toTapDirection(ev.changedTouches[0]);
    if (state.uiMode === 'menu') {
      screens.onTap(input);
    } else if (input && state.uiMode === 'operate' && state.currentMode === 'battle') {
      Battle.onInput(input);
    }
  });
}

export function onBlank() {
  // 计算主角脚底的像素坐标
  const x = state.mx * 32 + state.mhalf * 16;
  const y = state.my * 16 + state.mhalf * 8;

  const leader = state.party[0] || state.roles[0];
  const checkpoints = getSearchPoints(x, y, leader ? leader.dir : 0);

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
      if (o.trigMode < 1 || o.trigMode > 3 || getSearchReach(o.trigMode) < i) continue;

      // 将事件对象的像素坐标转换为瓦片坐标，精确匹配
      const eh = (o.x % 32) ? 1 : 0;
      const ex = Math.floor(o.x / 32);
      const ey = Math.floor(o.y / 16);

      if (dx === ex && dy === ey && dh === eh) {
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
