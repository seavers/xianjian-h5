// 战斗画面：根据战场状态画出当前一帧。只负责显示，不改变任何战斗数值
import { getWordText } from '../data/words.js';
import { state } from '../engine/state.js';
import { loadFbp, loadPal, loadPic, loadWord } from '../resources/pal.js';
import { UI } from '../ui/panel.js';
import { applyWave, stepShake } from '../ui/screenEffects.js';
import { loadSpriteFrame } from './battleData.js';
import { enemies, field, players } from './field.js';

const images = { background: null, border: null, attack: null, magic: null, coop: null, more: null };
let damagePopups = [];
let summon = null; // 场上的神将：{ spriteData, currentFrame, x, y }，出现时代替我方全队
let fade = null; // 正在淡出的旧画面：{ image, alpha }
let battlefield = 0;
let activeEffects = []; // 正在播放的法术特效帧：{ spriteData, frameIndex, x, y }

const WORD_AUTO = 56; // 围攻
const ENEMY_TARGET_MENUS = ['target', 'target_magic', 'target_enemy_item', 'coop_target'];

// 进入战斗时载入背景与菜单图标，并清空上一场的飘字
export function resetView(battlefieldId) {
  battlefield = battlefieldId;
  setSummon(null);
  fade = null;
  images.border = loadPic(19);
  images.attack = loadPic(41);
  images.magic = loadPic(42);
  images.coop = loadPic(43);
  images.more = loadPic(44);
  damagePopups = [];
}

// 神将上场或离场（null）；backgroundShift 是神将在场时背景的明暗变化
export function setSummon(actor, backgroundShift = 0) {
  summon = actor;
  images.background = loadFbp(battlefield, backgroundShift);
}

export function setFade(value) {
  fade = value;
}

// 当前画面（背景与人物）的快照，用于淡入淡出
export function captureScene() {
  const image = document.createElement('canvas');
  Object.assign(image, { width: 320, height: 200 });
  const ctx = image.getContext('2d');
  ctx.drawImage(state.contexts.back.canvas, 0, 0);
  ctx.drawImage(state.contexts.main.canvas, 0, 0);
  return image;
}

export function setActiveEffects(effects) {
  activeEffects = effects;
}

// 在角色头顶飘出数字，我方为白色，敌方为红色
export function addDamagePopup(actor, value, isPlayer) {
  damagePopups.push({ actor, value, isPlayer, startTime: Date.now() });
}

// 画出仙术说明，“*”表示换行
function drawSpellDesc(ctx, magicId, startX, startY, color) {
  const descBytes = state.desc[magicId];
  if (!descBytes) return;
  let dx = startX;
  let dy = startY;
  let idx = 0;
  while (idx < descBytes.length) {
    const b = descBytes.getByte(idx);
    if (b === 42) {
      dx = startX;
      dy += 16;
      idx++;
    } else if (b === 32) {
      dx += 8;
      idx++;
    } else if (b < 128) {
      const img = loadWord(b, color);
      if (img) {
        ctx.drawImage(img, dx, dy + 1);
      }
      dx += 8;
      idx++;
    } else {
      if (idx + 1 < descBytes.length) {
        const charCode = descBytes.getShort(idx);
        const img = loadWord(charCode, color);
        if (img) {
          ctx.drawImage(img, dx, dy);
        }
        dx += 16;
        idx += 2;
      } else {
        idx++;
      }
    }
  }
}

function drawNumberToBattleCtx(num, x, y, type = 'cyan') {
  const baseId = type === 'hp' || type === 'yellow' ? 20 : 57;
  const numStr = num.toString();
  const digitW = 6;
  const battleCtx = state.contexts.battle;
  if (!battleCtx) return x;
  let currX = x;
  for (let i = 0; i < numStr.length; i++) {
    const digit = parseInt(numStr.charAt(i));
    const digitImg = loadPic(baseId + digit);
    if (digitImg) {
      battleCtx.drawImage(digitImg, currX, y);
    }
    currX += digitW;
  }
  return currX;
}

export function drawWordToCtx(ctx, wordId, x, y, color) {
  const word = state.words[wordId];
  if (!word) return;
  for (let i = 0; i < word.length / 2; i++) {
    const charCode = word.getShort(i * 2);
    if (charCode === 0x2020) continue;
    const img = loadWord(charCode, color);
    if (img) {
      ctx.drawImage(img, x + i * 16, y);
    }
  }
}

export function draw() {
  const backCtx = state.contexts.back;
  const mainCtx = state.contexts.main;
  const battleCtx = state.contexts.battle;

  if (!backCtx || !mainCtx || !battleCtx) {
    return;
  }
  if (!field.running) return; // 逃跑后动作还在收尾，不能把战场画回大地图上

  // 1. 清屏并绘制战场背景
  backCtx.clearRect(0, 0, 320, 200);
  if (images.background) {
    backCtx.drawImage(images.background, 0, 0);
  }
  applyWave(backCtx);
  stepShake();

  mainCtx.clearRect(0, 0, 320, 200);
  battleCtx.clearRect(0, 0, 320, 200);

  // 2. 收集并合并所有活着的战斗成员（包括我方与敌方），按照屏幕纵深 Y 坐标升序排序
  // 随后采用 2.5D 画家算法依次绘制，确保前排大体型角色能正确遮挡后排人物而不会遮盖异常
  const renderQueue = [];

  enemies.forEach(e => {
    if (e.hp > 0) {
      renderQueue.push({ type: 'enemy', actor: e });
    }
  });

  if (summon) renderQueue.push({ type: 'summon', actor: summon });
  else players.forEach(p => {
    // 即使死亡也不要隐藏我方角色，以显示其倒地状态并支持复活法术的目标选择
    renderQueue.push({ type: 'player', actor: p });
  });

  renderQueue.sort((a, b) => a.actor.y - b.actor.y);

  renderQueue.forEach(item => {
    const actor = item.actor;
    const frameImg = loadSpriteFrame(actor.spriteData, actor.currentFrame);
    if (frameImg) {
      const dx = actor.x - frameImg.width / 2;
      const dy = actor.y - frameImg.height;

      // 选中敌人目标时高亮闪烁（对应 sdlpal PAL_RLEBlitWithColorShift(sprite, ..., colorShift=7)）
      if (field.phase === 'select' && ENEMY_TARGET_MENUS.includes(field.menuState) && item.type === 'enemy') {
        const isTarget = enemies.indexOf(actor) === field.targetEnemyIndex;
        if (isTarget && Math.floor(Date.now() / 250) % 2 === 1) {
          mainCtx.filter = 'brightness(2.5) saturate(0.2)';
        } else {
          mainCtx.filter = 'none';
        }
      } else if (field.phase === 'select' && (field.menuState === 'target_player_magic' || field.menuState === 'target_player_item') && item.type === 'player') {
        const isTarget = players.indexOf(actor) === field.targetPlayerIndex;
        if (isTarget && Math.floor(Date.now() / 250) % 2 === 1) {
          mainCtx.filter = 'brightness(2.5) saturate(0.2)';
        } else {
          mainCtx.filter = 'none';
        }
      } else if (actor.filter) {
        mainCtx.filter = actor.filter;
      } else {
        mainCtx.filter = 'none';
      }

      // 隐身时看不见我方，只在选中目标或施法发光时显出来
      if (item.type === 'player' && field.hidingTime > 0 && mainCtx.filter === 'none') return;
      mainCtx.drawImage(frameImg, dx, dy);
      mainCtx.filter = 'none';
      actor.width = frameImg.width;
      actor.height = frameImg.height;
    }
  });

  // 3.5. 绘制当前活跃的法术特效 (渲染于背景和人物上方)
  activeEffects.forEach(effect => {
    const frameImg = loadSpriteFrame(effect.spriteData, effect.frameIndex);
    if (frameImg) {
      const dx = effect.x - frameImg.width / 2;
      const dy = effect.y - frameImg.height;
      mainCtx.drawImage(frameImg, dx, dy);
    }
  });

  if (fade) {
    mainCtx.globalAlpha = fade.alpha;
    mainCtx.drawImage(fade.image, 0, 0);
    mainCtx.globalAlpha = 1;
  }

  // 4. 指令选择阶段 UI 绘制
  if (field.showCommandUI && field.phase === 'select') {
    // 当正处于主菜单、法术菜单或更多菜单时展示左下角动作指令菱形菜单（选择目标时隐藏）
    let isDrawingMenu = false;
    let highlightIdx = field.selectedAction;
    if (field.menuState === 'main') {
      isDrawingMenu = true;
    } else if (field.menuState === 'magic') {
      isDrawingMenu = true;
      highlightIdx = 1; // 处于法术子操作阶段时，高亮“法术”图标 (1)
    } else if (field.menuState === 'more' || field.menuState === 'more_item') {
      isDrawingMenu = true;
      highlightIdx = 3; // 处于更多子操作阶段时，高亮“更多”图标 (3)
    }

    if (isDrawingMenu) {
      const iconCoords = [
        { img: images.attack, x: 27, y: 140 }, // 攻击 (0)
        { img: images.magic, x: 0, y: 155 },  // 法术 (1)
        { img: images.coop, x: 54, y: 155 },   // 合击 (2)
        { img: images.more, x: 27, y: 170 }    // 更多 (3)
      ];

      iconCoords.forEach((icon, idx) => {
        if (!icon.img) {
          return;
        }
        if (highlightIdx === idx) {
          // 选中图标：正常彩色显示（对应 sdlpal PAL_RLEBlitToSurface 正常渲染）
          battleCtx.filter = 'none';
          battleCtx.drawImage(icon.img, icon.x, icon.y);
        } else {
          // 未选中图标：灰度暗化（对应 sdlpal PAL_RLEBlitMonoColor bColor=0, iColorShift=-4）
          battleCtx.filter = 'grayscale(1) brightness(0.55)';
          battleCtx.drawImage(icon.img, icon.x, icon.y);
        }
      });
      // 恢复默认滤镜，防止影响后续绘制
      battleCtx.filter = 'none';

      // 绘制指示当前正在选择的队员箭头
      // 参考 sdlpal: x = pos.x - 8, y = pos.y - 74（pos 是角色脚底中心，74 是固定头顶偏移）
      const activePlayer = players[field.activePlayerIndex];
      if (activePlayer && activePlayer.hp > 0) {
        // 交替显示红色(68号)和普通(69号)箭头，对应 sdlpal s_iFrame & 1 的帧交替
        const arrowPicId = Math.floor(Date.now() / 250) % 2 === 0 ? 69 : 70;
        const arrowImg = loadPic(arrowPicId);
        if (arrowImg) {
          // sdlpal: x = playerPos.x - 8, y = playerPos.y - 74
          const ax = activePlayer.x - 8;
          const ay = activePlayer.y - 74;
          battleCtx.drawImage(arrowImg, ax, ay);
        }
      }
    }

    // 绘制法术选择面板（选择目标时临时隐藏）
    if (field.menuState === 'magic') {
      const activePlayer = players[field.activePlayerIndex];
      if (activePlayer && activePlayer.magics && activePlayer.magics.length > 0) {
        // 1. 绘制左上角使用MP/当前主角MP框 (x: 10, y: 8, w: 80, h: 22)
        UI.drawSingleLineBox(0, 0, 6, battleCtx);

        const currentMagicId = activePlayer.magics[field.selectedMagicIndex];
        const currentItemObj = state.items[currentMagicId];
        let currentCostMP = 0;
        if (currentItemObj) {
          const currentMagicNumber = currentItemObj.roleId; // 仙术编号对应 rgwData[0] (roleId)
          const currentMagic = state.magics[currentMagicNumber];
          if (currentMagic) {
            currentCostMP = currentMagic.wCostMP;
          }
        }

        // 用调色板数字图片绘制 (青色: 57)
        let startX = 18;
        startX = drawNumberToBattleCtx(currentCostMP, startX, 15, 'cyan');
        const slashImg = loadPic(40);
        if (slashImg) {
          battleCtx.drawImage(slashImg, startX + 1, 15);
          startX += slashImg.width + 3;
        } else {
          startX += 6;
        }
        drawNumberToBattleCtx(activePlayer.mp, startX, 15, 'cyan');

        // 2. 绘制选中法术的上方描述文字 (中偏上位置：x: 100, y: 8)
        if (currentItemObj) {
          drawSpellDesc(battleCtx, currentMagicId, 120, 2, 0x00FCDC84); // 0x00FCDC84 仙剑米黄色
        }

        // 3. 绘制锦缎美感大控制盒 (x: 10, y: 40, w: 300, h: 110)，完全使用九宫格贴图拼框
        UI.drawScrollBox(10, 40, 17, 5, battleCtx);

        // 4. 绘制法术三列列表网格
        const colW = 88;
        const rowH = 18;
        const startY = 48;

        const maxRows = 5;
        const totalSpells = activePlayer.magics.length;

        // 根据光标自动滚动页面行
        const currentCursorRow = Math.floor(field.selectedMagicIndex / 3);
        if (currentCursorRow < field.magicScrollRow) {
          field.magicScrollRow = currentCursorRow;
        } else if (currentCursorRow >= field.magicScrollRow + maxRows) {
          field.magicScrollRow = currentCursorRow - (maxRows - 1);
        }

        for (let r = 0; r < maxRows; r++) {
          const rowIdx = field.magicScrollRow + r;
          const yPos = startY + r * rowH;

          for (let c = 0; c < 3; c++) {
            const idx = rowIdx * 3 + c;
            if (idx >= totalSpells) break;

            const magicId = activePlayer.magics[idx];
            const itemObj = state.items[magicId];
            if (!itemObj) continue;

            const wordId = magicId; // 仙术在 word.dat 中的短语 ID 就是其 Object ID 本身 (magicId)
            const magicNumber = itemObj.roleId; // 仙术的真实编号为其 rgwData[0] (roleId)
            const magic = state.magics[magicNumber];
            if (!magic) continue;

            const isSelected = idx === field.selectedMagicIndex;
            const xPos = 34 + c * colW;

            // 判定字体色调：MP不足深灰，选中是黄色高亮，否则经典灰色
            let wordColor = undefined;
            if (activePlayer.mp < magic.wCostMP) {
              wordColor = 0x00555555;
            } else if (isSelected) {
              wordColor = 0x00FCDC84; // 黄色高亮 (COLOR_YELLOW)
            } else {
              wordColor = 0x00D4D0C0; // 经典灰色 (COLOR_GRAY)
            }

            drawWordToCtx(battleCtx, wordId, xPos, yPos, wordColor);

            // 绘制高亮光标 (PIC #70)
            if (isSelected) {
              const arrowImg = loadPic(70);
              if (arrowImg) {
                const word = state.words[wordId];
                const wordLen = word ? word.length / 2 : 2;
                battleCtx.drawImage(arrowImg, xPos + 24, yPos + 11);
              }
            }
          }
        }
      }
    }

    // 绘制“更多”及“道具使用/投掷”选择面板
    if (field.menuState === 'more' || field.menuState === 'more_item') {
      UI.drawModalBox(10, 8, 3, 5, battleCtx);
      for (let i = 0; i < 5; i++) {
        const wordId = 56 + i;
        const isSelected = (field.menuState === 'more' && i === field.selectedMoreIndex);
        const color = isSelected ? 0x00FCDC84 : 0x00D4D0C0;
        drawWordToCtx(battleCtx, wordId, 22, 20 + i * 18, color);
      }
      if (field.menuState === 'more_item') {
        UI.drawModalBox(34, 34, 2, 2, battleCtx);
        for (let i = 0; i < 2; i++) {
          const wordId = 23 + i;
          const isSelected = (i === field.selectedMoreItemIndex);
          const color = isSelected ? 0x00FCDC84 : 0x00D4D0C0;
          drawWordToCtx(battleCtx, wordId, 46, 46 + i * 18, color);
        }
      }
    }
  }

  if (field.isAutoAttack) drawWordToCtx(battleCtx, WORD_AUTO, 312 - getWordText(WORD_AUTO).length * 16, 10, loadPal(state.paletteId || 0)[0x2C] & 0xffffff);

  // 5. 绘制右侧状态栏面板 (头像与 HP/MP)
  if (field.showCommandUI) {
    players.forEach((p, i) => {
      const bx = 91 + 77 * i;
      const by = 165;

      // 边框
      if (images.border) {
        battleCtx.drawImage(images.border, bx, by);
      }

      // 头像 (49 + 角色 0-based 索引)
      const avatarImg = loadPic(49 + p.index);
      if (avatarImg) {
        if (p.hp <= 0) {
          battleCtx.save();
          battleCtx.filter = 'grayscale(100%)';
          battleCtx.drawImage(avatarImg, bx - 3, by);
          battleCtx.restore();
        } else {
          battleCtx.drawImage(avatarImg, bx - 3, by);
        }
      }

      // 数字渲染：显示「当前HP / 最大HP」和「当前MP / 最大MP」
      // 参考 sdlpal: PAL_DrawNumber(HP, ...) + SPRITENUM_SLASH(#40号图) + PAL_DrawNumber(MaxHP, ...)
      // HP 行（0/最大HP）
      drawHpMpLine(battleCtx, Math.max(0, p.hp), p.maxHp, 'hp', bx + 29, by + 6);
      // MP 行（青色数字 57~66，中间是 #40 号斜杠图片）
      drawHpMpLine(battleCtx, p.mp, p.maxMp, 'mp', bx + 29, by + 20);

      // 步骤 2.5：在头像区域按原版指定位置渲染封、定、眠、乱的异常状态文字贴图
      const role = state.roles[p.index];
      if (role && p.hp > 0 && role.status) {
        const palette = loadPal(state.paletteId || 0);
        const statusColors = {
          0: 0x7070D8, // 乱：#92号颜色 #7070D8
          1: palette ? (palette[0xBF] & 0x00ffffff) : 0x00FF00, // 定
          2: palette ? (palette[0x0E] & 0x00ffffff) : 0x0000FF, // 眠
          3: palette ? (palette[0x3C] & 0x00ffffff) : 0xFF00FF, // 封
        };
        const STATUS_CONFIGS = {
          0: { wordId: 29, ox: 35, oy: 19 }, // 乱
          1: { wordId: 27, ox: 44, oy: 12 }, // 定
          2: { wordId: 28, ox: 54, oy: 1 },  // 眠
          3: { wordId: 26, ox: 55, oy: 20 }, // 封
        };
        [0, 1, 2, 3].forEach(statusId => {
          if (role.status[statusId] !== undefined && role.status[statusId] > 0) {
            const config = STATUS_CONFIGS[statusId];
            if (config) {
              const color = statusColors[statusId];
              drawWordToCtx(battleCtx, config.wordId, bx + config.ox, by + config.oy, color);
            }
          }
        });
      }
    });
  }

  // 6. 绘制弹出的红/白伤害字样
  const time = Date.now();
  damagePopups = damagePopups.filter(p => time - p.startTime < 750);
  damagePopups.forEach(p => {
    const elapsed = time - p.startTime;
    const yOffset = (elapsed / 750) * 10;
    const alpha = 1.0 - (elapsed / 750);

    battleCtx.save();
    battleCtx.globalAlpha = alpha;
    battleCtx.fillStyle = p.isPlayer ? '#ffffff' : '#ff3333';
    battleCtx.strokeStyle = '#000000';
    battleCtx.lineWidth = 2;
    battleCtx.font = 'bold 12px sans-serif';
    battleCtx.textAlign = 'center';
    
    // 依据 sdlpal 规则，我方 HP 飘字 y 轴起始偏移 -75，敌方偏移 -115，并设置最小 y 轴边界值 10 防止溢出屏幕
    let yBase = p.isPlayer ? p.actor.y - 75 : p.actor.y - 115;
    if (yBase < 10) {
      yBase = 10;
    }

    const ty = yBase - yOffset;
    
    battleCtx.strokeText(p.value.toString(), p.actor.x, ty);
    battleCtx.fillText(p.value.toString(), p.actor.x, ty);
    battleCtx.restore();
  });
}

// 绘制「当前值 / 最大值」一行，包含对应色调数字 + 斜杠图片
// 参考 sdlpal: HP 用 20~29 号黄色数字，MP 用 57~66 号青色数字，斜杠用 #40 号图片
function drawHpMpLine(ctx, cur, max, type, startX, startY) {
  const baseId = type === 'hp' ? 20 : 57;
  const slashImg = loadPic(40); // data.mkf #9 第40号图片 = SPRITENUM_SLASH
  const digitW = 6; // 每个数字图片宽度（5x8，留1px间隔）

  // 计算两组数字的像素总宽度
  const curStr = cur.toString();
  const maxStr = max.toString();
  const slashW = slashImg ? slashImg.width + 1 : 5;

  // 先确定斜杠位置，斜杠左边放当前值（右对齐），右边放最大值（左对齐）
  // 当前值：右对齐到斜杠左侧
  let x = startX;
  for (let i = 0; i < curStr.length; i++) {
    const digit = parseInt(curStr.charAt(i));
    const digitImg = loadPic(baseId + digit);
    if (digitImg) {
      ctx.drawImage(digitImg, x, startY);
    }
    x += digitW;
  }

  // 斜杠
  if (slashImg) {
    ctx.drawImage(slashImg, x, startY);
    x += slashW;
  }

  // 最大值：左对齐在斜杠右侧
  for (let i = 0; i < maxStr.length; i++) {
    const digit = parseInt(maxStr.charAt(i));
    const digitImg = loadPic(baseId + digit);
    if (digitImg) {
      ctx.drawImage(digitImg, x, startY);
    }
    x += digitW;
  }
}
