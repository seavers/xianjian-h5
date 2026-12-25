// 战斗流程：选择指令 → 按身法轮流行动 → 结算
//
// 每个行动都分三步：先由 js/rules/battleRules.js 算出结果，再由 battleAnim.js 播放动作，
// 在命中的那一刻用 applyHits 让结果生效。规则不碰画面，动画不改数值，两边可以分别修改。
// 法术要等施法脚本与特效结束后才计算，因为脚本可能改变敌人的状态。
import { state } from '../engine/state.js';
import { Script } from '../engine/script.js';
import { ESC } from '../esc/esc.js';
import { loadMkf } from '../resources/loader.js';
import { playMusic, stopMusic } from '../resources/music.js';
import { playSound } from '../resources/sound.js';
import {
  STATUS, calcCoopStrength, calcRecovery, canControl, canCooperate, canRevive, getAliveIndexes, getForcedAction, hasStatus, hitsEveryone,
  isAttackMagic, isGroupMagic, pickRandomTarget, retarget, rollConfusedAttack, rollEnemyAttack, rollEnemyMagicHits,
  rollEnemyUsesMagic, rollFlee, rollMagicHits, rollPlayerAttack, rollTurnOrder, tickStatus
} from '../rules/battleRules.js';
import { getRoleStats } from '../rules/roleStats.js';
import { checkAndFadeOut, fadeIn } from '../ui/fade.js';
import { Talk } from '../ui/talk.js';
import { UseItemMenu } from '../ui/useItemMenu.js';
import { deyj } from '../utils/deyj.js';
import { intToShort } from '../utils/number.js';
import { sleep } from '../utils/timer.js';
import {
  currentMagicEffect, playApproach, playConfusedLunge, playCoopReady, playEnemiesEscape, playEnemyChant, playEnemyLunge,
  playEscapeFailure, playGuard, playMagicEffect, playPartyEscape, playRecoil, playSlash, playSoundIfAny, playSweep, playUseItem,
  restorePlayerFrame, showPlayerPreMagicAnim
} from './battleAnim.js';
import { loadBattleFields, loadEnemies, loadEnemyPos, loadEnemyTeam, loadLevelUpMagics } from './battleData.js';
import { addDamagePopup, draw, resetView } from './battleView.js';
import { enemies, field, players } from './field.js';
import { settleVictory } from './victory.js';
import { confirmPanel, showVictory } from './victoryView.js';

// 剧情指令经 ctx.battle 使用的其余功能
export { addDamagePopup, draw, enemies, playMagicEffect, players, restorePlayerFrame, showPlayerPreMagicAnim };
export { showStealResult } from './victoryView.js';

// 站位坐标配置 (1人, 2人, 3人)
const PLAYER_POS_PRESETS = [
  [[240, 170]],                         // 1个队员
  [[200, 176], [256, 152]],             // 2个队员
  [[180, 180], [234, 170], [270, 146]]  // 3个队员
];

// 每个主角对应的默认初始战斗音效数据（提取自 data.mkf #3）
const DEFAULT_ROLE_SOUNDS = [
  { attack: 37, weapon: 1, critical: 5, magic: 9, death: 23, dying: 19 }, // 李逍遥
  { attack: 38, weapon: 2, critical: 6, magic: 10, death: 24, dying: 20 }, // 赵灵儿
  { attack: 39, weapon: 3, critical: 7, magic: 11, death: 25, dying: 21 }, // 林月如
  { attack: 38, weapon: 2, critical: 6, magic: 10, death: 24, dying: 20 }, // 巫后
  { attack: 40, weapon: 4, critical: 8, magic: 12, death: 26, dying: 22 }, // 阿奴
  { attack: 39, weapon: 3, critical: 7, magic: 11, death: 25, dying: 21 }  // 盖罗娇
];

// 战斗结果编号，与剧情脚本约定一致
const RESULT = { lost: 1, won: 3, undecided: 1000, escaped: 0xFFFF };
let battleResult = RESULT.undecided;

// ---- 角色与法术数据 ----

const getStatus = (player) => state.roles[player.index]?.status;
const isControllable = (player) => canControl(player.hp, getStatus(player));
const isHealthy = (player) => canCooperate(player.hp, getStatus(player));
const canReviveWith = (itemId) => canRevive(itemId, state);
const getBattlefield = () => state.battleFields?.[state.battlefieldId || 0];

// 仙术的物品编号换成仙术数据，并记下编号供特效显示名称
function getMagic(magicId) {
  const magic = state.magics[state.items[magicId]?.roleId];
  if (magic) magic.id = magicId;
  return magic;
}

// 修改我方体力，同时写回大地图与存档使用的角色数据
function setPlayerHp(player, hp) {
  player.hp = hp;
  const role = state.roles[player.index];
  if (role) role.hp = hp;
}

// 角色当前的战斗造型编号（f.mkf）
function getPlayerSpriteNum(roleIndex) {
  const role = state.roles[roleIndex] || {};
  const spriteNum = role.tempEffects?.battleSprite ?? role.spriteNumInBattle;

  // 读档或初始造型为 0，且角色不是李逍遥时，换成该角色的专属造型
  if (spriteNum === undefined || (spriteNum === 0 && roleIndex !== 0)) {
    return [0, 1, 2, 3, 4, 8][roleIndex] ?? 0;
  }
  return spriteNum;
}

function loadPlayerSprite(spriteNum) {
  return deyj(loadMkf('f.mkf', spriteNum));
}

// 战斗中造型改变后（0x31），换上新的动画
export function refreshPlayerSprite(roleIndex) {
  const player = players.find(p => p.index === roleIndex);
  if (!player) return;
  player.spriteNum = getPlayerSpriteNum(roleIndex);
  player.spriteData = loadPlayerSprite(player.spriteNum);
}

// 清除只在一场战斗内有效的加成与造型（0x30、0x31）
function clearTempEffects() {
  state.roles.forEach(role => { delete role.tempEffects; });
}

export async function start(id) {
  field.battleId = id;
  battleResult = RESULT.undecided;

  // 步骤 1.1：判断前序场景是否已被 0x50 淡出。若是，则无需再次淡出；若否，则先播放淡出动画
  await checkAndFadeOut();

  // 步骤 1.2：切换为战斗模式，并初始化战斗状态机
  state.currentMode = 'battle';
  state.uiMode = 'block';
  state.fEnemyMoving = false;
  Object.assign(field, {
    running: true,
    turn: 1,
    phase: 'select',
    showCommandUI: false, // 战前脚本结束后才显示
    menuState: 'main',
    activePlayerIndex: 0,
    selectedAction: 0,
    targetEnemyIndex: 0
  });
  clearTempEffects();
  loadBattleFields();
  resetView(state.battlefieldId);

  // 初始化敌人
  const enemyPosTable = loadEnemyPos();
  const allEnemyConfigs = loadEnemies();
  const teamObjIds = loadEnemyTeam(id);
  const wMaxEnemyIndex = teamObjIds.length - 1;

  enemies.length = 0;
  for (let i = 0; i < teamObjIds.length; i++) {
    const objId = teamObjIds[i];
    const enemyConfigId = state.items[objId]?.roleId || 0;
    const cfg = allEnemyConfigs[enemyConfigId] || {};
    
    // 从 abc.mkf 加载敌人战斗图片数据包并进行 deyj 解压
    const spriteData = deyj(loadMkf('abc.mkf', enemyConfigId));

    const pos = enemyPosTable[i]?.[wMaxEnemyIndex] || { x: 50, y: 100 };
    const yPos = pos.y + (cfg.wYPosOffset || 0);

    enemies.push({
      id: enemyConfigId,
      objId: objId,
      index: enemies.length,
      name: `敌人 #${enemyConfigId}`,
      maxHp: cfg.wHealth ?? 100,
      hp: cfg.wHealth ?? 100,
      // 使用 ?? 运算符代替 || 以免合法的 0 属性配置被错误覆盖为 10
      defense: cfg.wDefense ?? 10,
      dexterity: cfg.wDexterity ?? 10,
      attackStrength: cfg.wAttackStrength ?? 10,
      level: cfg.wLevel ?? 1,
      physicalResistance: cfg.wPhysicalResistance ?? 0,
      x: pos.x,
      y: yPos,
      origX: pos.x,
      origY: yPos,
      spriteData: spriteData,
      currentFrame: 0,
      maxIdleFrames: cfg.wIdleFrames ?? 4,
      wMagicFrames: cfg.wMagicFrames ?? 0,
      wAttackFrames: cfg.wAttackFrames ?? 0,
      wActWaitFrames: cfg.wActWaitFrames ?? 0,
      animSpeed: cfg.wIdleAnimSpeed ?? 4,
      animTick: 0,
      attackSound: cfg.wAttackSound ?? 0,
      deathSound: cfg.wDeathSound ?? 0,
      wMagic: cfg.wMagic ?? 0,
      wMagicRate: cfg.wMagicRate ?? 0,
      wMagicStrength: cfg.wMagicStrength ?? 10,
      wMagicSound: cfg.wMagicSound || 0,
      wScriptOnTurnStart: state.items[objId]?.useScr || 0,
      wScriptOnBattleEnd: state.items[objId]?.equScr || 0,
      wScriptOnReady: state.items[objId]?.dropScr || 0,
      exp: cfg.wExp || 0,
      cash: cfg.wCash || 0,
      // 从配置中拷贝敌人可偷窃物品 ID 和数量，以支持飞龙探云手等窃取指令
      wStealItem: cfg.wStealItem || 0,
      nStealItem: cfg.nStealItem || 0
    });
  }

  // 初始化玩家角色
  players.length = 0;
  const partySize = state.party.length;
  const posPreset = PLAYER_POS_PRESETS[Math.min(2, Math.max(0, partySize - 1))];

  for (let i = 0; i < partySize; i++) {
    const role = state.party[i];
    const roleStats = state.roles[role.index] || {};

    // 攻防等属性由基础属性、装备与战斗中的临时加成实时算出
    const getStat = (key) => getRoleStats(roleStats, state)[key] || 10;

    const pos = posPreset[i] || [200, 150];

    const spriteNum = getPlayerSpriteNum(role.index);

    const defSounds = DEFAULT_ROLE_SOUNDS[role.index] || {};
    players.push({
      index: role.index,
      name: role.name || `角色 #${role.index}`,
      maxHp: roleStats.maxHp || 100,
      hp: roleStats.hp || 100,
      maxMp: roleStats.maxMp || 100,
      mp: roleStats.mp || 100,
      get defense() { return getStat('defense'); },
      get dexterity() { return getStat('dexterity'); },
      get attackStrength() { return getStat('attackStrength'); },
      get magicStrength() { return getStat('magicStrength'); }, // 灵力
      get fleeRate() { return getStat('fleeRate'); }, // 吉运
      get poisonResistance() { return getStat('poisonResistance'); }, // 避毒
      equipments: roleStats.equipments || {}, // 保存当前装备 ID 映射表
      magics: roleStats.magics || [], // 保存当前习得法术 ID 列表
      x: pos[0],
      y: pos[1],
      origX: pos[0],
      origY: pos[1],
      spriteData: loadPlayerSprite(spriteNum),
      currentFrame: 0,
      action: null, // 选择的指令
      mgoId: role.tileId || 0, // 保存大地图 MGO 图元 ID
      spriteNum: spriteNum, // 保存战斗贴图包 ID (f.mkf ID)
      attackSound: roleStats.attackSound || defSounds.attack || 0,
      weaponSound: roleStats.weaponSound || defSounds.weapon || 0,
      criticalSound: roleStats.criticalSound || defSounds.critical || 0,
      magicSound: roleStats.magicSound || defSounds.magic || 0,
      deathSound: roleStats.deathSound || defSounds.death || 0,
      dyingSound: roleStats.dyingSound || defSounds.dying || 0,
      wScriptOnFriendDeath: state.items[role.index + 1]?.useScr || 0,
      wScriptOnDying: state.items[role.index + 1]?.equScr || 0
    });
  }

  // 确保入战时正确应用角色的状态姿态帧（如倒地死亡或虚弱帧）
  players.forEach(p => restorePlayerFrame(p));

  if (!beginSelection()) {
    // 全员无法操作，直接进入行动阶段
    runActionPhase();
    return;
  }

  const enemyObjs = teamObjIds?.map(objId=>({battleId:id,enemyId:objId,abcId:state.items?.[objId]?.roleId}));
  const roles = players.map(p=>({index:p.index,mgoId:p.mgoId,spriteNum:p.spriteNum}));
  console.log(`战斗开启: 敌方队伍 ID ${id}, 成员 ${enemies.length} 个 ${JSON.stringify(enemyObjs)}; 我方成员 ${players.length} 个 ${JSON.stringify(roles)}。我方人员物理攻击动作从 f.mkf 的 spriteNum 精灵包读取，敌方人员物理攻击动作从 abc.mkf 的 abcId 精灵包读取。`);

  // 步骤 1.4：绘制战斗画面的第一帧并启动战斗时钟
  draw();

  // 播放战斗背景音乐（由 0x45 setFightMusic 预先写入 state.wNumBattleMusic）
  const battleMusicNum = state.wNumBattleMusic || 0;
  if (battleMusicNum > 0) {
    console.log(`[Battle] 开始播放战斗背景音乐 ID: ${battleMusicNum}`);
    playMusic(battleMusicNum, true, 0);
  }

  // 步骤 1.5：平滑淡入展现战斗画面
  await fadeIn();

  // 运行敌人的回合开始脚本
  for (const enemy of enemies) {
    if (checkBattleEnd()) break;
    await runEnemyTurnStartScript(enemy);
  }

  // 战前回合开始脚本执行完毕后，如战斗未结束则显示操作界面
  if (field.phase === 'select' && !checkBattleEnd()) showCommands();

  while (true) {
    if (!field.running) return battleResult;

    tickBattle();
    await sleep(100);
  }
}

// 推进敌人的待机动画与对话箭头，并重画一帧
function tickBattle() {
  enemies.forEach(e => {
    if (e.hp <= 0 || e.isActing) return;
    e.animTick++;
    if (e.animTick >= e.animSpeed) {
      e.animTick = 0;
      e.currentFrame = (e.currentFrame + 1) % e.maxIdleFrames;
    }
  });
  if (Talk.isWaiting) Talk.tickArrow();
  draw();
}

// ---- 选择指令 ----

// 开始一轮指令选择：异常状态的角色由系统代为决定。有人活着但全都无法操作时返回 false
function beginSelection() {
  players.forEach(p => { p.action = getForcedAction(p.hp, getStatus(p)); });
  const firstIndex = players.findIndex(isControllable);
  field.activePlayerIndex = Math.max(0, firstIndex);
  return firstIndex !== -1 || !players.some(p => p.hp > 0);
}

function showCommands() {
  field.showCommandUI = true;
  state.uiMode = 'operate';
  draw();
}

// 轮到下一个可以操作的角色；都选完后开始行动
function advanceToNextPlayer() {
  const nextIndex = players.findIndex((p, i) => i > field.activePlayerIndex && isControllable(p));
  if (nextIndex === -1) {
    runActionPhase();
    return;
  }
  field.activePlayerIndex = nextIndex;
  field.menuState = 'main';
  field.selectedAction = 0;
}

// “酒神”与“乾坤一掷”不参与自动选择最强法术
function isBacchusOrMoneyThrow(magicId) {
  const word = state.words[magicId];
  if (!word) return false;

  const len = word.length / 2;
  const arr = [];
  for (let i = 0; i < len; i++) {
    arr.push(word.getShort(i * 2));
  }

  // 校验简体及繁体“酒神”的字库字符编码
  if (len === 2) {
    if ((arr[0] === 0xBEC0 && arr[1] === 0xC9F1) || (arr[0] === 0xB1DB && arr[1] === 0xAFEB)) {
      return true;
    }
  }

  // 校验简体“乾坤一掷”与繁体“乾坤一擲”的字库字符编码
  if (len === 4) {
    if ((arr[0] === 0xC7AC && arr[1] === 0xC0A7 && arr[2] === 0xD2BB && arr[3] === 0xD6C1) ||
        (arr[0] === 0xB7E2 && arr[1] === 0xB5CA && arr[2] === 0xA440 && arr[3] === 0xC6B0)) {
      return true;
    }
  }

  return false;
}

function openItemMenuForActivePlayer(filterBit) {
  UseItemMenu.open(filterBit).then(itemId => {
    if (itemId === -1) {
      field.menuState = 'more_item';
      draw();
    } else {
      players[field.activePlayerIndex].pendingItem = itemId;
      const item = state.items[itemId];
      const isTargetAll = (item.flags & 16) !== 0;
      if (filterBit === 1) {
        if (isTargetAll) {
          players[field.activePlayerIndex].action = {
            type: 'useItem',
            itemId: itemId,
            target: field.activePlayerIndex
          };
          advanceToNextPlayer();
        } else {
          field.targetPlayerIndex = field.activePlayerIndex;
          field.menuState = 'target_player_item';
          draw();
        }
      } else {
        if (isTargetAll) {
          players[field.activePlayerIndex].action = {
            type: 'throwItem',
            itemId: itemId,
            target: 0
          };
          advanceToNextPlayer();
        } else {
          field.targetEnemyIndex = enemies.findIndex(e => e.hp > 0);
          field.menuState = 'target_enemy_item';
          draw();
        }
      }
    }
  });
}

export function onInput(input) {
  // 结算面板等待确认时，确认键只用于关闭面板
  if (input === 'blank' && confirmPanel()) return;

  if (field.phase !== 'select') {
    return;
  }

  // 快捷键处理：处理选择行动阶段的各种快捷按键操作
  const activePlayer = players[field.activePlayerIndex];
  if (activePlayer && activePlayer.hp > 0) {
    switch (input) {
      case 'q': {
        // 逃跑
        playSound(29);
        activePlayer.action = {
          type: 'flee'
        };
        advanceToNextPlayer();
        draw();
        return;
      }
      case 'd': {
        // 防御
        playSound(29);
        activePlayer.action = {
          type: 'defend'
        };
        advanceToNextPlayer();
        draw();
        return;
      }
      case 's': {
        // 查看状态
        playSound(29);
        ESC.onStatus();
        draw();
        return;
      }
      case 'a': {
        // 自动普通攻击 (围攻)
        playSound(29);
        const targetIdx = enemies.findIndex(e => e.hp > 0);
        if (targetIdx !== -1) {
          for (let i = field.activePlayerIndex; i < players.length; i++) {
            if (players[i].hp > 0) {
              players[i].action = {
                type: 'attack',
                target: targetIdx
              };
            }
          }
          runActionPhase();
        }
        draw();
        return;
      }
      case 'w': {
        // 投掷物品
        playSound(29);
        openItemMenuForActivePlayer(4);
        draw();
        return;
      }
      case 'e': {
        // 使用物品
        playSound(29);
        openItemMenuForActivePlayer(1);
        draw();
        return;
      }
      case 'r': {
        // 重复上次攻击
        if (activePlayer.lastAction) {
          let valid = true;
          const act = { ...activePlayer.lastAction };
          
          if (act.type === 'attack') {
            if (act.target >= enemies.length || enemies[act.target].hp <= 0) {
              act.target = enemies.findIndex(e => e.hp > 0);
            }
            if (act.target === -1) {
              valid = false;
            }
          } else if (act.type === 'magic') {
            const magicId = act.magicId;
            const itemObj = state.items[magicId];
            if (!itemObj) {
              valid = false;
            } else {
              const magicNumber = itemObj.roleId;
              const magic = state.magics[magicNumber];
              if (!magic || activePlayer.mp < magic.wCostMP) {
                valid = false;
              } else {
                const isToEnemy = isAttackMagic(magic);
                const isTargetAll = isGroupMagic(magic);
                if (!isTargetAll) {
                  if (isToEnemy) {
                    if (act.target >= enemies.length || enemies[act.target].hp <= 0) {
                      act.target = enemies.findIndex(e => e.hp > 0);
                    }
                    if (act.target === -1) {
                      valid = false;
                    }
                  } else {
                    const isRevival = canReviveWith(magicId);
                    if (act.target >= players.length || (players[act.target].hp <= 0 && !isRevival)) {
                      act.target = field.activePlayerIndex;
                    }
                  }
                }
              }
            }
          } else if (act.type === 'useItem' || act.type === 'throwItem') {
            const itemId = act.itemId;
            const ownItems = state.ownItems || [];
            const idx = ownItems.indexOf(itemId);
            if (idx === -1) {
              valid = false;
            } else {
              const itemObj = state.items[itemId];
              const isTargetAll = (itemObj.flags & 16) !== 0;
              if (!isTargetAll) {
                if (act.type === 'throwItem') {
                  if (act.target >= enemies.length || enemies[act.target].hp <= 0) {
                    act.target = enemies.findIndex(e => e.hp > 0);
                  }
                  if (act.target === -1) {
                    valid = false;
                  }
                } else {
                  const isRevival = canReviveWith(itemId);
                  if (act.target >= players.length || (players[act.target].hp <= 0 && !isRevival)) {
                    act.target = field.activePlayerIndex;
                  }
                }
              }
            }
          } else if (act.type === 'defend' || act.type === 'flee') {
            // 防御和逃跑动作始终有效
          } else {
            valid = false;
          }
          
          if (valid) {
            playSound(29);
            activePlayer.action = act;
            advanceToNextPlayer();
          } else {
            playSound(31);
          }
        } else {
          playSound(31);
        }
        draw();
        return;
      }
      case 'f': {
        // 步骤 0.1：拦截封印状态，禁止使用仙术
      const player = players[field.activePlayerIndex];
      const role = state.roles[player.index];
      if (role && role.status && role.status[3] > 0) {
        playSound(31);
        return;
      }

      // 使用最强法术（除“酒神”和“乾坤一掷”外）
      let bestMagicId = -1;
        let maxDamage = -1;
        let bestMagic = null;
        
        if (activePlayer.magics && activePlayer.magics.length > 0) {
          activePlayer.magics.forEach(magicId => {
            if (isBacchusOrMoneyThrow(magicId)) return;
            const itemObj = state.items[magicId];
            if (!itemObj) return;
            const magicNumber = itemObj.roleId;
            const magic = state.magics[magicNumber];
            if (!magic) return;
            
            const isToEnemy = isAttackMagic(magic);
            if (isToEnemy) {
              const damage = magic.wBaseDamage || 0;
              if (damage > maxDamage) {
                maxDamage = damage;
                bestMagicId = magicId;
                bestMagic = magic;
              }
            }
          });
        }
        
        if (bestMagicId !== -1 && bestMagic) {
          if (activePlayer.mp >= bestMagic.wCostMP) {
            playSound(29);
            const isTargetAll = isGroupMagic(bestMagic);
            if (isTargetAll) {
              activePlayer.action = {
                type: 'magic',
                magicId: bestMagicId,
                target: 0
              };
              advanceToNextPlayer();
            } else {
              activePlayer.pendingMagic = bestMagicId;
              field.targetEnemyIndex = enemies.findIndex(e => e.hp > 0);
              if (field.targetEnemyIndex !== -1) {
                field.menuState = 'target_magic';
              }
            }
            draw();
            return;
          }
        }
        
        // 如果真气不足或没有攻击法术，采用一般攻击
        playSound(29);
        field.targetEnemyIndex = enemies.findIndex(e => e.hp > 0);
        if (field.targetEnemyIndex !== -1) {
          field.menuState = 'target';
        }
        draw();
        return;
      }
    }
  }

  if (field.menuState === 'main') {
    // 菜单选择模式
    switch (input) {
      case 'up':
        field.selectedAction = 0; // 攻击
        break;
      case 'left':
        field.selectedAction = 1; // 法术
        break;
      case 'right':
        field.selectedAction = 2; // 合击
        break;
      case 'down':
        field.selectedAction = 3; // 更多
        break;
      case 'blank': // 确认
        if (field.selectedAction === 0) {
          // 进入选择目标敌人状态，初始化为第一个活着的敌人
          field.targetEnemyIndex = enemies.findIndex(e => e.hp > 0);
          if (field.targetEnemyIndex !== -1) {
            field.menuState = 'target';
            playSound(29);
          }
        } else if (field.selectedAction === 1) {
          // 确认进入法术选择：拦截封印状态，禁止使用仙术
          const player = players[field.activePlayerIndex];
          const role = state.roles[player.index];
          if (role && role.status && role.status[3] > 0) {
            playSound(31);
            return;
          }

          if (player.magics && player.magics.length > 0) {
            field.selectedMagicIndex = 0;
            field.magicScrollRow = 0;
            field.menuState = 'magic';
            playSound(29);
          } else {
            playSound(31);
          }
        } else if (field.selectedAction === 2) {
          // 确认合击：判定释放合击门槛
          const player = players[field.activePlayerIndex];
          const healthyNumber = players.filter(isHealthy).length;

          if (isHealthy(player) && healthyNumber > 1) {
            field.targetEnemyIndex = enemies.findIndex(e => e.hp > 0);
            if (field.targetEnemyIndex !== -1) {
              field.menuState = 'coop_target';
              playSound(29);
            }
          } else {
            playSound(31);
          }
        } else if (field.selectedAction === 3) {
          // 确认进入“更多”二级菜单
          field.selectedMoreIndex = 0;
          field.menuState = 'more';
          playSound(29);
        }
        break;
      case 'ESC':
        // 回退选择上一个人的指令，并跳过不受控的角色
        if (field.activePlayerIndex > 0) {
          do {
            field.activePlayerIndex--;
          } while (field.activePlayerIndex >= 0 && !isControllable(players[field.activePlayerIndex]));

          if (field.activePlayerIndex >= 0) {
            players[field.activePlayerIndex].action = null;
          } else {
            field.activePlayerIndex = players.findIndex(isControllable);
            if (field.activePlayerIndex === -1) {
              field.activePlayerIndex = 0;
            }
          }
        }
        break;
    }
  } else if (field.menuState === 'target') {
    // 目标选择模式
    switch (input) {
      case 'left':
      case 'up': {
        // 上一个活着的敌人
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx - 1 + enemies.length) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        break;
      }
      case 'right':
      case 'down': {
        // 下一个活着的敌人
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx + 1) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        break;
      }
      case 'blank': // 确认攻击此目标
        players[field.activePlayerIndex].action = {
          type: 'attack',
          target: field.targetEnemyIndex
        };
        advanceToNextPlayer();
        break;
      case 'ESC': // 取消选择，返回指令菜单
        field.menuState = 'main';
        break;
    }
  } else if (field.menuState === 'coop_target') {
    // 合击选择目标敌人
    switch (input) {
      case 'left':
      case 'up': {
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx - 1 + enemies.length) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        playSound(29);
        break;
      }
      case 'right':
      case 'down': {
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx + 1) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        playSound(29);
        break;
      }
      case 'blank': { // 确认释放合击
        players[field.activePlayerIndex].action = {
          type: 'coop',
          target: field.targetEnemyIndex
        };
        // 扣除本回合其他队员的行动权
        for (let j = field.activePlayerIndex + 1; j < players.length; j++) {
          if (players[j].hp > 0 && isControllable(players[j])) {
            players[j].action = { type: 'pass' };
          }
        }
        playSound(29);
        runActionPhase();
        break;
      }
      case 'ESC':
        field.menuState = 'main';
        playSound(30);
        break;
    }
  } else if (field.menuState === 'magic') {
    // 队员法术网格 (3列) 翻滚选择
    const player = players[field.activePlayerIndex];
    switch (input) {
      case 'left':
        if (field.selectedMagicIndex > 0) {
          field.selectedMagicIndex--;
          playSound(29);
        }
        break;
      case 'right':
        if (field.selectedMagicIndex < player.magics.length - 1) {
          field.selectedMagicIndex++;
          playSound(29);
        }
        break;
      case 'up':
        if (field.selectedMagicIndex >= 3) {
          field.selectedMagicIndex -= 3;
          playSound(29);
        }
        break;
      case 'down':
        if (field.selectedMagicIndex + 3 < player.magics.length) {
          field.selectedMagicIndex += 3;
          playSound(29);
        }
        break;
      case 'ESC':
        field.menuState = 'main';
        playSound(30);
        break;
      case 'blank': {
        const magicId = player.magics[field.selectedMagicIndex];
        const itemObj = state.items[magicId];
        if (!itemObj) break;

        const magicNumber = itemObj.roleId; // 仙术编号对应 rgwData[0] (roleId)
        const magic = state.magics[magicNumber];
        if (!magic) break;

        // MP 判定，不够时播放错误音
        if (player.mp < magic.wCostMP) {
          playSound(31);
          break;
        }

        playSound(29);

        // 判定目标类型：
        // wType: 
        // 0: 攻击单体敌方, 1: 攻击全体敌方, 2: 攻击全体敌方全屏, 3: 攻击全体敌方战场, 4: 治疗单体我方, 5: 治疗全体我方, 8: 治疗单体我方, 9: 攻击全体敌方召唤
        const isToEnemy = isAttackMagic(magic);
        const isTargetAll = isGroupMagic(magic);

        player.pendingMagic = magicId;

        if (isTargetAll) {
          // 全体法术 (攻击敌全体或治疗我全体)：无需手动选目标，直接确认施法
          player.action = {
            type: 'magic',
            magicId: magicId,
            target: isToEnemy ? 0 : field.activePlayerIndex // 用默认索引填充，结算时会自动指向全体
          };
          advanceToNextPlayer();
        } else {
          // 单体法术：分为单体对敌和单体对我
          if (isToEnemy) {
            field.targetEnemyIndex = enemies.findIndex(e => e.hp > 0);
            if (field.targetEnemyIndex !== -1) {
              field.menuState = 'target_magic';
            }
          } else {
            // 对我单体：进入我方单体选择状态，初始化为施法者自己
            field.targetPlayerIndex = field.activePlayerIndex;
            field.menuState = 'target_player_magic';
          }
        }
        break;
      }
    }
  } else if (field.menuState === 'target_magic') {
    // 攻击性单体法术选择目标敌人
    switch (input) {
      case 'left':
      case 'up': {
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx - 1 + enemies.length) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        break;
      }
      case 'right':
      case 'down': {
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx + 1) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        break;
      }
      case 'blank':
        players[field.activePlayerIndex].action = {
          type: 'magic',
          magicId: players[field.activePlayerIndex].pendingMagic,
          target: field.targetEnemyIndex
        };
        advanceToNextPlayer();
        break;
      case 'ESC':
        field.menuState = 'magic';
        break;
    }
  } else if (field.menuState === 'target_player_magic') {
    // 治疗/状态类单体法术选择我方队员
    const isRevival = canReviveWith(players[field.activePlayerIndex].pendingMagic);
    switch (input) {
      case 'left':
      case 'up': {
        let idx = field.targetPlayerIndex;
        do {
          idx = (idx - 1 + players.length) % players.length;
        } while (players[idx].hp <= 0 && !isRevival && idx !== field.targetPlayerIndex);
        field.targetPlayerIndex = idx;
        break;
      }
      case 'right':
      case 'down': {
        let idx = field.targetPlayerIndex;
        do {
          idx = (idx + 1) % players.length;
        } while (players[idx].hp <= 0 && !isRevival && idx !== field.targetPlayerIndex);
        field.targetPlayerIndex = idx;
        break;
      }
      case 'blank':
        players[field.activePlayerIndex].action = {
          type: 'magic',
          magicId: players[field.activePlayerIndex].pendingMagic,
          target: field.targetPlayerIndex
        };
        advanceToNextPlayer();
        break;
      case 'ESC':
        field.menuState = 'magic';
        break;
    }
  } else if (field.menuState === 'more') {
    // “更多”菜单操作模式
    switch (input) {
      case 'up':
        field.selectedMoreIndex = (field.selectedMoreIndex - 1 + 5) % 5;
        playSound(29);
        break;
      case 'down':
        field.selectedMoreIndex = (field.selectedMoreIndex + 1) % 5;
        playSound(29);
        break;
      case 'ESC':
        field.menuState = 'main';
        field.selectedAction = 3;
        playSound(30);
        break;
      case 'blank':
        playSound(29);
        if (field.selectedMoreIndex === 0) {
          // 围攻 (Coop/Auto attack)
          const targetIdx = enemies.findIndex(e => e.hp > 0);
          if (targetIdx !== -1) {
            for (let i = field.activePlayerIndex; i < players.length; i++) {
              if (players[i].hp > 0) {
                players[i].action = {
                  type: 'attack',
                  target: targetIdx
                };
              }
            }
            runActionPhase();
          }
        } else if (field.selectedMoreIndex === 1) {
          // 道具 (Item)
          field.selectedMoreItemIndex = 0;
          field.menuState = 'more_item';
        } else if (field.selectedMoreIndex === 2) {
          // 防御 (Defend)
          players[field.activePlayerIndex].action = {
            type: 'defend'
          };
          advanceToNextPlayer();
        } else if (field.selectedMoreIndex === 3) {
          // 逃跑 (Flee)
          players[field.activePlayerIndex].action = {
            type: 'flee'
          };
          advanceToNextPlayer();
        } else if (field.selectedMoreIndex === 4) {
          // 状态 (Status)
          ESC.onStatus();
        }
        break;
    }
  } else if (field.menuState === 'more_item') {
    // 道具子操作菜单：使用/投掷
    switch (input) {
      case 'up':
      case 'down':
        field.selectedMoreItemIndex = (field.selectedMoreItemIndex + 1) % 2;
        playSound(29);
        break;
      case 'ESC':
        field.menuState = 'more';
        field.selectedMoreIndex = 1;
        playSound(30);
        break;
      case 'blank':
        playSound(29);
        if (field.selectedMoreItemIndex === 0) {
          openItemMenuForActivePlayer(1); // 1: 使用
        } else {
          openItemMenuForActivePlayer(4); // 4: 投掷
        }
        break;
    }
  } else if (field.menuState === 'target_player_item') {
    // 使用道具选择我方单体目标
    const isRevival = canReviveWith(players[field.activePlayerIndex].pendingItem);
    switch (input) {
      case 'left':
      case 'up': {
        let idx = field.targetPlayerIndex;
        do {
          idx = (idx - 1 + players.length) % players.length;
        } while (players[idx].hp <= 0 && !isRevival && idx !== field.targetPlayerIndex);
        field.targetPlayerIndex = idx;
        break;
      }
      case 'right':
      case 'down': {
        let idx = field.targetPlayerIndex;
        do {
          idx = (idx + 1) % players.length;
        } while (players[idx].hp <= 0 && !isRevival && idx !== field.targetPlayerIndex);
        field.targetPlayerIndex = idx;
        break;
      }
      case 'blank':
        players[field.activePlayerIndex].action = {
          type: 'useItem',
          itemId: players[field.activePlayerIndex].pendingItem,
          target: field.targetPlayerIndex
        };
        advanceToNextPlayer();
        break;
      case 'ESC':
        openItemMenuForActivePlayer(1);
        break;
    }
  } else if (field.menuState === 'target_enemy_item') {
    // 投掷道具选择敌方单体目标
    switch (input) {
      case 'left':
      case 'up': {
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx - 1 + enemies.length) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        break;
      }
      case 'right':
      case 'down': {
        let idx = field.targetEnemyIndex;
        do {
          idx = (idx + 1) % enemies.length;
        } while (enemies[idx].hp <= 0 && idx !== field.targetEnemyIndex);
        field.targetEnemyIndex = idx;
        break;
      }
      case 'blank':
        players[field.activePlayerIndex].action = {
          type: 'throwItem',
          itemId: players[field.activePlayerIndex].pendingItem,
          target: field.targetEnemyIndex
        };
        advanceToNextPlayer();
        break;
      case 'ESC':
        openItemMenuForActivePlayer(4);
        break;
    }
  }

  draw();
}

// ---- 行动 ----

// 让命中结果生效：扣体力、飘字、音效，物理攻击还会打醒昏睡的目标。targets 为双方成员数组之一
function applyHits(targets, hits, { isPhysical = false, deathSoundKey = 'deathSound' } = {}) {
  for (const { index, damage, hp } of hits) {
    const target = targets[index];
    const isPlayer = targets === players;
    if (isPlayer) setPlayerHp(target, hp);
    else target.hp = hp;

    const status = isPlayer ? getStatus(target) : target.status;
    if (isPhysical && hasStatus(status, STATUS.sleep)) {
      delete status[STATUS.sleep];
      console.log(`[Status] ${target.name} 受物理攻击，昏睡状态解除`);
    }
    addDamagePopup(target, damage, isPlayer);
    if (hp <= 0) playSoundIfAny(target[deathSoundKey]);
  }
}

// 依次执行本回合所有行动，然后进入下一回合或结算
async function runActionPhase() {
  players.forEach(p => {
    if (p.hp > 0 && p.action) p.lastAction = { ...p.action }; // 供 R 键重复
    p.isDefending = false;
  });
  field.showCommandUI = false;
  field.phase = 'action';
  state.uiMode = 'block';
  draw();

  await runPoisons();

  for (const { type, index } of rollTurnOrder(players, enemies, Math.random)) {
    if (checkBattleEnd()) break;
    if (type === 'enemy') {
      if (enemies[index].hp > 0) await runEnemyAction(index);
    } else if (players[index].hp > 0) {
      await runPlayerAction(index); // 逃跑成功时已进入结算，下一次检查会结束循环
    }
  }

  if (!checkBattleEnd()) await beginNextTurn();
}

async function beginNextTurn() {
  players.forEach(p => {
    const status = getStatus(p);
    if (p.hp > 0 && status) state.roles[p.index].status = tickStatus(status);
  });
  enemies.forEach(e => {
    if (e.hp > 0 && e.status) e.status = tickStatus(e.status);
  });
  for (const enemy of enemies) await runEnemyTurnStartScript(enemy);

  field.phase = 'select';
  field.selectedAction = 0;
  field.menuState = 'main';
  if (!beginSelection()) {
    runActionPhase();
    return;
  }
  field.turn++;
  showCommands();
}

async function runEnemyTurnStartScript(enemy) {
  if (enemy.hp > 0 && enemy.wScriptOnTurnStart) {
    enemy.wScriptOnTurnStart = await Script.runTriggerScript(enemy.wScriptOnTurnStart, enemy, 'enemy');
  }
}

// 出手前结算双方的中毒：伤害由毒的脚本决定
async function runPoisons() {
  const run = async (poisons, scriptKey, target, type) => {
    for (const poisonId of poisons) {
      const scriptId = state.items[poisonId]?.[scriptKey];
      if (!(scriptId > 0)) continue;
      console.log(`[Poison] 结算毒素 ID ${poisonId}, 脚本 ID ${scriptId}`);
      await Script.runTriggerScript(scriptId, target, type);
    }
  };
  const showLoss = async (actor, hpBefore) => {
    if (actor.hp < hpBefore) addDamagePopup(actor, hpBefore - actor.hp, players.includes(actor));
    if (actor.hp <= 0) playSoundIfAny(actor.deathSound);
    draw();
    await sleep(400);
  };

  for (const player of players) {
    const role = state.roles[player.index];
    if (player.hp <= 0 || !role?.poisons?.length) continue;
    const hpBefore = player.hp;
    await run(role.poisons, 'useScr', role, 'role');
    player.hp = role.hp;
    if (player.hp === hpBefore) continue;
    await showLoss(player, hpBefore);
    await runInjuryScripts(player, hpBefore);
  }
  for (const enemy of enemies) {
    if (enemy.hp <= 0 || !enemy.poisons?.length) continue;
    const hpBefore = enemy.hp;
    await run(enemy.poisons, 'equScr', enemy, 'enemy');
    if (enemy.hp !== hpBefore) await showLoss(enemy, hpBefore);
  }
}

// 我方受伤后：倒下时触发队友的脚本，体力首次低于两成时触发自己的濒死脚本
async function runInjuryScripts(player, hpBefore) {
  const dyingLine = player.maxHp / 5;
  if (player.hp <= 0 && hpBefore > 0) {
    for (const friend of players) {
      if (friend.index === player.index || friend.hp <= 0 || !friend.wScriptOnFriendDeath) continue;
      friend.wScriptOnFriendDeath = await Script.runTriggerScript(friend.wScriptOnFriendDeath, friend, 'player');
    }
  } else if (player.hp > 0 && player.hp < dyingLine && hpBefore >= dyingLine && player.wScriptOnDying) {
    player.wScriptOnDying = await Script.runTriggerScript(player.wScriptOnDying, player, 'player');
  }
}

// ---- 我方行动 ----

// 累计修行次数，胜利后按占比换成对应能力的成长
function countTraining(player, key, amount) {
  player[key] = (player[key] || 0) + amount;
}

const rollTrainingAmount = () => Math.floor(Math.random() * 2) + 2;

async function runPlayerAction(index) {
  const player = players[index];
  const action = player.action;
  switch (action?.type) {
    case 'confused':
      await runConfusedAttack(index);
      break;
    case 'attack': {
      const targetIndex = retarget(enemies, action.target);
      if (targetIndex === -1) break;
      countTraining(player, 'rgAttackExp', 1);
      countTraining(player, 'rgHealthExp', rollTrainingAmount());
      await runPlayerAttack(player, targetIndex);
      break;
    }
    case 'defend':
      player.isDefending = true;
      countTraining(player, 'rgDefenseExp', 2);
      await playGuard(player);
      break;
    case 'flee':
      await runFlee(player);
      break;
    case 'useItem':
      await runUseItem(player, action);
      break;
    case 'throwItem':
      await runThrowItem(player, action);
      break;
    case 'magic':
      state.activePlayer = player;
      countTraining(player, 'rgMagicExp', rollTrainingAmount());
      countTraining(player, 'rgMagicPowerExp', 1);
      await runPlayerMagic(index, action);
      break;
    case 'coop':
      await runCoop(player, action);
      break;
  }
}

async function runPlayerAttack(player, targetIndex) {
  const role = state.roles[player.index];
  const attackAll = !!role?.attackAll;
  const strikes = rollPlayerAttack({ player, status: role?.status, attackAll, enemies, targetIndex }, Math.random);

  playSoundIfAny(player.attackSound);
  if (!attackAll) await playApproach(player, enemies[targetIndex]);

  for (const { critical, hits } of strikes) {
    if (attackAll) await playSweep(player);
    else playSlash(player, enemies[targetIndex]);
    if (hits.length === 0) continue;

    if (critical && !attackAll) playSoundIfAny(player.criticalSound);
    const recover = await playRecoil(hits.map(({ index }) => enemies[index]));
    if (critical && attackAll) playSoundIfAny(player.criticalSound);
    applyHits(enemies, hits, { isPhysical: true });
    recover();
    draw();
    await sleep(250);
  }

  restorePlayerFrame(player);
  draw();
  await sleep(100);
}

// 混乱：攻击随机一名队友，没有队友则发呆
async function runConfusedAttack(index) {
  const player = players[index];
  const targetIndex = pickRandomTarget(players, Math.random, index);
  if (targetIndex === -1) {
    player.currentFrame = 0;
    draw();
    await sleep(200);
    return;
  }

  const target = players[targetIndex];
  const hpBefore = target.hp;
  const hit = rollConfusedAttack(player, players, targetIndex, Math.random);
  await playConfusedLunge(player, target);
  const recover = await playRecoil([target]);
  applyHits(players, [hit], { isPhysical: true });
  recover();
  restorePlayerFrame(target);
  restorePlayerFrame(player);
  draw();
  await sleep(400);
  await runInjuryScripts(target, hpBefore);
}

async function runFlee(player) {
  const isBoss = state.currentBattle?.isBoss || state.isBossBattle || false;
  if (isBoss) playSound(31);
  if (rollFlee(player.fleeRate, enemies, isBoss, Math.random)) {
    await escape();
  } else {
    countTraining(player, 'rgFleeExp', 2);
    await playEscapeFailure(player);
  }
}

// 全队逃离战斗
export async function escape() {
  await playPartyEscape();
  endBattle(RESULT.escaped);
}

function removeOwnItem(itemId) {
  const index = (state.ownItems || []).indexOf(itemId);
  if (index !== -1) state.ownItems.splice(index, 1);
}

// 使用道具：效果由道具脚本作用于角色数据，之后同步回战斗成员
async function runUseItem(player, { itemId, target }) {
  const item = state.items[itemId];
  if (!item) return;
  removeOwnItem(itemId);
  await playUseItem(player);
  if (item.useScr) await Script.runTriggerScript(item.useScr, state.roles[players[target].index], 'item');

  players.forEach(p => {
    const role = state.roles[p.index];
    if (role) Object.assign(p, { hp: role.hp, mp: role.mp });
    restorePlayerFrame(p);
  });
  draw();
  await sleep(400);
}

async function runThrowItem(player, { itemId, target }) {
  const item = state.items[itemId];
  if (!item) return;
  removeOwnItem(itemId);
  state.activePlayer = player;
  await playUseItem(player);
  if (item.dropScr) await Script.runTriggerScript(item.dropScr, enemies[target], 'item');
  restorePlayerFrame(player);
  draw();
  await sleep(400);
}

// 运行施法脚本，返回施法是否成功
async function runCastScript(player, { useScr }) {
  state.scriptSuccess = true;
  if (useScr > 0) await Script.runTriggerScript(useScr, state.roles[player.index], 'magic');
  return state.scriptSuccess !== false;
}

async function runPlayerMagic(index, { magicId, target }) {
  const player = players[index];
  const magic = getMagic(magicId);
  if (!magic) return;
  const { x, y } = player;

  player.mp = Math.max(0, player.mp - magic.wCostMP);
  const role = state.roles[player.index];
  if (role) role.mp = player.mp;

  await showPlayerPreMagicAnim(index);
  if (isAttackMagic(magic)) await castOnEnemies(player, magic, retarget(enemies, target));
  else await castOnPlayers(player, magic, target);

  Object.assign(player, { x, y });
  restorePlayerFrame(player);
  draw();
}

async function castOnEnemies(player, magic, targetIndex) {
  const item = state.items[magic.id];
  state.activeTargetIdx = targetIndex;
  if (targetIndex === -1 || !await runCastScript(player, item)) return;

  await playMagicEffect(magic, player, enemies[targetIndex]);
  if (item.equScr > 0) await Script.runTriggerScript(item.equScr, enemies[targetIndex], 'magic');

  // 飞龙探云手等辅助仙术没有基础伤害，效果全在脚本里
  if (intToShort(magic.wBaseDamage) > 0) {
    await hitEnemiesWithMagic(magic, getMagicTargets(magic, targetIndex), player.magicStrength);
  }
  draw();
  await sleep(400);
}

const getMagicTargets = (magic, targetIndex) =>
  getAliveIndexes(enemies).filter((index) => hitsEveryone(magic) || index === targetIndex);

// 结算法术伤害并播放受击
// 注意：敌人数据里并没有 wDeathSound（见 start），所以法术击倒敌人时一直没有死亡音效，这里保持原样
async function hitEnemiesWithMagic(magic, targetIndexes, strength, { withLevel = false, deathSoundKey = 'wDeathSound' } = {}) {
  const hits = rollMagicHits({ strength, enemies, targetIndexes, magic, battlefield: getBattlefield(), withLevel }, Math.random);
  const recover = await playRecoil(targetIndexes.map((index) => enemies[index]));
  applyHits(enemies, hits, { deathSoundKey });
  recover();
}

async function castOnPlayers(player, magic, target) {
  const item = state.items[magic.id];
  const isRevival = canReviveWith(magic.id);
  const isGroup = magic.wType === 5;
  const targetIndex = isRevival || isGroup ? target : retarget(players, target);
  if (targetIndex === -1 || !await runCastScript(player, item)) return;

  await playMagicEffect(magic, player, players[targetIndex]);
  if (item.equScr > 0) await Script.runTriggerScript(item.equScr, state.roles[players[targetIndex].index], 'magic');

  const canHeal = (index) => players[index].hp > 0 || isRevival;
  const targetIndexes = isGroup ? getAliveIndexes(players) : [targetIndex].filter(canHeal);
  healPlayers(targetIndexes, calcRecovery(player.magicStrength, magic.wBaseDamage));
  draw();
  await sleep(400);
}

function healPlayers(targetIndexes, amount) {
  for (const index of targetIndexes) {
    const player = players[index];
    setPlayerHp(player, Math.min(player.maxHp, player.hp + amount));
    restorePlayerFrame(player);
    addDamagePopup(player, amount, true);
  }
}

// 合击：所有健康的队员各消耗体力，合力放出一个法术；只剩一人时改为普通攻击
async function runCoop(player, { target }) {
  const magic = getMagic(state.roles[player.index]?.cooperativeMagic);
  if (!magic) return;
  state.activePlayer = player;

  const contributors = players.filter(isHealthy);
  const targetIndex = retarget(enemies, target);
  if (contributors.length <= 1) {
    if (targetIndex !== -1) await runPlayerAttack(player, targetIndex);
    return;
  }

  contributors.forEach(p => setPlayerHp(p, Math.max(1, p.hp - magic.wCostMP)));
  const recover = await playCoopReady(contributors);
  state.activeTargetIdx = targetIndex;
  if (targetIndex !== -1) {
    await playMagicEffect(magic, player, enemies[targetIndex]);
    const targetIndexes = magic.wType === 3 ? getAliveIndexes(enemies) : getMagicTargets(magic, targetIndex);
    await hitEnemiesWithMagic(magic, targetIndexes, calcCoopStrength(contributors), { withLevel: true });
  }
  recover();
  draw();
  await sleep(400);
}

// ---- 敌方行动 ----

async function runEnemyAction(index) {
  const enemy = enemies[index];
  if (enemy.wScriptOnReady) {
    enemy.wScriptOnReady = await Script.runTriggerScript(enemy.wScriptOnReady, enemy, 'enemy');
  }
  // 准备脚本可能让敌人倒下或直接结束战斗
  if (enemy.hp <= 0 || checkBattleEnd()) return;

  if (hasStatus(enemy.status, STATUS.paralyzed) || hasStatus(enemy.status, STATUS.sleep)) {
    console.log(`[Status] 敌人 #${index} 处于定身/昏睡状态，无法行动`);
    return;
  }
  const isConfused = hasStatus(enemy.status, STATUS.confused); // 混乱时攻击同伴，没有同伴则不行动
  const targetIndex = isConfused ? pickRandomTarget(enemies, Math.random, index) : pickRandomTarget(players, Math.random);
  if (targetIndex === -1) return;

  state.fEnemyMoving = true;
  try {
    if (isConfused) await runEnemyAttackOnAlly(enemy, targetIndex);
    else await runEnemyAttack(enemy, targetIndex);
  } finally {
    state.fEnemyMoving = false;
  }
}

async function runEnemyAttack(enemy, targetIndex) {
  const magic = rollEnemyUsesMagic(enemy, Math.random) && getMagic(enemy.wMagic);
  if (magic) {
    await runEnemyMagic(enemy, magic, targetIndex);
    return;
  }

  const target = players[targetIndex];
  const hpBefore = target.hp;
  const hit = rollEnemyAttack(enemy, players, targetIndex, Math.random);
  const reset = await playEnemyLunge(enemy, target);
  const recover = await playRecoil([target]);
  applyHits(players, [hit], { isPhysical: true });
  recover();
  restorePlayerFrame(target);
  draw();
  await sleep(250);

  await runInjuryScripts(target, hpBefore);
  reset();
  draw();
  await sleep(100);
}

async function runEnemyAttackOnAlly(enemy, targetIndex) {
  const target = enemies[targetIndex];
  const hit = rollEnemyAttack(enemy, enemies, targetIndex, Math.random);
  const reset = await playEnemyLunge(enemy, target);
  const recover = await playRecoil([target]);
  applyHits(enemies, [hit], { isPhysical: true });
  recover();
  reset();
  draw();
  await sleep(400);
}

async function runEnemyMagic(enemy, magic, targetIndex) {
  const reset = await playEnemyChant(enemy, magic);
  await playMagicEffect(magic, enemy, players[targetIndex]);

  const targetIndexes = getAliveIndexes(players).filter((index) => hitsEveryone(magic) || index === targetIndex);
  const getGuard = (index) => {
    const role = state.roles[players[index].index];
    return { status: role.status, stats: getRoleStats(role, state) };
  };
  const hits = rollEnemyMagicHits({ enemy, players, targetIndexes, getGuard, magic, battlefield: getBattlefield() }, Math.random);
  const targets = targetIndexes.map((index) => players[index]);
  const recover = await playRecoil(targets);
  applyHits(players, hits);
  recover();
  targets.forEach(restorePlayerFrame);
  reset();
  draw();
  await sleep(400);
}

// ---- 剧情指令触发的行动 ----

// 所有敌人逃离，战斗结束
export async function enemyEscapeAnim() {
  if (!field.running) return;
  await playEnemiesEscape();
  enemies.forEach(enemy => {
    if (enemy.hp > 0) Object.assign(enemy, { hp: 0, escaped: true });
  });
  await sleep(500);
  await setBattleResult(RESULT.escaped);
}

// 模拟施法：不消耗真气，也不运行施法脚本（还原自 sdlpal 的 PAL_BattleSimulateMagic）
// index 既是施法者也是优先的目标；value 大于 0 时代替仙术的基础伤害
export async function simulateMagic(index, magicId, value) {
  const magic = field.running && getMagic(magicId);
  if (!magic) return;

  const isAttack = isAttackMagic(magic);
  const side = isAttack ? enemies : players;
  const isRevival = !isAttack && canReviveWith(magicId);
  const canTarget = (actor) => actor.hp > 0 || isRevival;
  const findTarget = () => {
    if (side[index] && canTarget(side[index])) return index;
    const fallen = isRevival ? side.findIndex(actor => actor.hp <= 0) : -1;
    return fallen !== -1 ? fallen : side.findIndex(actor => actor.hp > 0);
  };

  const isGroup = isAttack ? hitsEveryone(magic) : magic.wType === 5;
  const targetIndexes = isGroup ? side.flatMap((actor, i) => canTarget(actor) ? [i] : []) : [findTarget()].filter(i => i !== -1);
  if (targetIndexes.length === 0) return;

  const actor = players[index] || players[0];
  await playMagicEffect(magic, actor, side[targetIndexes[0]]);

  const power = value > 0 ? value : magic.wBaseDamage;
  if (intToShort(magic.wBaseDamage) > 0 || value > 0) {
    if (isAttack) await hitEnemiesWithMagic(magic, targetIndexes, power, { deathSoundKey: 'deathSound' });
    else healPlayers(targetIndexes, calcRecovery(actor.magicStrength || 10, power));
  }
  draw();
  await sleep(400);
}

// ---- 胜负与结算 ----

// 脚本指定战斗结果（0x89），立即结束战斗
export async function setBattleResult(result) {
  battleResult = result;
  if (field.running && field.phase !== 'end') await endBattle(result);
}

// 战斗是否已经结束；刚分出胜负时开始结算
function checkBattleEnd() {
  if (!field.running || field.phase === 'end') return true;

  if (battleResult === RESULT.undecided) {
    if (enemies.every(e => e.hp <= 0)) battleResult = RESULT.won;
    else if (players.every(p => p.hp <= 0)) battleResult = RESULT.lost;
    else return false;
  }
  endBattle(battleResult);
  return true;
}

async function endBattle(result) {
  field.showCommandUI = false;
  field.phase = 'end';
  clearTempEffects();
  draw();

  for (const enemy of enemies) {
    if (enemy.wScriptOnBattleEnd) await Script.runTriggerScript(enemy.wScriptOnBattleEnd, enemy, 'enemy');
  }

  if (result === RESULT.won || result === true) {
    if (!state.levelUpMagic) loadLevelUpMagics();
    await showVictory(settleVictory({ players, enemies }, state, Math.random));
  }

  // 只清空战斗用到的画面层。不在这里淡入，因为许多战后脚本自己会淡入（如腐尸战斗 40653）
  field.running = false;
  state.currentMode = 'game';
  state.uiMode = 'operate';
  state.contexts.talk.clearRect(0, 0, 320, 200);
  state.contexts.battle?.clearRect(0, 0, 320, 200);

  // 恢复场景音乐（由 0x43 写入 state.wNumMusic）
  if (state.wNumMusic > 0) {
    console.log(`[Battle] 战斗结束，恢复场景背景音乐 ID: ${state.wNumMusic}`);
    playMusic(state.wNumMusic, true, 0);
  } else {
    stopMusic(1);
  }
}

// 供面板的战斗监测与调试接口读取当前战况
export function getBattleState() {
  if (!field.running) {
    return { isBattleRunning: false };
  }

  return {
    isBattleRunning: true,
    battleId: field.battleId,
    battlefieldId: state.battlefieldId,
    currentMagicEffect: currentMagicEffect,
    turn: field.turn,
    phase: field.phase,
    activePlayerIndex: field.activePlayerIndex,
    players: players.map(p => ({
      index: p.index,
      name: p.name,
      hp: p.hp,
      maxHp: p.maxHp,
      mp: p.mp,
      maxMp: p.maxMp,
      defense: p.defense,
      dexterity: p.dexterity,
      attackStrength: p.attackStrength,
      magicStrength: p.magicStrength,
      fleeRate: p.fleeRate,
      poisonResistance: p.poisonResistance,
      equipments: p.equipments,
      magics: p.magics,
      x: p.x,
      y: p.y,
      currentFrame: p.currentFrame,
      action: p.action,
      spriteData: p.spriteData,
      mgoId: p.mgoId,
      spriteNum: p.spriteNum
    })),
    enemies: enemies.map(e => ({
      id: e.id,
      objId: e.objId,
      name: e.name,
      hp: e.hp,
      maxHp: e.maxHp,
      defense: e.defense,
      dexterity: e.dexterity,
      attackStrength: e.attackStrength,
      level: e.level,
      physicalResistance: e.physicalResistance,
      x: e.x,
      y: e.y,
      currentFrame: e.currentFrame,
      maxIdleFrames: e.maxIdleFrames,
      spriteData: e.spriteData,
      // 对外暴露敌人实时可偷窃物品 ID 和剩余数量
      wStealItem: e.wStealItem,
      nStealItem: e.nStealItem
    }))
  };
}
