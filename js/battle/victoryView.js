// 战斗结算与偷窃的提示面板：显示已经算好的内容，等待玩家按键确认
import { state } from '../engine/state.js';
import { loadPic } from '../resources/pal.js';
import { COLOR_RED } from '../ui/colors.js';
import { UI } from '../ui/panel.js';
import { sleep } from '../utils/timer.js';
import { drawWordToCtx } from './battleView.js';

const WORD = { cash: 10, defeated: 9, gotExp: 30, improve: 32, learn: 33, obtain: 34, level: 48 };
const PIC_SLASH = 40;
const PIC_ARROW = 48;

const PANEL_TIME = { normal: 3000, boss: 5500, steal: 1400 };

let resolveConfirm = null;

// 面板正在等待确认时，用掉这次按键并返回 true
export function confirmPanel() {
  if (!resolveConfirm) return false;
  const resolve = resolveConfirm;
  resolveConfirm = null;
  resolve();
  return true;
}

// 等待玩家确认，久不按键则自动继续，然后清掉面板
async function waitConfirm(ctx, duration = PANEL_TIME.normal) {
  await new Promise((resolve) => {
    resolveConfirm = resolve;
    sleep(duration).then(() => { if (resolveConfirm === resolve) confirmPanel(); });
  });
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

// 面板显示期间允许按键
async function withInput(show) {
  const prevUiMode = state.uiMode;
  state.uiMode = 'operate';
  await show();
  state.uiMode = prevUiMode;
}

// 词条的字数（不含补位空格）
function getWordLength(wordId) {
  const word = state.words[wordId];
  let length = 0;
  for (let i = 0; word && i < word.length / 2; i++) {
    if (word.getShort(i * 2) !== 0x2020) length++;
  }
  return length || 2;
}

// 绘制结算小数字：data.mkf #9 的 20~29（黄色）或 30~39（蓝色）
function drawWinNumber(ctx, num, x, y, length, align = 'right', type = 'yellow') {
  const baseId = type === 'blue' ? 30 : 20;
  let numStr = Math.floor(num).toString();
  let nActualLength = numStr.length;

  if (nActualLength > length) {
    nActualLength = length;
    numStr = numStr.slice(-length);
  }

  let startX = x - 6;

  if (align === 'left') {
    startX += 6 * nActualLength;
  } else if (align === 'right') {
    startX += 6 * length;
  } else if (align === 'mid') {
    startX += 3 * (length + nActualLength);
  }

  let currX = startX;
  let remainingNum = num;

  for (let i = 0; i < nActualLength; i++) {
    const digit = remainingNum % 10;
    const digitImg = loadPic(baseId + digit);

    if (digitImg) {
      ctx.drawImage(digitImg, currX, y);
    }

    currX -= 6;
    remainingNum = Math.floor(remainingNum / 10);
  }
}

// 单行提示框：依次写出各个词条，返回文字结束处的横坐标
function drawWordsBox(ctx, words) {
  const totalLength = words.reduce((sum, { wordId }) => sum + getWordLength(wordId), 0);
  const offset = (totalLength - 10) * 8;
  UI.drawSingleLineBox(65 - offset, 105, totalLength, ctx);
  let x = 75 - offset;
  for (const { wordId, color } of words) {
    drawWordToCtx(ctx, wordId, x, 115, color);
    x += getWordLength(wordId) * 16;
  }
  return x;
}

async function showReward(ctx, { exp, cash }, isBoss) {
  UI.drawSingleLineBox(83, 60, 8, ctx);
  UI.drawSingleLineBox(65, 105, 10, ctx);
  drawWordToCtx(ctx, WORD.gotExp, 95, 70);
  drawWordToCtx(ctx, WORD.defeated, 77, 115);
  drawWordToCtx(ctx, WORD.cash, 197, 115);
  drawWinNumber(ctx, exp, 182, 74, 5, 'right');
  drawWinNumber(ctx, cash, 162, 119, 5, 'mid');
  await waitConfirm(ctx, isBoss ? PANEL_TIME.boss : PANEL_TIME.normal);
}

// 升级面板：八项属性升级前后的对比
async function showLevelUp(ctx, { nameId, orig, curr }) {
  UI.drawSingleLineBox(72, 1, 11, ctx);
  const titleX = 110 + getWordLength(nameId) * 16;
  drawWordToCtx(ctx, nameId, 110, 10);
  drawWordToCtx(ctx, WORD.level, titleX, 10);
  drawWordToCtx(ctx, WORD.improve, titleX + 32, 10);

  UI.drawScrollBox(66, 34, 11, 8, ctx);
  const arrow = loadPic(PIC_ARROW);
  for (let row = 0; row < 8; row++) { // 词条 48 起依次为修行、体力、真气、武术、灵力、防御、身法、吉运
    drawWordToCtx(ctx, WORD.level + row, 84, 44 + 18 * row);
    if (arrow) ctx.drawImage(arrow, 192, 48 + 18 * row);
  }

  const drawPair = (key, y) => {
    drawWinNumber(ctx, orig[key], 133, y, 4);
    drawWinNumber(ctx, curr[key], 215, y, 4);
  };
  const slash = loadPic(PIC_SLASH);
  const drawWithMax = (key, maxKey, y) => {
    for (const [stats, x] of [[orig, 133], [curr, 215]]) {
      drawWinNumber(ctx, stats[key], x, y, 4);
      drawWinNumber(ctx, stats[maxKey], x + 21, y + 4, 4, 'right', 'blue');
      if (slash) ctx.drawImage(slash, x + 23, y + 2);
    }
  };
  drawPair('level', 47);
  drawWithMax('hp', 'maxHp', 64);
  drawWithMax('mp', 'maxMp', 82);
  drawPair('attackStrength', 101);
  drawPair('magicStrength', 119);
  drawPair('defense', 137);
  drawPair('dexterity', 155);
  drawPair('fleeRate', 173);
  await waitConfirm(ctx);
}

// 展示 settleVictory 返回的内容：先是奖励，再逐人展示升级、修行提升、领悟法术
export async function showVictory(result, isBoss) {
  const ctx = state.contexts.talk;
  if (!ctx) return;
  await withInput(async () => {
    if (result.exp > 0) await showReward(ctx, result, isBoss);
    for (const { levelUp, growths, learned } of result.members) {
      if (levelUp) await showLevelUp(ctx, levelUp);
      for (const { nameId, wordId, amount } of growths) {
        const x = drawWordsBox(ctx, [{ wordId: nameId }, { wordId }, { wordId: WORD.improve }]);
        drawWinNumber(ctx, amount, x + 8, 119, 3, 'left');
        await waitConfirm(ctx);
      }
      for (const { nameId, magicId } of learned) {
        drawWordsBox(ctx, [{ wordId: nameId }, { wordId: WORD.learn }, { wordId: magicId, color: 'red' }]);
        await waitConfirm(ctx);
      }
    }
  });
}

// 偷窃成功：显示“获得某物”或“获得若干文钱”
export async function showStealResult({ cashAmount, itemId }) {
  const ctx = state.contexts.talk;
  if (!ctx) return;

  if (cashAmount > 0) {
    const boxX = 73; // 共 9 个字宽：获得、空格、三位数字、文钱
    UI.drawSingleLineBox(boxX, 105, 9, ctx);
    drawWordToCtx(ctx, WORD.gotExp, boxX + 10, 115);
    drawWinNumber(ctx, cashAmount, boxX + 120, 119, 3);
    drawWordToCtx(ctx, WORD.cash, boxX + 122, 115);
  } else {
    const totalLength = 4 + getWordLength(itemId);
    const boxX = 65 - (totalLength - 10) * 8;
    UI.drawSingleLineBox(boxX, 25, totalLength + 1, ctx);
    drawWordToCtx(ctx, WORD.obtain, boxX + 10, 35);
    drawWordToCtx(ctx, itemId, boxX + 74, 35, COLOR_RED);
  }
  await withInput(() => waitConfirm(ctx, PANEL_TIME.steal));
}
