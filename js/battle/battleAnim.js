// 战斗动画：位移、姿势、音效与特效。只播放已经算好的结果，不计算也不改变体力等数值
//
// 受击动画分两半：playRecoil 播放后退并返回“弹回原位”的函数，中间由战斗流程让伤害生效。
import { loadMkf } from '../resources/loader.js';
import { playSound } from '../resources/sound.js';
import { state } from '../engine/state.js';
import { UI } from '../ui/panel.js';
import { deyj } from '../utils/deyj.js';
import { intToShort } from '../utils/number.js';
import { sleep } from '../utils/timer.js';
import { loadChantAura, loadSpriteFrame, loadWeaponFlash } from './battleData.js';
import { captureScene, draw, drawWordToCtx, setActiveEffects, setFade, setSummon } from './battleView.js';
import { getEffectSteps } from './effectSteps.js';
import { enemies, field, players } from './field.js';

// 我方姿势在战斗图包中的帧号
const POSE = { normal: 0, weak: 1, dead: 2, guard: 3, item: 4, chant: 5, cast: 6, raise: 7, ready: 8, strike: 9 };
const SHAKE_LEVEL = 3; // 仙术震屏的幅度（像素）
const FRAME_TIME = 40; // 原版战斗画面每秒 25 帧

export let currentMagicEffect = null; // 正在播放的仙术，供面板的战斗监测显示

export function playSoundIfAny(soundId) {
  if (soundId > 0) playSound(soundId);
}

async function drawAndWait(ms) {
  draw();
  await sleep(ms);
}

// 恢复站位与姿势：死亡、虚弱（濒死或昏睡）、防御、正常。防御中的角色不移动位置
export function restorePlayerFrame(player) {
  if (player.origX !== undefined && player.origY !== undefined && !player.isDefending) {
    player.x = player.origX;
    player.y = player.origY;
  }

  if (player.isFallen) player.currentFrame = POSE.dead;
  else if (player.isWeak) player.currentFrame = POSE.weak;
  else if (player.isDefending) player.currentFrame = POSE.guard;
  else player.currentFrame = POSE.normal;
}

// 受击后退，返回弹回原位的函数。敌人向左上退，我方向右下退并摆出防御姿势
export async function playRecoil(actors) {
  const origins = actors.map((actor) => ({ actor, x: actor.x, y: actor.y }));
  const direction = (actor) => players.includes(actor) ? 1 : -1;
  actors.forEach((actor) => { if (players.includes(actor)) actor.currentFrame = POSE.guard; });

  for (const [dx, dy, ms] of [[8, 4, 80], [2, 1, 150]]) {
    actors.forEach((actor) => {
      actor.x += dx * direction(actor);
      actor.y += dy * direction(actor);
    });
    await drawAndWait(ms);
  }
  return () => origins.forEach(({ actor, x, y }) => Object.assign(actor, { x, y }));
}

// ---- 我方动作 ----

// 刀光闪过三帧，getPoints(step) 返回这一帧各处刀光底边中点的位置；被打中的敌人同时发亮
async function playFlash({ spriteData, firstFrame }, getPoints, litEnemies = []) {
  litEnemies.forEach((enemy) => { enemy.filter = 'brightness(1.8)'; });
  for (let step = 0; step < 3; step++) {
    setActiveEffects(getPoints(step).map(({ x, y }) => ({ spriteData, frameIndex: firstFrame + step, x, y })));
    await drawAndWait(FRAME_TIME);
  }
  setActiveEffects([]);
  litEnemies.forEach((enemy) => { delete enemy.filter; });
}

// 单体攻击的刀光落在敌人身体中部
const getBodyY = (enemy) => enemy.y - Math.floor((loadSpriteFrame(enemy.spriteData, enemy.currentFrame)?.height || 0) / 3) + 10;

// 群攻武器：原地挥击，每个敌人身上都有刀光
export async function playSweep(player, targets) {
  player.currentFrame = POSE.raise;
  await drawAndWait(150);
  player.currentFrame = POSE.strike;
  playSoundIfAny(player.weaponSound);
  await playFlash(loadWeaponFlash(player.spriteNum), () => targets, targets);
}

// 单体攻击：先跳到敌人身前，再出手
export async function playApproach(player, enemy) {
  Object.assign(player, { x: enemy.x + 35, y: enemy.y + 10, currentFrame: POSE.ready });
  await drawAndWait(150);
}

// 出手，刀光从右上划向左下
export async function playSlash(player, enemy) {
  Object.assign(player, { x: enemy.x + 28, y: enemy.y + 8, currentFrame: POSE.strike });
  playSoundIfAny(player.weaponSound);
  const y = getBodyY(enemy);
  await playFlash(loadWeaponFlash(player.spriteNum), (step) => [{ x: enemy.x - 16 * step, y: y + 16 * step }], [enemy]);
}

// 混乱：原地乱跳两下，再冲到队友面前
export async function playConfusedLunge(player, target) {
  for (let i = 0; i < 2; i++) {
    player.currentFrame = POSE.ready;
    await drawAndWait(150);
    player.currentFrame = POSE.normal;
    await drawAndWait(150);
  }
  Object.assign(player, { x: target.x - 30, y: target.y - 10, currentFrame: POSE.strike });
  draw();
  playSoundIfAny(player.weaponSound);
  await sleep(150);
}

export async function playUseItem(player) {
  player.currentFrame = POSE.item;
  await drawAndWait(200);
}

export function showGuard(player) {
  player.currentFrame = POSE.guard;
}

export async function playGuard(player) {
  showGuard(player);
  await drawAndWait(200);
}

// 合击的参与者一起前倾，返回各自归位的函数
export async function playCoopReady(contributors) {
  const origins = contributors.map((player) => ({ player, x: player.x, y: player.y }));
  contributors.forEach((player) => {
    player.x -= 20;
    player.y -= 10;
    player.currentFrame = POSE.item;
  });
  await drawAndWait(150);
  return () => origins.forEach(({ player, x, y }) => {
    Object.assign(player, { x, y });
    restorePlayerFrame(player);
  });
}

// 施法前摇：前倾、吟唱时指尖或杖头闪光、出手。召唤神将时没有闪光，随后由召唤动画让全队发亮
export async function showPlayerPreMagicAnim(playerIndex, isSummoning = false) {
  const player = players[playerIndex];
  if (!field.running || !player) return;

  for (const [dx, dy] of [[-4, -2], [-3, -1], [-2, -1], [-1, 0]]) {
    player.x += dx;
    player.y += dy;
    await drawAndWait(80);
  }
  await sleep(160);

  player.currentFrame = POSE.chant;
  playSoundIfAny(player.magicSound);
  draw();
  if (isSummoning) return;
  const { spriteData, firstFrame } = loadChantAura(player.spriteNum);
  for (let i = 0; i < 10 && field.running; i++) {
    setActiveEffects([{ spriteData, frameIndex: firstFrame + i, x: player.x, y: player.y }]);
    await drawAndWait(FRAME_TIME);
  }
  setActiveEffects([]);
  player.currentFrame = POSE.cast;
  await drawAndWait(80);
}

// 施法前摇后全队发亮，再渐变成 refresh 之后的样子
export async function playPartyGlow(playerIndex, refresh) {
  await showPlayerPreMagicAnim(playerIndex);
  for (let i = 0; i < 5; i++) {
    players.forEach((player) => { player.filter = `brightness(${1 + i * 0.25}) saturate(${1 + i * 0.15})`; });
    await drawAndWait(FRAME_TIME);
  }
  await crossFade(() => {
    players.forEach((player) => { delete player.filter; });
    refresh();
  });
}

// 全队跑出画面
export async function playPartyEscape() {
  playSound(45);
  const steps = [players.length > 1 ? [4, 6] : [4, 4], [4, 4], [6, 3]];
  for (let step = 0; step < 16; step++) {
    players.forEach((player, i) => {
      if (player.hp <= 0) return;
      const [dx, dy] = steps[i] || [4, 4];
      player.currentFrame = POSE.normal;
      player.x += dx;
      player.y += dy;
    });
    await drawAndWait(80);
  }
  players.forEach((player) => Object.assign(player, { x: 9999, y: 9999 }));
  await drawAndWait(500);
}

// 逃跑失败：跑出几步又停下，提示“逃跑失败”
export async function playEscapeFailure(player) {
  const { x, y } = player;
  player.currentFrame = POSE.normal;
  for (let step = 0; step < 3; step++) {
    player.x += 4;
    player.y += 2;
    await drawAndWait(80);
  }
  player.currentFrame = POSE.weak;
  draw();

  const talkCtx = state.contexts.talk;
  if (talkCtx) {
    UI.drawSingleLineBox(110, 80, 5, talkCtx);
    drawWordToCtx(talkCtx, 31, 118, 90);
  }
  await sleep(1000);
  talkCtx?.clearRect(0, 0, 320, 200);

  Object.assign(player, { x, y });
  restorePlayerFrame(player);
  draw();
}

// ---- 敌方动作 ----

// 依次播放敌人的动作帧，每帧时长由敌人配置决定
async function playEnemyFrames(enemy, first, count) {
  for (let i = 0; i < count; i++) {
    enemy.currentFrame = first + i;
    await drawAndWait(Math.max(1, enemy.wActWaitFrames) * 80);
  }
}

// 记下敌人的站位并暂停待机动画，返回复位函数
function beginEnemyAction(enemy) {
  const { x, y } = enemy;
  enemy.isActing = true;
  return () => Object.assign(enemy, { x, y, isActing: false, currentFrame: 0 });
}

// 扑向目标并出手，返回复位函数。目标是混乱时的同伴则没有前摇
// guard 是挡下这一击的角色，可以是目标自己，也可以是上前掩护的队友
export async function playEnemyLunge(enemy, target, guard = null) {
  const isAlly = enemies.includes(target);
  const windupFrames = isAlly ? 0 : enemy.wMagicFrames;
  const reset = beginEnemyAction(enemy);

  playSoundIfAny(enemy.attackSound);
  await playEnemyFrames(enemy, enemy.maxIdleFrames, windupFrames);
  for (let i = 0; i < 3 - windupFrames; i++) {
    enemy.x -= 2;
    enemy.y -= 1;
    await drawAndWait(80);
  }
  playSoundIfAny(enemy.wActionSound);
  await sleep(80);

  if (guard) showGuard(guard);
  if (guard && guard !== target) Object.assign(guard, { x: target.x - 24, y: target.y - 12 });
  enemy.x = target.x + (isAlly ? 30 : -44);
  enemy.y = target.y + (isAlly ? 10 : -16);
  if (enemy.wAttackFrames === 0) {
    enemy.currentFrame = enemy.maxIdleFrames - 1;
    await drawAndWait(160);
  } else {
    await playEnemyFrames(enemy, enemy.maxIdleFrames + windupFrames - 1, enemy.wAttackFrames + 1);
  }
  return reset;
}

// 混乱的敌人打中同伴时的刀光，位于两者之间
export async function playAllySlash(enemy, target) {
  const point = { x: Math.trunc((enemy.x + target.x) / 2), y: getBodyY(target) };
  await playFlash({ ...loadWeaponFlash(0), firstFrame: 9 }, () => [point]);
}

// 攻击被挡下：掩护的队友稍微后退、敌人被弹开；自己挡下时只是后退一步
export async function playBlocked(enemy, guard, target) {
  await sleep(80);
  const isCovered = guard !== target;
  if (isCovered) Object.assign(enemy, { x: enemy.x - 10, y: enemy.y - 8 });
  guard.x += isCovered ? 4 : 8;
  guard.y += isCovered ? 2 : 4;
  await drawAndWait(150);
  Object.assign(guard, { x: guard.origX, y: guard.origY });
  restorePlayerFrame(guard);
}

// 敌人施法的前摇动作，返回复位函数
export async function playEnemyChant(enemy, magic) {
  const reset = beginEnemyAction(enemy);
  for (const [dx, dy] of [[12, 6], [4, 2]]) {
    enemy.x += dx;
    enemy.y += dy;
    await drawAndWait(80);
  }

  playSoundIfAny(enemy.wMagicSound);
  if (enemy.wMagicFrames > 0) await playEnemyFrames(enemy, enemy.maxIdleFrames, enemy.wMagicFrames);
  else await sleep(80);

  if (magic.wFireDelay === 0) {
    await playEnemyFrames(enemy, enemy.maxIdleFrames + enemy.wMagicFrames - 1, enemy.wAttackFrames + 1);
  }
  return reset;
}

// 召唤同伴前的动作
export async function playEnemyWindup(enemy) {
  const reset = beginEnemyAction(enemy);
  await playEnemyFrames(enemy, enemy.maxIdleFrames, enemy.wMagicFrames);
  reset();
}

// 召唤出来或正在变身的敌人发亮
export async function playEnemyFlash(actors) {
  for (let i = 0; i < 6; i++) {
    actors.forEach((enemy) => { enemy.filter = `brightness(${1 + i * 0.25})`; });
    await drawAndWait(40);
  }
  actors.forEach((enemy) => { delete enemy.filter; });
  draw();
}

// 分身从原来的位置散开；positions 与 enemies 一一对应，空位为 null
export async function playEnemySpread(positions) {
  for (let step = 0; step < 10; step++) {
    positions.forEach((pos, i) => {
      if (pos) Object.assign(enemies[i], { x: Math.round((enemies[i].x + pos.x) / 2), y: Math.round((enemies[i].y + pos.y) / 2) });
    });
    await drawAndWait(40);
  }
  positions.forEach((pos, i) => { if (pos) Object.assign(enemies[i], pos); });
  draw();
}

// 存活的敌人向左滑出画面
export async function playEnemiesEscape() {
  playSound(45);
  let isMoving = true;
  while (isMoving) {
    isMoving = false;
    for (const enemy of enemies) {
      if (enemy.hp <= 0 || enemy.escaped) continue;
      enemy.x -= 5;
      if (enemy.x + (enemy.width || 80) / 2 > 0) isMoving = true;
    }
    await drawAndWait(10);
  }
}

// ---- 召唤神将 ----

const SUMMON_SPRITE_BASE = 10; // f.mkf 中第一个神将的编号
const FADE_STEPS = 24; // 全程约 1.15 秒
let isSummoned = false;

// 从当前画面渐变到 change 之后的画面
async function crossFade(change) {
  const image = captureScene();
  change();
  for (let step = 0; step < FADE_STEPS && field.running; step++) {
    setFade({ image, alpha: 1 - step / FADE_STEPS });
    await drawAndWait(48);
  }
  setFade(null);
  draw();
}

// 全队发亮后隐去，神将现身做完动作，停在最后一帧等待法术放完，由 dismissSummon 送走
export async function playSummon(magic) {
  for (let i = 1; i <= 10; i++) {
    players.forEach((player) => { player.filter = `brightness(${1 + i * 0.15})`; });
    await drawAndWait(FRAME_TIME);
  }

  const spriteData = deyj(loadMkf('f.mkf', SUMMON_SPRITE_BASE + magic.sLayerOffset));
  const lastFrame = spriteData.getShort(0) - 2; // 首字比帧数多 1
  const god = { spriteData, currentFrame: 0, x: 240 + magic.wXOffset, y: 165 + magic.wYOffset };
  isSummoned = true;
  await crossFade(() => {
    players.forEach((player) => { delete player.filter; });
    setSummon(god, intToShort(magic.wEffectTimes)); // 召唤类的 wEffectTimes 是背景的明暗变化
  });

  while (god.currentFrame < lastFrame && field.running) {
    await drawAndWait((magic.wSpeed + 5) * 10);
    god.currentFrame++;
  }
}

// 神将淡出，全队重新现身；没有神将在场时什么也不做
export async function dismissSummon() {
  if (!isSummoned) return;
  isSummoned = false;
  await crossFade(() => setSummon(null));
}

// ---- 法术特效 ----

function loadEffectSprite(effectId) {
  try {
    const data = loadMkf('fire.mkf', effectId);
    return data ? deyj(data) : null;
  } catch (e) {
    console.error(`[playMagicEffect] 加载 fire.mkf 特效包 #${effectId} 失败:`, e);
    return null;
  }
}

// 特效底边中点的位置：整队、战场、全体法术位置固定，其余跟随目标
function getEffectAnchors(magic, actor, target) {
  if (magic.wType === 1) return [{ x: 70, y: 140 }, { x: 100, y: 110 }, { x: 160, y: 100 }];
  if (magic.wType === 2) return [{ x: 120, y: 100 }];
  if (magic.wType === 3) return [{ x: 160, y: 200 }];
  if (magic.wType === 6) return (enemies.includes(actor) ? players : enemies).filter((a) => a.hp > 0);
  return [target];
}

// 0x6B：下一个法术播放期间把敌人往后吹
export function blowEnemies(strength) {
  field.enemyBlow = strength;
}

export async function playMagicEffect(castMagic, actor, target) {
  if (!field.running) return;
  const blow = field.enemyBlow;
  field.enemyBlow = 0;

  // 召唤类的 wEffect 是另一个仙术的编号，画面由那个仙术提供
  const magic = castMagic.wType === 9 ? state.magics[castMagic.wEffect] : castMagic;
  if (!magic) return;
  const spriteData = loadEffectSprite(magic.wEffect);
  const totalFrames = spriteData ? spriteData.getShort(0) - 1 : 0; // 首字比帧数多 1
  if (totalFrames <= 0) return;

  const anchors = getEffectAnchors(magic, actor, target);
  const origins = enemies.map(({ x, y }) => ({ x, y }));
  const steps = getEffectSteps(totalFrames, magic);
  const soundInterval = players.includes(actor) && enemies.includes(target) ? totalFrames : Infinity; // 我方攻击时每隔一遍响一次，其余只响一次
  const frameTime = (magic.wSpeed + 5) * 10 || 100;
  const canvasStyle = state.contexts.main.canvas.style;
  const fieldWave = state.screenWave;
  state.screenWave += magic.wWave;

  for (const [step, { frameIndex, isShaking }] of steps.entries()) {
    if (!field.running) break;

    // 敌人蓄力结束后，边放特效边播放自己的攻击动作
    const attackStep = step - magic.wFireDelay;
    if (enemies.includes(actor) && magic.wFireDelay > 0 && attackStep >= 0 && attackStep < actor.wAttackFrames) {
      actor.currentFrame = actor.maxIdleFrames + actor.wMagicFrames + attackStep;
    }
    if (!isShaking && attackStep % soundInterval === 0) playSoundIfAny(magic.wSound);
    if (blow !== 0) {
      const push = Math.round(Math.random() * blow);
      enemies.forEach((enemy) => Object.assign(enemy, { x: enemy.x + push, y: enemy.y + Math.trunc(push / 2) }));
    }

    setActiveEffects(anchors.map(({ x, y }) => ({
      spriteData, frameIndex, x: x + (magic.wXOffset || 0), y: y + (magic.wYOffset || 0)
    })));
    currentMagicEffect = { actorName: actor.name, wordId: castMagic.id || 0, frameIndex, totalFrames };

    if (isShaking) canvasStyle.transform = `translateY(${(step % 2 === 1 ? -SHAKE_LEVEL : SHAKE_LEVEL) / state.HEIGHT * 100}%)`;
    await drawAndWait(frameTime);
  }

  state.screenWave = fieldWave;
  if (magic.wShake > 0) canvasStyle.transform = 'none';
  if (blow !== 0) enemies.forEach((enemy, i) => Object.assign(enemy, origins[i]));
  setActiveEffects([]);
  currentMagicEffect = null;
  draw();
}
