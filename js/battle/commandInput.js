// 选择指令：玩家的按键变成每个队员这一回合的行动（对应 sdlpal 的 uibattle.c）。都选好后交给战斗流程执行
import { getAvailableItems, getReservedItems } from '../engine/inventory.js';
import { state } from '../engine/state.js';
import { ESC } from '../esc/esc.js';
import { playSound } from '../resources/sound.js';
import { canTargetFallen, getAliveIndexes, getForcedAction, isAttackMagic, needsNoTarget } from '../rules/battleRules.js';
import { canAttackAll, getCooperativeMagic } from '../rules/roleStats.js';
import { pickAutoAction } from '../rules/strategy.js';
import { UseItemMenu } from '../ui/useItemMenu.js';
import { draw } from './battleView.js';
import { canCast, getMagic, getStatus, isControllable, isHealthy, isSilenced } from './condition.js';
import { enemies, field, players } from './field.js';

const SOUND = { confirm: 29, cancel: 30, invalid: 31 };
const ITEM_USE = { use: 1, throw: 4 }; // 物品标志：可使用、可投掷
const FORCE_RANDOM_POWER = 60; // 强攻挑仙术时，威力上加的随机数
const ACTION = { attack: 0, magic: 1, coop: 2, more: 3 };
const MORE = ['auto', 'item', 'defend', 'flee', 'status'];

let startActions = () => {};

/** 全队都选好指令后调用 @param {() => void} callback */
export function onCommandsReady(callback) {
  startActions = callback;
}

const getActive = () => players[field.activePlayerIndex];
const getRole = (player) => state.roles[player.index];
const getFirstEnemy = () => enemies.findIndex(({ hp }) => hp > 0);

// 开始一轮指令选择：不能操作的角色由系统代为决定。有人活着但全都无法操作时返回 false
export function beginSelection() {
  players.forEach((player) => { player.action = getForcedAction(player.hp, getStatus(player)); });
  const firstIndex = players.findIndex(isControllable);
  field.activePlayerIndex = Math.max(0, firstIndex);
  field.selectedAction = ACTION.attack;
  field.menuState = 'main';
  return firstIndex !== -1 || !players.some(({ hp }) => hp > 0);
}

// ---- 定下行动 ----

// 从正在选择的人开始，剩下的队员都由 choose 决定，随即开始行动
function commitRest(choose) {
  for (const player of players.slice(field.activePlayerIndex).filter(isControllable)) player.action = choose(player);
  startActions();
}

function commit(action) {
  getActive().action = action;
  if (action.type === 'flee') return commitRest(() => ({ type: 'flee' })); // 一人逃跑，其余的人也跟着逃
  if (action.type === 'coop') { // 合击由全队合力放出，后面的队员不再行动
    players.slice(field.activePlayerIndex + 1).filter(isControllable).forEach((player) => { player.action = { type: 'pass' }; });
    return startActions();
  }

  const nextIndex = players.findIndex((player, i) => i > field.activePlayerIndex && isControllable(player));
  if (nextIndex === -1) return startActions();
  Object.assign(field, { activePlayerIndex: nextIndex, menuState: 'main', selectedAction: ACTION.attack });
}

// 围攻：全队每回合都用普通攻击，直到按取消键
export function commitAutoAttack() {
  field.isAutoAttack = true;
  commitRest(() => ({ type: 'attack', target: getFirstEnemy() }));
}

// 上一回合的行动照做一遍；真气不够的攻击仙术改为普通攻击，其余改为防御
function getRepeated(player) {
  const attack = { type: 'attack', target: getFirstEnemy() };
  const { lastAction: last } = player;
  if (!last) return attack;
  const isToEnemy = last.type !== 'useItem' && (last.type !== 'magic' || isAttackMagic(getMagic(last.magicId)));
  if (last.type === 'magic' && !canCast(player, getMagic(last.magicId))) return isToEnemy ? attack : { type: 'defend' };
  if (last.target === undefined) return { ...last };
  if (isToEnemy) return { ...last, target: enemies[last.target]?.hp > 0 ? last.target : attack.target };
  const isValid = players[last.target]?.hp > 0 || canTargetFallen(last.itemId ?? last.magicId, state);
  return { ...last, target: isValid ? last.target : players.indexOf(player) };
}

function repeatTurn() {
  if (field.wasAutoAttack) return commitAutoAttack();
  const rest = players.slice(field.activePlayerIndex).filter(isControllable);
  const coop = rest.map((player) => [player, getRepeated(player)]).find(([, action]) => action.type === 'coop');
  return commitRest((player) => (coop && player !== coop[0] ? { type: 'pass' } : getRepeated(player)));
}

// ---- 选择目标 ----

// menuState 决定战场上闪烁的是敌人还是队员；只有一个可选时不必再选
function chooseEnemy(menuState, action) {
  field.pendingAction = action;
  field.targetEnemyIndex = getFirstEnemy();
  if (field.targetEnemyIndex === -1) return;
  if (getAliveIndexes(enemies).length === 1) commit({ ...action, target: field.targetEnemyIndex });
  else field.menuState = menuState;
}

function chooseFriend(menuState, action) {
  field.pendingAction = action;
  field.targetPlayerIndex = field.activePlayerIndex;
  if (players.length === 1) commit({ ...action, target: 0 });
  else field.menuState = menuState;
}

const TARGET_STEPS = { left: -1, down: -1, right: 1, up: 1 };

function moveTarget(key, actors, step, canPick) {
  let index = field[key];
  do index = (index + step + actors.length) % actors.length; while (!canPick(actors[index]) && index !== field[key]);
  field[key] = index;
}

function handleTarget(input, key, actors, canPick) {
  const step = TARGET_STEPS[input];
  if (step) moveTarget(key, actors, step, canPick);
  else if (input === 'blank') commit({ ...field.pendingAction, target: field[key] });
  else if (input === 'ESC') cancelTarget(field.pendingAction);
}

function cancelTarget({ type }) {
  if (type === 'useItem') openItemMenu(ITEM_USE.use);
  else if (type === 'throwItem') openItemMenu(ITEM_USE.throw);
  else field.menuState = type === 'magic' ? 'magic' : 'main';
}

function chooseAttack() {
  if (canAttackAll(getRole(getActive()), state)) commit({ type: 'attack', target: getFirstEnemy() });
  else chooseEnemy('target', { type: 'attack' });
}

function chooseCoop() {
  const magicId = getCooperativeMagic(getRole(getActive()), state);
  if (getMagic(magicId) && needsNoTarget(magicId, state)) commit({ type: 'coop', target: getFirstEnemy() });
  else chooseEnemy('coop_target', { type: 'coop' });
}

// ---- 仙术与道具 ----

function openMagicMenu() {
  if (!getActive().magics?.length) return playSound(SOUND.invalid);
  Object.assign(field, { selectedMagicIndex: 0, magicScrollRow: 0, menuState: 'magic' });
  playSound(SOUND.confirm);
}

const MAGIC_STEPS = { left: -1, right: 1, up: -3, down: 3 };

function handleMagicMenu(input) {
  const player = getActive();
  const step = MAGIC_STEPS[input];
  if (step) {
    const index = field.selectedMagicIndex + step;
    if (!(index in player.magics)) return;
    field.selectedMagicIndex = index;
    playSound(SOUND.confirm);
  } else if (input === 'ESC') {
    field.menuState = 'main';
    playSound(SOUND.cancel);
  } else if (input === 'blank') {
    chooseMagic(player, player.magics[field.selectedMagicIndex]);
  }
}

function chooseMagic(player, magicId) {
  const magic = getMagic(magicId);
  if (!magic) return;
  if (player.mp < magic.wCostMP) return playSound(SOUND.invalid);
  playSound(SOUND.confirm);
  const action = { type: 'magic', magicId };
  const isToEnemy = isAttackMagic(magic);
  if (needsNoTarget(magicId, state)) commit({ ...action, target: isToEnemy ? getFirstEnemy() : field.activePlayerIndex });
  else if (isToEnemy) chooseEnemy('target_magic', action);
  else chooseFriend('target_player_magic', action);
}

// 前面的队员本回合已经选走的道具
const getChosenItems = () => getReservedItems(players.slice(0, field.activePlayerIndex).map(({ action }) => action));

async function openItemMenu(use) {
  const itemId = await UseItemMenu.open(use, getChosenItems());
  if (itemId === -1) field.menuState = 'more_item';
  else {
    const isThrown = use === ITEM_USE.throw;
    const action = { type: isThrown ? 'throwItem' : 'useItem', itemId };
    if (needsNoTarget(itemId, state)) commit({ ...action, target: isThrown ? getFirstEnemy() : field.activePlayerIndex });
    else if (isThrown) chooseEnemy('target_enemy_item', action);
    else chooseFriend('target_player_item', action);
  }
  draw();
}

// ---- 菜单 ----

// 主菜单的四个图标，被封时不能选仙术，健康的人不够时不能选合击
export function isActionValid(action) {
  const player = getActive();
  if (action === ACTION.magic) return !isSilenced(player);
  if (action === ACTION.coop) return isHealthy(player) && players.filter(isHealthy).length > 1;
  return true;
}

const MAIN_KEYS = { up: ACTION.attack, left: ACTION.magic, right: ACTION.coop, down: ACTION.more };

function handleMainMenu(input) {
  if (input in MAIN_KEYS) {
    if (isActionValid(MAIN_KEYS[input])) field.selectedAction = MAIN_KEYS[input];
    else playSound(SOUND.invalid);
  } else if (input === 'ESC') returnToPrevious();
  else if (input === 'blank') {
    if (field.selectedAction === ACTION.magic) return openMagicMenu();
    playSound(SOUND.confirm);
    if (field.selectedAction === ACTION.attack) chooseAttack();
    else if (field.selectedAction === ACTION.coop) chooseCoop();
    else Object.assign(field, { selectedMoreIndex: 0, menuState: 'more' });
  }
}

// 回到上一个能操作的人重新选择
function returnToPrevious() {
  const index = players.slice(0, field.activePlayerIndex).findLastIndex(isControllable);
  if (index === -1) return;
  field.activePlayerIndex = index;
  players[index].action = null;
}

function handleMoreMenu(input) {
  if (input === 'up' || input === 'down') {
    field.selectedMoreIndex = (field.selectedMoreIndex + (input === 'up' ? -1 : 1) + MORE.length) % MORE.length;
    playSound(SOUND.confirm);
  } else if (input === 'ESC') {
    Object.assign(field, { menuState: 'main', selectedAction: ACTION.more });
    playSound(SOUND.cancel);
  } else if (input === 'blank') {
    playSound(SOUND.confirm);
    const choice = MORE[field.selectedMoreIndex];
    if (choice === 'auto') commitAutoAttack();
    else if (choice === 'item') Object.assign(field, { selectedMoreItemIndex: 0, menuState: 'more_item' });
    else if (choice === 'status') ESC.onStatus();
    else commit({ type: choice });
  }
}

function handleItemKind(input) {
  if (input === 'up' || input === 'down') {
    field.selectedMoreItemIndex = 1 - field.selectedMoreItemIndex;
    playSound(SOUND.confirm);
  } else if (input === 'ESC') {
    Object.assign(field, { menuState: 'more', selectedMoreIndex: MORE.indexOf('item') });
    playSound(SOUND.cancel);
  } else if (input === 'blank') {
    playSound(SOUND.confirm);
    openItemMenu(field.selectedMoreItemIndex === 0 ? ITEM_USE.use : ITEM_USE.throw);
  }
}

// 主菜单上的快捷键
const SHORTCUTS = {
  q: () => commit({ type: 'flee' }),
  d: () => commit({ type: 'defend' }),
  a: commitAutoAttack,
  w: () => { openItemMenu(ITEM_USE.throw); },
  e: () => { openItemMenu(ITEM_USE.use); },
  r: repeatTurn,
  f: () => commitRest((player) => pickAutoAction(player, enemies, state, Math.random, FORCE_RANDOM_POWER)) // 强攻
};

const isAlive = ({ hp }) => hp > 0;
const onEnemy = (input) => handleTarget(input, 'targetEnemyIndex', enemies, isAlive);
const onFriend = (input) => {
  const canPickFallen = canTargetFallen(field.pendingAction.itemId ?? field.pendingAction.magicId, state);
  handleTarget(input, 'targetPlayerIndex', players, (player) => canPickFallen || isAlive(player));
};

const MENUS = {
  main: handleMainMenu, magic: handleMagicMenu, more: handleMoreMenu, more_item: handleItemKind,
  target: onEnemy, coop_target: onEnemy, target_magic: onEnemy, target_enemy_item: onEnemy,
  target_player_magic: onFriend, target_player_item: onFriend
};

export function handleCommandInput(input) {
  if (input === 's') { // 查看状态随时可以
    playSound(SOUND.confirm);
    ESC.onStatus();
  } else if (field.menuState === 'main' && input in SHORTCUTS) {
    playSound(SOUND.confirm);
    SHORTCUTS[input]();
  } else MENUS[field.menuState]?.(input);
  draw();
}
