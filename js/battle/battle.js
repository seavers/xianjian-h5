// 战斗流程：选择指令 → 按身法轮流行动 → 结算
//
// 每个行动都分三步：先由 js/rules/battleRules.js 算出结果，再由 battleAnim.js 播放动作，
// 在命中的那一刻用 applyHits 让结果生效。规则不碰画面，动画不改数值，两边可以分别修改。
// 法术要等施法脚本与特效结束后才计算，因为脚本可能改变敌人的状态。
import { consumeItem, removeOwnItem } from '../engine/inventory.js';
import { runPoison } from '../engine/poison.js';
import { emit, passGate } from '../engine/probe.js';
import { state } from '../engine/state.js';
import { Script } from '../engine/script.js';
import { loadMkf } from '../resources/loader.js';
import { playMusic, stopMusic } from '../resources/music.js';
import { playSound } from '../resources/sound.js';
import {
  STATUS, calcConfusedAttack, calcCoopStrength, calcEnemyAttackOnAlly, canTargetFallen, getAliveIndexes, hasStatus, hitsEveryone, isAttackMagic, isDisabled, isDying, isSummonMagic, pickRandomTarget, resolveAction, retarget,
  rollAttackEffect, rollEnemyAttack, rollEnemyMagicHits, rollEnemyUsesMagic, rollFlee, rollMagicGuards, rollMagicHits, rollPlayerAttack,
  rollTurnOrder, tickStatus
} from '../rules/battleRules.js';
import { clearAfterBattle } from '../rules/battleReward.js';
import { canAttackAll, getCooperativeMagic, getEquipEffects, getRoleStats } from '../rules/roleStats.js';
import { switchScreen, takeSnapshot } from '../ui/dissolve.js';
import { checkAndFadeIn } from '../ui/fade.js';
import { Talk } from '../ui/talk.js';
import { getWordText } from '../data/words.js';
import { deyj } from '../utils/deyj.js';
import { intToShort } from '../utils/number.js';
import { sleep } from '../utils/timer.js';
import {
  blowEnemies, playApproach, playBlocked, playConfusedLunge, playCoopReady, playEnemiesEscape, playEnemyChant,
  dismissSummon, playAllySlash, playEnemyFlash, playEnemyLunge, playEnemySpread, playEnemyWindup, playEscapeFailure, playGuard, playMagicEffect, playPartyEscape, playPartyGlow as animatePartyGlow,
  playRecoil, playSlash, playSoundIfAny, playSummon, playSweep, playUseItem, restorePlayerFrame, showGuard, showPlayerPreMagicAnim
} from './battleAnim.js';
import { loadBattleFields, loadEnemySlots, loadLevelUpMagics } from './battleData.js';
import { beginSelection, commitAutoAttack, handleCommandInput, onCommandsReady } from './commandInput.js';
import { canCast, getCondition, getMagic, getStatus, isControllable, isHealthy } from './condition.js';
import { createEmptySlot, createEnemy, getEnemyPosition, getEnemyTraits } from './createEnemy.js';
import { pickAutoAction, planTurn } from '../rules/strategy.js';
import { addDamagePopup, draw, resetView } from './battleView.js';
import { enemies, field, players } from './field.js';
import { restParty, settleVictory } from './victory.js';
import { confirmPanel, showVictory } from './victoryView.js';

// 剧情指令经 ctx.battle 使用的其余功能
export { addDamagePopup, blowEnemies, draw, enemies, playMagicEffect, players, restorePlayerFrame };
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
// terminated 为剧情中止或敌人逃走，不结算经验，剧情照常继续；escaped 只表示我方逃跑
const RESULT = { terminated: 0, lost: 1, won: 3, undecided: 1000, escaped: 0xFFFF };
let battleResult = RESULT.undecided;
const MUSIC = { beatBoss: 2, victory: 3 };

// ---- 角色与法术数据 ----

const canUseOnFallen = (itemId) => canTargetFallen(itemId, state);
const getBattlefield = () => state.battleFields?.[state.battlefieldId || 0];

// 对己方使用的仙术：出手更快，被封时改为防御。以道具表中“可对敌使用”的标志为准
const isSupportMagic = (magicId) => (state.items[magicId].flags & 8) === 0;

// 0x92：剧情中为全队施法，之前的脚本已经复活或治疗了队员，发亮之后才显现出来
export const playPartyGlow = (playerIndex) => animatePartyGlow(playerIndex, syncPlayers);

// 脚本只修改角色数据，执行后同步回战斗成员
function syncPlayers() {
  players.forEach((player) => {
    const { hp, mp } = state.roles[player.index];
    Object.assign(player, { hp, mp });
    restorePlayerFrame(player);
  });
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
  const spriteNum = role.tempEffects?.battleSprite ?? (getEquipEffects(role, state).battleSprite || role.spriteNumInBattle);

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

// 离开场景：音乐停下，片刻后拍下眼前的画面，供进入战斗时逐点切换。剧情已把画面淡出时不必切换，返回 null
async function leaveScene() {
  if (state.needToFadeIn) return null;
  stopMusic(1);
  await sleep(200);
  return takeSnapshot();
}

// fleeScriptId 为 0 表示首领战，不能逃跑（见 0x07 指令）；调试时可以不传
export async function start(id, failScriptId, fleeScriptId) {
  field.battleId = id;
  field.isBoss = fleeScriptId === 0;
  battleResult = RESULT.undecided;
  actionPhase = null;

  const scene = await leaveScene();

  // 步骤 1.2：切换为战斗模式，并初始化战斗状态机
  state.currentMode = 'battle';
  state.uiMode = 'block';
  state.fEnemyMoving = false;
  Object.assign(field, {
    running: true,
    hidingTime: 0,
    enemyBlow: 0,
    defeated: [],
    turn: 1,
    order: [],
    phase: 'select',
    showCommandUI: false, // 战前脚本结束后才显示
    menuState: 'main',
    activePlayerIndex: 0,
    selectedAction: 0,
    targetEnemyIndex: 0,
    pendingAction: null,
    isAutoAttack: false,
    wasAutoAttack: false,
    hasCooped: false
  });
  clearTempEffects();
  // 部分战场自带水波纹，战后恢复场景原来的
  field.sceneWave = { screenWave: state.screenWave, waveProgression: state.waveProgression };
  Object.assign(state, { screenWave: loadBattleFields()[state.battlefieldId]?.wScreenWave || 0, waveProgression: 0 });
  resetView(state.battlefieldId);

  // 初始化敌人
  const slots = loadEnemySlots(id);
  enemies.length = 0;
  slots.forEach((objId, i) => enemies.push(objId ? createEnemy(objId, i, slots.length) : createEmptySlot(i)));

  // 初始化玩家角色；上一场倒下的人以 1 点体力参战
  players.length = 0;
  for (const { index } of state.party) {
    const role = state.roles[index];
    if (role.hp > 0) continue;
    role.hp = 1;
    delete role.status?.[STATUS.puppet];
  }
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
      name: getWordText(role.nameId) || `角色 #${role.index}`,
      maxHp: roleStats.maxHp || 100,
      hp: roleStats.hp ?? 100,
      maxMp: roleStats.maxMp || 100,
      mp: roleStats.mp ?? 100,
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
      // 供动画决定姿势：成为傀儡的死者照常站立，濒死或昏睡时蹲下
      get isFallen() { return this.hp <= 0 && !hasStatus(getStatus(this), STATUS.puppet); },
      get isWeak() { return this.hp > 0 && (isDying(this) || hasStatus(getStatus(this), STATUS.sleep)); },
      mgoId: role.tileId || 0, // 保存大地图 MGO 图元 ID
      spriteNum: spriteNum, // 保存战斗贴图包 ID (f.mkf ID)
      attackSound: roleStats.attackSound || defSounds.attack || 0,
      weaponSound: roleStats.weaponSound || defSounds.weapon || 0,
      criticalSound: roleStats.criticalSound || defSounds.critical || 0,
      magicSound: roleStats.magicSound || defSounds.magic || 0,
      deathSound: roleStats.deathSound || defSounds.death || 0,
      dyingSound: roleStats.dyingSound || defSounds.dying || 0,
      // 角色的脚本记在与名字同编号的物件上
      wScriptOnFriendDeath: state.items[role.nameId]?.useScr || 0,
      wScriptOnDying: state.items[role.nameId]?.equScr || 0
    });
  }

  // 确保入战时正确应用角色的状态姿态帧（如倒地死亡或虚弱帧）
  players.forEach(p => restorePlayerFrame(p));

  emit('battleStart', { teamId: id });

  const enemyObjs = enemies.filter(e=>!e.isEmpty).map(e=>({battleId:id,enemyId:e.objId,abcId:e.id}));
  const roles = players.map(p=>({index:p.index,mgoId:p.mgoId,spriteNum:p.spriteNum}));
  console.log(`战斗开启: 敌方队伍 ID ${id}, 成员 ${enemyObjs.length} 个 ${JSON.stringify(enemyObjs)}; 我方成员 ${players.length} 个 ${JSON.stringify(roles)}。我方人员物理攻击动作从 f.mkf 的 spriteNum 精灵包读取，敌方人员物理攻击动作从 abc.mkf 的 abcId 精灵包读取。`);

  // 步骤 1.4：绘制战斗画面的第一帧并启动战斗时钟
  draw();
  if (scene) await switchScreen(scene, takeSnapshot());

  // 播放战斗背景音乐（由 0x45 setFightMusic 预先写入 state.wNumBattleMusic）
  const battleMusicNum = state.wNumBattleMusic || 0;
  if (battleMusicNum > 0) {
    console.log(`[Battle] 开始播放战斗背景音乐 ID: ${battleMusicNum}`);
    playMusic(battleMusicNum, true, 0);
  }

  await checkAndFadeIn();

  // 运行敌人的回合开始脚本
  for (const enemy of [...enemies]) {
    if (checkBattleEnd()) break;
    await runEnemyTurnStartScript(enemy);
  }

  // 战前回合开始脚本执行完毕后，如战斗未结束则显示操作界面；全员无法操作时直接进入行动阶段
  if (field.phase === 'select' && !checkBattleEnd()) {
    if (beginSelection()) showCommands();
    else startActionPhase();
  }

  while (true) {
    if (!field.running) {
      await actionPhase; // 中途结束时行动还在收尾，不等它会串进下一场战斗
      return battleResult;
    }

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
  emit('frame');
}

// ---- 选择指令 ----

onCommandsReady(startActionPhase);

// 自动出招：getStrategy(角色编号) 返回打法，见 rules/strategy.js；null 恢复由玩家操作
let getStrategy = null;
export function setAutoPlay(next) {
  getStrategy = next;
  if (next && field.running && field.showCommandUI) playAutomatically();
}

function playAutomatically() {
  if (getStrategy) planTurn({ players, enemies, data: state }, getStrategy).forEach((action, i) => { if (action) players[i].action = action; });
  else for (const player of players.filter(isControllable)) player.action = pickAutoAction(player, enemies, state, Math.random);
  startActionPhase();
}

function showCommands() {
  if (getStrategy || state.fAutoBattle) {
    playAutomatically();
    return;
  }
  if (field.isAutoAttack) {
    commitAutoAttack();
    return;
  }
  field.showCommandUI = true;
  state.uiMode = 'operate';
  draw();
}

export function onInput(input) {
  // 结算面板等待确认时，确认键只用于关闭面板
  if (input === 'blank' && confirmPanel()) return;

  if (field.isAutoAttack && (input === 'ESC' || input === 'a')) { // 围攻到这一回合为止
    field.isAutoAttack = false;
    draw();
    return;
  }
  if (field.phase === 'select' && field.showCommandUI) handleCommandInput(input);
}

// ---- 行动 ----

// 让命中结果生效：扣体力、飘字、音效，物理攻击还会打醒昏睡的目标。targets 为双方成员数组之一
function applyHits(targets, hits, { isPhysical = false } = {}) {
  emit('hits', { side: targets === players ? 'player' : 'enemy', hits, isPhysical });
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
    if (hp <= 0) playSoundIfAny(target.deathSound);
  }
}

let actionPhase = null; // 正在进行的一轮行动

function startActionPhase() {
  actionPhase = runActionPhase();
}

// 依次执行本回合所有行动，然后进入下一回合或结算
async function runActionPhase() {
  players.forEach(p => {
    if (isControllable(p) && p.action && p.action.type !== 'pass') p.lastAction = { ...p.action }; // 供 R 键重复
    p.isDefending = false;
  });
  field.showCommandUI = false;
  field.phase = 'action';
  field.wasAutoAttack = field.isAutoAttack;
  field.hasCooped = false;
  state.uiMode = 'block';
  draw();

  const fighters = players.map((player) => ({
    ...getCondition(player), dexterity: player.dexterity, action: player.action, isSupport: isSupportAction(player.action)
  }));
  field.order = rollTurnOrder(fighters, enemies, Math.random);
  for (const [position, { type, index }] of field.order.entries()) {
    if (checkBattleEnd()) break;
    field.orderPosition = position;
    if (type === 'player') { // 逃跑成功时已进入结算，下一次检查会结束循环
      const info = { side: type, index, action: players[index].action };
      await runAction(info, () => runPlayerAction(index, info));
    } else if (enemies[index].hp > 0 && field.hidingTime <= 0) { // 我方隐身时敌人不行动
      const info = { side: type, index, action: null }; // 敌人出手时才决定做什么，那时再填
      await runAction(info, () => runEnemyAction(index, info));
    }
  }

  if (!checkBattleEnd()) await beginNextTurn();
}

// 执行一次行动，并在前后告诉探针；暂停与断点会停在行动之前。回合末的中毒结算不是谁的行动，不停
async function runAction(info, run) {
  if (info.side !== 'poison') await passGate('action', info);
  emit('action', info);
  await run();
  emit('actionEnd', info);
}

const isSupportAction = (action) => action?.type === 'magic' && isSupportMagic(action.magicId);

// 回合末：双方的毒发作，各种状态减去一回合，之后敌人执行回合开始的脚本
async function beginNextTurn() {
  players.forEach((player) => { player.isDefending = false; });
  const poisoning = { side: 'poison', index: -1, action: { type: 'poison', poisonId: 0 } };
  await runAction(poisoning, () => runPoisons(poisoning));
  players.forEach(p => {
    const status = getStatus(p);
    if (status) state.roles[p.index].status = tickStatus(status);
    restorePlayerFrame(p); // 醒来、傀儡到期后换回相应的姿势
  });
  enemies.forEach(e => {
    if (e.hp > 0 && e.status) e.status = tickStatus(e.status);
  });
  if (checkBattleEnd()) return;

  if (field.hidingTime > 0) field.hidingTime--;
  if (field.hidingTime === 0) {
    for (const enemy of [...enemies]) await runEnemyTurnStartScript(enemy);
  }
  if (checkBattleEnd()) return;

  field.phase = 'select';
  field.selectedAction = 0;
  field.menuState = 'main';
  if (!beginSelection()) {
    startActionPhase();
    return;
  }
  field.turn++;
  field.order = [];
  emit('battleTurn', { turn: field.turn });
  showCommands();
}

async function runEnemyTurnStartScript(enemy) {
  if (enemy.hp > 0 && enemy.wScriptOnTurnStart) {
    enemy.wScriptOnTurnStart = await Script.runTriggerScript(enemy.wScriptOnTurnStart, enemy, 'enemy');
  }
}

// 结算双方的中毒与寿葫芦的回复：增减多少由毒的脚本决定
async function runPoisons(info) {
  const runAll = async (target, type, poisonIds) => {
    for (const poisonId of poisonIds) {
      info.action = { type: 'poison', poisonId };
      await runPoison(Script, target, type, poisonId);
    }
  };
  const showChange = async (actor) => { // 增减的数字已由毒的脚本显示
    if (actor.hp <= 0) playSoundIfAny(actor.deathSound);
    draw();
    await sleep(400);
  };

  for (const player of players) {
    const role = state.roles[player.index];
    if (player.hp <= 0 || !role) continue;
    const hpBefore = player.hp;
    role.poisons ??= [];
    await runAll(role, 'role', [...role.poisons, ...getEquipEffects(role, state).poisons]);
    player.hp = role.hp;
    if (player.hp === hpBefore) continue;
    await showChange(player);
  }
  for (const enemy of enemies) {
    if (enemy.hp <= 0 || !enemy.poisons?.length) continue;
    const hpBefore = enemy.hp;
    await runAll(enemy, 'enemy', [...enemy.poisons]);
    if (enemy.hp !== hpBefore) await showChange(enemy);
  }
}

// 敌人出手后，我方的反应至多演一段：有人倒下时，负责掩护他的队友发怒；否则由刚跌进濒死的人喊话
// 掩护的人（coveredBy）要在队里、活着，并且没有乱、定、眠。hpBefore 是出手之前各人的体力
async function runInjuryScripts(hpBefore) {
  if (state.fAutoBattle) return;
  const getCover = (player) => players.find(({ index }) => index === state.roles[player.index].coveredBy);

  for (const [i, player] of players.entries()) {
    if (player.hp > 0 || hpBefore[i] <= 0) continue;
    const cover = getCover(player);
    if (!cover || !isControllable(cover) || !cover.wScriptOnFriendDeath) continue;
    cover.wScriptOnFriendDeath = await Script.runTriggerScript(cover.wScriptOnFriendDeath, cover, 'player');
    syncPlayers();
    return;
  }

  for (const [i, player] of players.entries()) {
    const status = getStatus(player);
    if (player.hp <= 0 || !isDying(player) || hpBefore[i] < Math.floor(player.maxHp / 5)) continue;
    if (hasStatus(status, STATUS.sleep) || hasStatus(status, STATUS.confused)) continue;
    const cover = getCover(player);
    if (cover && isDisabled(getStatus(cover))) continue;
    playSoundIfAny(player.dyingSound);
    if (!cover || cover.hp <= 0) continue;
    if (player.wScriptOnDying) {
      player.wScriptOnDying = await Script.runTriggerScript(player.wScriptOnDying, player, 'player');
      syncPlayers();
    }
    return;
  }
}

// ---- 我方行动 ----

// 累计修行次数，胜利后按占比换成对应能力的成长
function countTraining(player, key, amount) {
  player[key] = (player[key] || 0) + amount;
}

const rollTrainingAmount = () => Math.floor(Math.random() * 2) + 2;

async function runPlayerAction(index, info) {
  if (field.hasCooped) { // 全队已经合力放出合击，本回合都不再行动
    info.action = { type: 'pass' };
    return;
  }
  const player = players[index];
  const magic = player.action?.type === 'magic' && getMagic(player.action.magicId);
  const action = resolveAction({
    ...getCondition(player), action: player.action, canCast: magic && canCast(player, magic), isSupport: isSupportAction(player.action),
    hasItem: state.ownItems.includes(player.action?.itemId)
  });
  info.action = action; // 混乱、真气不足等情况下，做的不是原来选的
  switch (action.type) {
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
  if (field.hidingTime < 0) field.hidingTime = -field.hidingTime; // 用完隐蛊后开始隐身
}

async function runPlayerAttack(player, targetIndex) {
  const role = state.roles[player.index];
  const attackAll = canAttackAll(role, state);
  const status = getEquipEffects(role, state).dualAttack ? { ...role.status, [STATUS.dualAttack]: 1 } : role.status;
  const strikes = rollPlayerAttack({ player, status, attackAll, enemies, targetIndex }, Math.random);

  playSoundIfAny(player.attackSound);
  if (!attackAll) await playApproach(player, enemies[targetIndex]);

  for (const { critical, hits } of strikes) {
    const targets = hits.map(({ index }) => enemies[index]);
    if (critical && !attackAll) playSoundIfAny(player.criticalSound);
    if (attackAll) await playSweep(player, targets);
    else await playSlash(player, enemies[targetIndex]);
    if (hits.length === 0) continue;

    const recover = await playRecoil(targets);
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
  const hit = calcConfusedAttack(player, players, targetIndex, getStatus(target));
  await playConfusedLunge(player, target);
  const recover = await playRecoil([target]);
  applyHits(players, [hit], { isPhysical: true });
  recover();
  restorePlayerFrame(target);
  restorePlayerFrame(player);
  draw();
  await sleep(400);
}

async function runFlee(player) {
  if (field.isBoss) playSound(31);
  if (rollFlee(player.fleeRate, enemies, field.isBoss, Math.random)) {
    await escape();
  } else {
    countTraining(player, 'rgFleeExp', 2);
    await playEscapeFailure(player);
  }
}

// 全队逃离战斗
export async function escape() {
  await playPartyEscape();
  await setBattleResult(RESULT.escaped);
}

export const isBossBattle = () => field.isBoss;

// 使用道具：效果由道具脚本作用于角色数据，之后同步回战斗成员
async function runUseItem(player, { itemId, target }) {
  const item = state.items[itemId];
  if (!item) return;
  consumeItem(itemId);
  await playUseItem(player);
  if (item.useScr) await Script.runTriggerScript(item.useScr, state.roles[players[target].index], 'item');

  syncPlayers();
  draw();
  await sleep(400);
}

async function runThrowItem(player, { itemId, target }) {
  const item = state.items[itemId];
  const targetIndex = retarget(enemies, target);
  if (!item || targetIndex === -1) return;
  removeOwnItem(itemId);
  state.activePlayer = player;
  await playUseItem(player);
  if (item.dropScr) await Script.runTriggerScript(item.dropScr, enemies[targetIndex], 'item');
  restorePlayerFrame(player);
  draw();
  await sleep(400);
}

// 仙术有两段脚本：equScr 在动画之前执行，检查并付出代价；useScr 在动画之后对目标执行，产生效果
// 我方施法时 equScr 的对象是施法者，敌方施法时是受到攻击的角色
// 返回施法是否成功，例如“酒神”没有酒时失败
async function runCastScript(roleOwner, { equScr }) {
  state.scriptSuccess = true;
  if (equScr > 0) await Script.runTriggerScript(equScr, state.roles[roleOwner.index], 'magic');
  return state.scriptSuccess !== false && field.running; // “金蝉脱壳”成功时战斗已经结束
}

async function runPlayerMagic(index, { magicId, target }) {
  const player = players[index];
  const magic = getMagic(magicId);
  if (!magic) return;
  const { x, y } = player;

  if (!state.fAutoBattle) player.mp = Math.max(0, player.mp - magic.wCostMP); // 剧情自动战斗不耗真气
  const role = state.roles[player.index];
  if (role) role.mp = player.mp;

  await showPlayerPreMagicAnim(index, isSummonMagic(magic));
  if (isAttackMagic(magic)) await castOnEnemies(player, magic, retarget(enemies, target));
  else await castOnPlayers(player, magic, target);

  Object.assign(player, { x, y });
  restorePlayerFrame(player);
  await dismissSummon();
  draw();
}

async function castOnEnemies(player, magic, targetIndex) {
  const item = state.items[magic.id];
  state.activeTargetIdx = targetIndex;
  if (targetIndex === -1 || !await runCastScript(player, item)) return;

  if (isSummonMagic(magic)) await playSummon(magic);
  await playMagicEffect(magic, player, enemies[targetIndex]);
  if (item.useScr > 0) await Script.runTriggerScript(item.useScr, enemies[targetIndex], 'magic');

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
async function hitEnemiesWithMagic(magic, targetIndexes, strength, minDamage = 1) {
  const hits = rollMagicHits({ strength, enemies, targetIndexes, magic, battlefield: getBattlefield(), minDamage }, Math.random);
  const recover = await playRecoil(targetIndexes.map((index) => enemies[index]));
  applyHits(enemies, hits);
  recover();
}

// 治疗与辅助仙术的效果全在脚本里
async function castOnPlayers(player, magic, target) {
  const item = state.items[magic.id];
  const isGroup = magic.wType === 5;
  const targetIndex = isGroup || canUseOnFallen(magic.id) ? target : retarget(players, target);
  if (targetIndex === -1 || !await runCastScript(player, item)) return;

  await playMagicEffect(magic, player, players[targetIndex]);
  if (item.useScr > 0) await Script.runTriggerScript(item.useScr, state.roles[players[targetIndex].index], 'magic');
  syncPlayers();
  draw();
  await sleep(400);
}

// 合击：所有健康的队员各消耗体力，合力放出一个法术；只剩一人时改为普通攻击
async function runCoop(player, { target }) {
  const magic = getMagic(getCooperativeMagic(state.roles[player.index], state));
  if (!magic) return;
  state.activePlayer = player;

  const contributors = players.filter(isHealthy);
  const targetIndex = retarget(enemies, target);
  if (contributors.length <= 1) {
    if (targetIndex !== -1) await runPlayerAttack(player, targetIndex);
    return;
  }

  field.hasCooped = true;
  contributors.forEach(p => setPlayerHp(p, Math.max(1, p.hp - magic.wCostMP)));
  let recover = () => restorePlayerFrame(player);
  if (isSummonMagic(magic)) await showPlayerPreMagicAnim(players.indexOf(player), true);
  else recover = await playCoopReady(contributors);
  state.activeTargetIdx = targetIndex;
  if (targetIndex !== -1) {
    if (isSummonMagic(magic)) await playSummon(magic);
    await playMagicEffect(magic, player, enemies[targetIndex]);
    await hitEnemiesWithMagic(magic, getMagicTargets(magic, targetIndex), calcCoopStrength(contributors));
  }
  recover();
  draw();
  await sleep(400);
  await dismissSummon();
}

// ---- 敌方行动 ----

const canEnemyMove = ({ status }) => !hasStatus(status, STATUS.paralyzed) && !hasStatus(status, STATUS.sleep);

// 我方成员的防护数据，供规则计算格挡与抗性
function getGuard(index) {
  const role = state.roles[players[index].index];
  return { status: role.status, coveredBy: role.coveredBy, stats: getRoleStats(role, state) };
}

async function runEnemyAction(index, info) {
  const enemy = enemies[index];
  if (enemy.wScriptOnReady) {
    enemy.wScriptOnReady = await Script.runTriggerScript(enemy.wScriptOnReady, enemy, 'enemy');
  }
  // 准备脚本可能让敌人倒下或直接结束战斗
  if (enemy.hp <= 0 || checkBattleEnd()) return;

  if (!canEnemyMove(enemy)) {
    console.log(`[Status] 敌人 #${index} 处于定身/昏睡状态，无法行动`);
    return;
  }
  const isConfused = hasStatus(enemy.status, STATUS.confused); // 混乱时随机攻击己方，挑中自己则不行动
  const targetIndex = pickRandomTarget(isConfused ? enemies : players, Math.random);
  if (targetIndex === -1 || (isConfused && targetIndex === index)) return;

  state.fEnemyMoving = true;
  try {
    if (isConfused) {
      info.action = { type: 'attackAlly', target: targetIndex };
      await runEnemyAttackOnAlly(enemy, targetIndex);
    } else await runEnemyAttack(enemy, targetIndex, info);
  } finally {
    state.fEnemyMoving = false;
  }
}

const NO_ACTION = 0xFFFF; // 法术编号为此值时，敌人什么也不做

async function runEnemyAttack(enemy, targetIndex, info) {
  if (rollEnemyUsesMagic(enemy, Math.random)) {
    const magic = enemy.wMagic !== NO_ACTION && getMagic(enemy.wMagic);
    if (magic) {
      info.action = { type: 'magic', magicId: enemy.wMagic, target: targetIndex };
      await runEnemyMagic(enemy, magic, targetIndex);
    }
    return;
  }
  info.action = { type: 'attack', target: targetIndex };

  const target = players[targetIndex];
  const hpBefore = players.map(({ hp }) => hp);
  const { coverIndex, isGuarded, hit } = rollEnemyAttack({ enemy, players, targetIndex, getGuard }, Math.random);
  const guard = isGuarded ? players[coverIndex] || target : null;
  const reset = await playEnemyLunge(enemy, target, guard);

  if (guard) {
    playSoundIfAny(state.roles[guard.index].coverSound);
    await playBlocked(enemy, guard, target);
  } else {
    playSoundIfAny(enemy.wCallSound);
    const recover = await playRecoil([target]);
    applyHits(players, [hit], { isPhysical: true });
    recover();
    restorePlayerFrame(target);
  }
  draw();
  await sleep(250);

  if (hit && target.hp > 0 && rollAttackEffect(enemy, getGuard(targetIndex).stats.poisonResistance, Math.random)) {
    await Script.runTriggerScript(state.items[enemy.wAttackEquivItem].useScr, state.roles[target.index], 'role');
    syncPlayers();
  }
  await runInjuryScripts(hpBefore);
  reset();
  draw();
  await sleep(100);
}

async function runEnemyAttackOnAlly(enemy, targetIndex) {
  const target = enemies[targetIndex];
  const hit = calcEnemyAttackOnAlly(enemy, enemies, targetIndex);
  const reset = await playEnemyLunge(enemy, target);
  await playAllySlash(enemy, target);
  const recover = await playRecoil([target]);
  applyHits(enemies, [hit], { isPhysical: true });
  recover();
  reset();
  draw();
  await sleep(400);
}

async function runEnemyMagic(enemy, magic, targetIndex) {
  const hpBefore = players.map(({ hp }) => hp);
  const targetIndexes = getAliveIndexes(players).filter((index) => magic.wType !== 0 || index === targetIndex);
  const target = players[targetIndex];
  const item = state.items[magic.id];

  const reset = await playEnemyChant(enemy, magic);
  const guardIndexes = rollMagicGuards(targetIndexes, getGuard, Math.random);
  guardIndexes.forEach((index) => showGuard(players[index]));

  if (await runCastScript(target, item)) {
    await playMagicEffect(magic, enemy, target);
    if (item.useScr > 0) await Script.runTriggerScript(item.useScr, state.roles[target.index], 'magic');
    syncPlayers();
  }
  // 施法脚本失败时没有特效，伤害照算；鬼降、夺魂、回梦等没有基础伤害，效果全在脚本里
  if (field.running && intToShort(magic.wBaseDamage) > 0) await hitPlayersWithMagic(enemy, magic, targetIndexes, guardIndexes);
  reset();
  draw();
  await sleep(400);
  await runInjuryScripts(hpBefore);
}

async function hitPlayersWithMagic(enemy, magic, targetIndexes, guardIndexes) {
  const survivors = targetIndexes.filter((index) => players[index].hp > 0);
  const hits = rollEnemyMagicHits(
    { enemy, players, targetIndexes: survivors, guardIndexes, getGuard, magic, battlefield: getBattlefield() }, Math.random
  ).filter(({ damage }) => damage > 0);
  const targets = hits.map(({ index }) => players[index]);
  const recover = await playRecoil(targets);
  applyHits(players, hits);
  recover();
  players.forEach(restorePlayerFrame);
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
  await setBattleResult(RESULT.terminated);
}

// 我方隐身若干回合（0x5C），当前行动结束后生效
export function hideParty(rounds) {
  field.hidingTime = -rounds;
}

// 新敌人占用已经空出来的站位；阵亡的敌人另外记下，胜利时仍要计入
function replaceEnemy(index, enemy) {
  if (enemies[index]) field.defeated.push(enemies[index]);
  enemies[index] = enemy;
}

const canUseSkill = (enemy) => field.hidingTime <= 0 && !isDisabled(enemy.status);

// 召唤同伴到空出来的站位，objId 为 0 时召唤同类；站位不够或自身不能行动时返回 false
export async function summonEnemies(summoner, objId, count) {
  await playEnemyWindup(summoner);
  const slots = enemies.flatMap(({ hp }, index) => hp <= 0 ? [index] : []).slice(0, count);
  if (slots.length < count || !canUseSkill(summoner)) return false;

  slots.forEach((index) => replaceEnemy(index, createEnemy(objId || summoner.objId, index, enemies.length)));
  playSound(212);
  await playEnemyFlash(slots.map((index) => enemies[index]));
  return true;
}

// 变成另一种敌人：能力与造型全部更换，体力、状态与脚本不变
export async function transformEnemy(enemy, objId) {
  if (!canUseSkill(enemy)) return;
  await playEnemyFlash([enemy]);
  Object.assign(enemy, getEnemyTraits(objId), getEnemyPosition(objId, enemy.index, enemies.length));
  playSound(47);
  draw();
}

const MAX_ENEMIES = 5;

// 最后一个敌人分身，与分身平分体力；还有其他敌人或体力过低时返回 false
export async function divideEnemy(enemy, count) {
  if (getAliveIndexes(enemies).length !== 1 || enemy.hp <= 1) return false;
  enemy.hp = Math.floor((enemy.hp + count) / (count + 1));

  // 分身不受原来的站位数限制，最多五个
  const isFree = (index) => !enemies[index] || enemies[index].hp <= 0;
  const slots = Array.from({ length: MAX_ENEMIES }, (_, index) => index).filter(isFree).slice(0, count);
  for (const index of slots) {
    for (let i = enemies.length; i < index; i++) enemies.push(createEmptySlot(i));
    replaceEnemy(index, { ...enemy, index, status: {}, poisons: [], poisonScripts: undefined });
  }
  await playEnemySpread(enemies.map(({ objId, isEmpty }, index) => isEmpty ? null : getEnemyPosition(objId, index, enemies.length)));
  return true;
}

// 模拟施法：不消耗真气，也不运行施法脚本（还原自 sdlpal 的 PAL_BattleSimulateMagic）
// index 是优先攻击的敌人；strength 代替施法者的灵力，为 0 时只计仙术自身的基础伤害
export async function simulateMagic(index, magicId, strength) {
  const magic = field.running && getMagic(magicId);
  if (!magic) return;

  const targetIndex = enemies[index]?.hp > 0 ? index : getAliveIndexes(enemies)[0] ?? -1;
  if (targetIndex === -1) return;
  await playMagicEffect(magic, state.activePlayer || players[0], enemies[targetIndex]);
  if (intToShort(magic.wBaseDamage) > 0 || strength > 0) {
    await hitEnemiesWithMagic(magic, getMagicTargets(magic, targetIndex), strength, 0);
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
  emit('battleDecided', { result });
  field.showCommandUI = false;
  field.phase = 'end';
  clearTempEffects();
  draw();

  if (result === RESULT.won || result === true) {
    if (!state.levelUpMagic) loadLevelUpMagics();
    const settled = settleVictory({ players, enemies: [...field.defeated, ...enemies] }, state, Math.random);
    if (settled.exp > 0) playMusic(field.isBoss ? MUSIC.beatBoss : MUSIC.victory, false, 0);
    await showVictory(settled, field.isBoss);
    for (const enemy of enemies) { // 掉落物品等，打赢才有
      if (enemy.wScriptOnBattleEnd) await Script.runTriggerScript(enemy.wScriptOnBattleEnd, enemy, 'enemy');
    }
    restParty(state);
  }

  for (const { index } of state.party) Object.assign(state.roles[index], clearAfterBattle(state.roles[index], state.items));

  // 只清空战斗用到的画面层。不在这里淡入，因为许多战后脚本自己会淡入（如腐尸战斗 40653）
  field.running = false;
  Object.assign(state, field.sceneWave);
  state.currentMode = 'game';
  state.uiMode = 'operate';
  state.contexts.talk.clearRect(0, 0, 320, 200);
  state.contexts.battle?.clearRect(0, 0, 320, 200);

  emit('battleEnd', { result });

  // 恢复场景音乐（由 0x43 写入 state.wNumMusic）
  if (state.wNumMusic > 0) {
    console.log(`[Battle] 战斗结束，恢复场景背景音乐 ID: ${state.wNumMusic}`);
    playMusic(state.wNumMusic, true, 0);
  } else {
    stopMusic(1);
  }
}
