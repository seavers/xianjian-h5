import { state } from '../engine/state.js';
import { Script } from '../engine/script.js';
import { loadMsg, loadWord, loadPic, loadRgm } from '../resources/pal.js';
import { sleep, timing } from '../utils/timer.js';
import { UI } from './panel.js';

export let isTalking = false;

let previousMode = 'operate';

const WORD_OBTAIN = 42; // 词条“炼出”
const COLOR_ITEM = 0xFFFF00;

function enterTalkMode() {
  isTalking = true;
  if (state.uiMode !== 'talk') {
    previousMode = state.uiMode;
    state.uiMode = 'talk';
  }
}



// 模块级对话坐标与状态管理
let talkUp = null;    // tx
let talkDown = null;

let tips = false;
let message = false;
let tx = 0;
let ty = 0;

let talkPosition = 'up';
let isSelfClosing = false; // 刚显示的一句以 ~ 结尾：停顿片刻后自动接下去，不等按键
const MESSAGE_TIME = 1400; // 中间的小窗口最多显示多久
let color = null;

// 向下闪烁箭头动画坐标与时间状态管理
let arrowX = 0;
let arrowY = 0;
let lastArrowTickTime = 0;
let currentArrowIcon = 67;


let talkPromiseResolve = null;

let skipTyping = false;
let typingResolve = null;
let typingTimer = null;

export function registerTalkResolve(resolve) {
  talkPromiseResolve = resolve;
}


async function showUp(pRgmId) {
  // 如果当前正在对话且有正文，切换位置前必须先让玩家按键确认
  if (talkUp) {
    await waitReader();
    resetTalk();
    talkUp = null;
  }

  enterTalkMode();
  talkPosition = 'up';

  talkUp = pRgmId ? {
    titleX: 80, 
    titleY: 8,
    tx: 96,
    ty: 26
  } : {
    titleX: 12, 
    titleY: 8,
    tx: 44,
    ty: 26
  };

  talkUp.line = 0;

  talkUp.rgmId = pRgmId;
  talkUp.rgm = pRgmId && loadRgm(pRgmId);

  talkUp.rgmX = 8;
  talkUp.rgmY = 8;
}

async function showDown(pRgmId) {
  // 同理，如果切换位置时有残留对话，需等待玩家按键确认
  if (talkDown) {
    await waitReader();
    resetTalk();
    talkDown = null;
  }

  enterTalkMode();
  talkPosition = 'down';

  talkDown = pRgmId ? {
    titleX: 4, 
    titleY: 108,
    tx: 20,
    ty: 126
  } : {
    titleX: 12, 
    titleY: 108,
    tx: 44,
    ty: 126
  };
  talkDown.line = 0;

  talkDown.rgmId = pRgmId;
  talkDown.rgm = pRgmId && loadRgm(pRgmId);

  talkDown.rgmX = 230;
  talkDown.rgmY = 100;
}

function showTips() {
  tips = true;
  tx = 80;
  ty = 40;
}

function showMessage() {
  message = true;
  tx = 160;
  ty = 40;
}

export async function drawTalk(msgId) {
  enterTalkMode();

  if (message) {
    message = false;
    await drawMessage(msgId);
    return;
  } else if (tips) {
    await drawTips(msgId);
    return;
  }

  // 步骤 2：等待异步打印对话文本动作完成
  const text = loadMsg(msgId);
  if(talkPosition == null || talkPosition == 'up') {
    await drawTalk0(text, talkUp);
  } else {
    await drawTalk0(text, talkDown);
  }

  // 判断后面是不是对话，判断是否暂停等确认
  const t = Script.activeThread;
  if(t == null) {
    return;
  } else if(isNextTalks(t)) {
    await waitReader();
  } else if (isNextScrollTalks(t)) {
    // await waitKey();
  } else if (isNextConfirm(t)) {
    // 步骤 2.5：如果是确认选择菜单，则不在此等待按键且不清空对话框，保留文字在底层
  } else if(!isNextTalk(t)) {
    await waitReader();
    resetTalk();

    if (isNextFinishOrStop(t)) {
      talkPosition = 'up';
    }
  }
}

async function drawTalk0(text, param) {
  // 表示没有执行 showUp 或 showDown 指令，而直接进入 0xFFFF 对话指令，这个时候，就直接调用showUp
  if (param == null) {
    showUp();
    param = talkUp;
  }

  // 步骤 1：如果满 4 行翻页，等待按键并清空画布，重置状态；自动接下去的一句说完后也从头写起
  if (param.line >= 4 || isSelfClosing) {
    await waitReader();
    scrollPage();
  }

  if (param.line === 0 && isNameText(text)) { // 只有第一行的冒号表示说话人
    param.who = text;
    return;
  }

  const talkCtx = state.contexts.talk;
  if (talkCtx) {
    if (param.rgm) talkCtx.drawImage(param.rgm, param.rgmX, param.rgmY);
    if (param.who) drawWho(param.who, param.titleX, param.titleY, 0x00FFFF); // 使用青色绘制说话人
  }

  // 动态决定 Y 坐标：有说话人时根据 ty 排，无说话人时整体上移到 titleY 排以填补空间
  const x = param.tx;
  const y = param.ty + param.line * 18;

  // 打印一行字
  await drawLine(text, x, y)

  param.line++;

  // 记录最后一个字后面的相对坐标 (X: 最后一个字右侧, Y: 所在行 Y 坐标)
  const texts = calcText(text);
  arrowX = x + texts.length * 16;
  arrowY = y;
  await pauseAfter(text);
}

// 句尾的 ~NN 表示停顿后自动接下去
const PAUSE_MARK = 126;

async function pauseAfter(text) {
  const start = findPause(text);
  isSelfClosing = start !== -1;
  if (!isSelfClosing) return;
  const [tens, ones] = [text.getByte(start + 1) - 48, text.getByte(start + 2) - 48];
  await sleep((tens * 10 + ones) * 80 / 7);
}

// 汉字占两个字节，第二个字节也可能是 126，要按字跳过
function findPause(text) {
  for (let i = 0; i < text.length; i += text.getByte(i) < 0x80 ? 1 : 2) if (text.getByte(i) === PAUSE_MARK) return i;
  return -1;
}

// 等读者看完：刚才那句会自动接下去时不用等按键
async function waitReader() {
  if (isSelfClosing) isSelfClosing = false;
  else await waitKey();
}

function drawWord(charCode, x, y, customColor) {
  const talkCtx = state.contexts.talk;
  if (!talkCtx) return;
  const img = customColor ? loadWord(charCode, customColor) : loadWord(charCode);
  if (img) {
    talkCtx.drawImage(img, x, y);
  }
}

async function drawLine(text, x, y) {
  const texts = calcText(text);
  skipTyping = false;

  // 步骤 1：遍历已解析的字符数组，依次渲染每个字符，并在字符间根据其配置的延时进行等待，以实现平滑打字动画
  for (let i = 0; i < texts.length; i++) {
    const charCode = texts[i].charCode;
    drawWord(charCode, x + i * 16, y, texts[i].color);

    if (skipTyping) {
      continue;
    }

    const delay = texts[i].delay !== undefined ? texts[i].delay : 15;
    if (delay > 0) {
      await new Promise((resolve) => {
        typingResolve = () => {
          if (typingTimer) {
            clearTimeout(typingTimer);
            typingTimer = null;
          }
          typingResolve = null;
          resolve();
        };
        typingTimer = setTimeout(() => {
          typingResolve = null;
          typingTimer = null;
          resolve();
        }, delay / timing.speed);
      });
    }
  }
}

function calcText(text) {
  let currentDelayTime = 3;

  const r = [];
  for (let i = 0; i < text.length; i++) {
    const b = text.getByte(i);

    // 步骤 1：处理不同类型的控制字符（颜色和延迟）
    if (b === PAUSE_MARK) break; // 停顿见 pauseAfter
    if (b === 34) { // "
      color = color === 0xFCDC84 ? null : 0xFCDC84;
    } else if (b === 45) { // -
      color = color === 0xFFFF00 ? null : 0xFFFF00;
    } else if (b === 39) { // '
      color = color === 0x0000FF ? null : 0x0000FF;
    } else if (b === 36 && i + 2 < text.length) { // $，表示打字延迟控制字符
      const digit1 = text.getByte(i + 1);
      const digit2 = text.getByte(i + 2);

      // 步骤 2：如果 $ 后面跟随两个有效数字，解析为十进制延迟值，并按比例换算，跳过这 2 个字节
      if (digit1 >= 48 && digit1 <= 57 && digit2 >= 48 && digit2 <= 57) {
        const val = (digit1 - 48) * 10 + (digit2 - 48);
        currentDelayTime = Math.floor(val * 10 / 7);
        i += 2;
      } else {
        const delay = currentDelayTime === 3 ? 15 : currentDelayTime * 8;
        r.push({
          charCode: text.getShort(i++),
          color: color,
          delay: delay
        });
      }
    } else {
      // 步骤 3：常规字符解析，记录对应的汉字点阵字形 charCode，并将当前生效的延迟毫秒数保存到 delay 属性中
      const delay = currentDelayTime === 3 ? 15 : currentDelayTime * 8;
      r.push({
        charCode: text.getShort(i++),
        color: color,
        delay: delay
      });
    }
  }

  return r;
}

function drawWho(text, x, y, customColor) {
  const texts = calcText(text);
  for (let i = 0; i < texts.length; i++) {
    const wordColor = customColor !== undefined ? customColor : texts[i].color;
    drawWord(texts[i].charCode, x + i * 16, y, wordColor);
  }
}


export function tickArrow() {
  const now = Date.now();
  if (now - lastArrowTickTime >= 300) {
    currentArrowIcon = currentArrowIcon === 67 ? 68 : 67;
    lastArrowTickTime = now;

    const talkCtx = state.contexts.talk;
    if (talkCtx && arrowX && arrowY) {
      // 擦除向下箭头对应的 9x6 区域 (文字底对齐，Y偏移 9，高 6，宽 9)
      talkCtx.clearRect(arrowX, arrowY + 9, 9, 6);
      
      const img = loadPic(currentArrowIcon);
      if (img) {
        talkCtx.drawImage(img, arrowX, arrowY + 9);
      }
    }
  }
}

export function showTalkWait() {
  currentArrowIcon = 67;
  lastArrowTickTime = Date.now();
  
  const talkCtx = state.contexts.talk;
  if (talkCtx && arrowX && arrowY) {
    talkCtx.clearRect(arrowX, arrowY + 9, 9, 6);
    const img = loadPic(currentArrowIcon);
    if (img) {
      talkCtx.drawImage(img, arrowX, arrowY + 9);
    }
  }
}

export function clearTalkWait() {
  const talkCtx = state.contexts.talk;
  if (talkCtx && arrowX && arrowY) {
    talkCtx.clearRect(arrowX, arrowY + 9, 9, 6);
  }
  arrowX = 0;
  arrowY = 0;
}


// 当展示3行对话后，第4行需要确认后，再翻页
export function scrollPage() {
  const talkCtx = state.contexts.talk;
  if (talkCtx) {
    talkCtx.clearRect(0, 0, talkCtx.canvas.width, talkCtx.canvas.height);
  }
  
  if(talkUp) {
    talkUp.line = 0;
  }
  if(talkDown) {
    talkDown.line = 0;
  }
}

// 有些剧情不希望满4行才翻页，希望强制翻页，比如脚本号：8018
async function forceScrollPage() {
  await waitReader();
  scrollPage();
}


// 清除所有对话，是完成一轮对话后的动作
export function resetTalk() {
  const talkCtx = state.contexts.talk;
  if (talkCtx) {
    talkCtx.clearRect(0, 0, talkCtx.canvas.width, talkCtx.canvas.height);
  }

  talkUp = null;
  talkDown = null;
  color = null;
  isSelfClosing = false;

  isTalking = false;
  if (state.uiMode === 'talk') {
    state.uiMode = previousMode || 'operate';
  }
}



export function onInput(input) {
  if (input === 'blank') {
    if (confirmTalk()) return;
    if (isTalking) {
      skipTyping = true;
      if (typingResolve) {
        typingResolve();
      }
    }
  }
}

// 检测文本是否为说话人名，支持全角、半角和 Win95 专用比号的二进制字节检测
function isNameText(text) {
  if (!text || text.length === 0) return false;
  const len = text.length;
  const lastByte = text.getByte(len - 1);

  // 1. 半角英文冒号 ':' (0x3A = 58)
  if (lastByte === 58) {
    return true;
  }

  // 2. 繁体中文 Big5 全角冒号 '：' (0xA1 = 161, 0x47 = 71)
  if (len >= 2) {
    const prevByte = text.getByte(len - 2);
    if (prevByte === 161 && lastByte === 71) {
      return true;
    }
    // 3. 简体中文 GBK 全角冒号 '：' (0xA3 = 163, 0xBA = 186)
    if (prevByte === 163 && lastByte === 186) {
      return true;
    }
  }

  return false;
}

// 封装阻塞式按键/点击等待逻辑
// 到了 limit 毫秒还没有按键，也继续
function waitKey(limit) {
  showTalkWait();
  return new Promise((resolve) => {
    let timer = null;
    registerTalkResolve(() => {
      clearTimeout(timer);
      clearTalkWait();
      resolve();
    });
    if (limit) timer = setTimeout(confirmTalk, limit / timing.speed);
  });
}

// 不在对话时也可以等按键（0x4D）
async function waitAnyKey() {
  enterTalkMode();
  await new Promise(registerTalkResolve);
  resetTalk();
}

// 结束当前的等待，返回之前是否在等
function confirmTalk() {
  const resolve = talkPromiseResolve;
  talkPromiseResolve = null;
  resolve?.();
  return !!resolve;
}


async function drawMessage(msgId) {
  enterTalkMode();
  const text = loadMsg(msgId);
  const texts = calcText(text);
  const length = texts.length;

  const x = tx - length * 8;
  const y = ty;

  await UI.drawSingleLineBox(x, y, length, state.contexts.talk);
  await drawLineSync(texts, x + 8, y + 10, false); // talkMessage 不需要显示箭头
}

// 屏幕中央提示“获得某物”，按键后关闭
async function showObtained(itemId) {
  enterTalkMode();
  const getChars = (wordId, charColor) => {
    const word = state.words[wordId];
    return Array.from({ length: word.length / 2 }, (_, i) => ({ charCode: word.getShort(i * 2), color: charColor }))
      .filter(({ charCode }) => charCode !== 0x2020);
  };
  const texts = [...getChars(WORD_OBTAIN, null), ...getChars(itemId, COLOR_ITEM)];
  const x = 160 - texts.length * 8;
  await UI.drawSingleLineBox(x, 80, texts.length, state.contexts.talk);
  await drawLineSync(texts, x + 8, 90);
}

async function drawTips(msgId) {
  enterTalkMode();
  const text = loadMsg(msgId);
  await drawLine(text, tx, ty);
  await pauseAfter(text);
  ty += 18;

  await checkNeedNextTips();
}

async function drawLineSync(texts, x, y) {
  for (let i = 0; i < texts.length; i++) {
    drawWord(texts[i].charCode, x + i * 16, y, texts[i].color);
  }
  
  await waitKey(MESSAGE_TIME);
  resetMessageOrTips();
  resetTalk();
}

function resetMessageOrTips() {
  isTalking = false;
}

async function checkNeedNextTips() {
  const t = Script.activeThread;
  if(!t || isNextTalk(t)) {
    return;
  }
  
  await waitReader();

  tips = false;
  message = false;
  resetMessageOrTips();
  resetTalk();
}

function isNextTalk(t) {
  // 步骤 1：在 async/await 架构下，指令在 await 完结前 scriptId 尚未自增，因此探测下一条指令需要使用 scriptId + 1
  const script = state.scripts[t.scriptId + 1];
  if (!script) return false;
  return script.code === 0xFFFF;
}

function isNextTalks(t) {
  // 步骤 2：同理，探测下一条指令是否为对话相关的指令，也使用 scriptId + 1
  const script = state.scripts[t.scriptId + 1];
  if (!script) return false;
  return script.code === 0x3C || script.code === 0x3D;
}

function isNextScrollTalks(t) {
  // 步骤 2：同理，探测下一条指令是否为对话相关的指令，也使用 scriptId + 1
  const script = state.scripts[t.scriptId + 1];
  if (!script) return false;
  return script.code === 0x8E;
}

function isNextConfirm(t) {
  if (!t) return false;

  // 步骤 3：探测下一条指令是否为确认选择菜单，也使用 scriptId + 1
  const script = state.scripts[t.scriptId + 1];
  if (!script) return false;
  return script.code === 0x0A;
}

function isNextFinishOrStop(t) {
  if (!t) return false;

  // 步骤 3：探测下一条指令是否为确认选择菜单，也使用 scriptId + 1
  const script = state.scripts[t.scriptId + 1];
  if (!script) return false;
  return script.code === 0x00 || script.code === 0x01;
}


export const Talk = {
  talkUp: showUp,
  talkDown: showDown,
  talkTips: showTips,
  talkMessage: showMessage,
  showObtained,
  drawTalk,
  clearTalk: forceScrollPage,
  resetTalk: resetTalk,
  waitAnyKey,
  tickArrow,
  onInput,
  get isTalking() {
    return isTalking;
  },
  get isWaiting() {
    return !!talkPromiseResolve;
  }
};
