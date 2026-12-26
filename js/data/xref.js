// 反向引用：某段脚本属于谁，谁用到了某个对象，场景之间怎样相连。
// 扫描全部脚本与数据表得出，首次使用时建立（约需几十毫秒）；数据表被修改后调用 resetXref 重建
import { loadEnemies, loadEnemyTeam } from '../battle/battleData.js';
import { state } from '../engine/state.js';
import { loadMkf } from '../resources/loader.js';
import { loadSss } from '../resources/pal.js';
import { getEquipEffects } from '../rules/roleStats.js';
import { listReferences } from './instructions.js';
import { ROLE_COUNT, getObjectKind, getRoleName, listObjects } from './objects.js';
import { getFlow, walkScript } from './scriptFlow.js';
import { REFINING_STORE, loadStores } from './stores.js';
import { getMessageText } from './words.js';
import { findSceneOfObject, listLevelUpMagics } from './world.js';

// 各种对象有哪些脚本：字段名与叫法
const OBJECT_SCRIPTS = {
  item: [['useScr', '使用脚本'], ['equScr', '装备脚本'], ['dropScr', '投掷脚本']],
  magic: [['equScr', '施法时'], ['useScr', '命中后']],
  enemy: [['useScr', '回合开始时'], ['equScr', '战斗胜利时'], ['dropScr', '轮到行动时']],
  poison: [['useScr', '每回合对我方'], ['dropScr', '每回合对敌方']]
};
// 角色的脚本登记在物件表里，编号与名字的词条相同
const ROLE_SCRIPTS = [['useScr', '队友倒下时'], ['equScr', '濒死时']];
const OBJECT_FIELDS = ['useScr', 'equScr', 'dropScr']; // 指令 0x90 按这个次序指定改哪一个

const CODE = { battle: 0x07, setPosition: 0x46, setAutoScript: 0x24, setTriggerScript: 0x25, setScene: 0x59, setSceneScripts: 0x6D, setObjectScript: 0x90, obtain: 0x1F, refine: 0x34, setStates: 0x9A, talk: 0xFFFF,
  setBattlefield: 0x4A, setState: 0x49, setMode: 0x40, money: 0x1E, buy: 0x26, sell: 0x27, learn: 0x55 };
const MOVE_CODES = [0x3F, 0x44, 0x46, 0x6E, 0x70, 0x7A, 0x7B, 0x97]; // 乘坐、放置队伍与各种走法
const SELF = 0xFFFF;

export const getTeamCount = () => Math.floor(loadMkf('data.mkf', 2).length / 10);

const toKey = (kind, id) => `${kind} ${id}`;
function push(map, key, value) {
  if (map.has(key)) map.get(key).push(value);
  else map.set(key, [value]);
}

// 原版一开始就登记好的脚本入口。物件与场景的入口会随剧情改变，因此读原始数据，不读 state
function* listEntries() {
  const objects = loadSss(0);
  for (let i = 0; i < objects.length / 32; i++) {
    yield { kind: 'npc', id: i + 1, label: '触发脚本', scriptId: objects.getShort(i * 32 + 8) };
    yield { kind: 'npc', id: i + 1, label: '自动脚本', scriptId: objects.getShort(i * 32 + 10) };
  }
  const scenes = loadSss(1);
  for (let i = 0; i < scenes.length / 8; i++) {
    yield { kind: 'scene', id: i + 1, label: '进入脚本', scriptId: scenes.getShort(i * 8 + 2) };
    yield { kind: 'scene', id: i + 1, label: '离开脚本', scriptId: scenes.getShort(i * 8 + 4) };
  }
  for (let index = 0; index < ROLE_COUNT; index++) {
    for (const [field, label] of ROLE_SCRIPTS) yield { kind: 'role', id: index, label, scriptId: state.items[state.roles[index].nameId]?.[field] };
  }
  for (const [kind, scripts] of Object.entries(OBJECT_SCRIPTS)) {
    for (const id of listObjects(kind)) {
      for (const [field, label] of scripts) yield { kind, id, label, scriptId: state.items[id][field] };
    }
  }
}

// 执行到某条指令后，新登记给别人的脚本入口
function listAssigned({ code, param1, param2, param3 }, owner) {
  const target = param1 === 0 || param1 === SELF ? owner : { kind: 'npc', id: param1 };
  if (code === CODE.setAutoScript) return [{ ...target, label: '自动脚本', scriptId: param2 }];
  if (code === CODE.setTriggerScript) return [{ ...target, label: '触发脚本', scriptId: param2 }];
  if (code === CODE.setSceneScripts) {
    return [{ kind: 'scene', id: param1, label: '进入脚本', scriptId: param2 }, { kind: 'scene', id: param1, label: '离开脚本', scriptId: param3 }];
  }
  if (code === CODE.setObjectScript) {
    const kind = getObjectKind(param1);
    const script = OBJECT_SCRIPTS[kind]?.find(([field]) => field === OBJECT_FIELDS[param3]);
    return script ? [{ kind, id: param1, label: script[1], scriptId: param2 }] : [];
  }
  return [];
}

function build() {
  const owners = new Map();   // 指令编号 → 属于谁：[{ kind, id, label }]
  const scripts = new Map();  // 对象 → 它会执行到的全部指令，按入口先后
  const users = new Map();    // 对象 → 哪些指令提到它：[{ scriptId, label }]
  const jumps = new Map();    // 指令编号 → 从哪些指令跳来：[{ scriptId, label }]
  const facts = new Map();    // 对象 → 哪些数据表提到它：[{ kind, id, label }]

  const seen = new Set();
  const queue = [...listEntries()];
  for (let entry = queue.shift(); entry; entry = queue.shift()) {
    const { scriptId, ...owner } = entry;
    const key = `${toKey(owner.kind, owner.id)} ${owner.label} ${scriptId}`;
    if (!(scriptId > 0) || scriptId === SELF || !state.scripts[scriptId] || seen.has(key)) continue;
    seen.add(key);
    for (const id of walkScript(scriptId)) {
      if (owners.get(id)?.some((other) => other.kind === owner.kind && other.id === owner.id && other.label === owner.label)) continue;
      push(owners, id, owner);
      push(scripts, toKey(owner.kind, owner.id), id);
      queue.push(...listAssigned(state.scripts[id], owner));
    }
  }

  state.scripts.forEach((script, scriptId) => {
    for (const { kind, id, label, type } of listReferences(script)) {
      if (kind !== 'script') push(users, toKey(kind, id), { scriptId, label });
      else push(type === 'script' ? users : jumps, type === 'script' ? toKey('script', id) : id, { scriptId, label });
    }
    if (script.code === CODE.setStates) { // 只写明了首尾两个物件，中间的也一样被改
      for (let id = script.param1 + 1; id < script.param2; id++) push(users, toKey('npc', id), { scriptId, label: '在这一批里' });
    }
    if (script.code === CODE.refine) push(users, toKey('store', REFINING_STORE), { scriptId, label: '炼丹' });
  });

  addFacts((kind, id, fact) => push(facts, toKey(kind, id), fact));
  return { owners, scripts, users, jumps, facts };
}

// 角色最初的装备与仙术（data.mkf #3，每行为六个角色的同一项）。角色的现状会变，因此读原始数据
const [FIRST_EQUIP_ROW, FIRST_MAGIC_ROW] = [11, 32];
function* listInitial() {
  const table = loadMkf('data.mkf', 3);
  const read = (row, role) => table.getShort((row * ROLE_COUNT + role) * 2);
  for (let role = 0; role < ROLE_COUNT; role++) {
    for (let row = FIRST_EQUIP_ROW; row < FIRST_EQUIP_ROW + 6; row++) yield { kind: 'item', id: read(row, role), role };
    for (let row = FIRST_MAGIC_ROW; row < FIRST_MAGIC_ROW + 32; row++) yield { kind: 'magic', id: read(row, role), role };
  }
}

// 数据表之间的引用
function addFacts(add) {
  for (const { kind, id, role } of listInitial()) {
    if (id > 0) add(kind, id, { kind: 'role', id: role, label: kind === 'item' ? '谁一开始就穿戴' : '谁一开始就会' });
  }
  for (let teamId = 0; teamId < getTeamCount(); teamId++) {
    for (const enemyId of new Set(loadEnemyTeam(teamId))) add('enemy', enemyId, { kind: 'team', id: teamId, label: '所在敌队' });
  }
  loadStores().forEach((items, storeId) => items.forEach((itemId) => add('item', itemId, { kind: 'store', id: storeId, label: storeId === REFINING_STORE ? '怎样炼成' : '哪里能买' })));
  const configs = loadEnemies();
  for (const id of listObjects('enemy')) {
    const config = configs[state.items[id].roleId];
    if (!config) continue;
    if (config.nStealItem > 0 && config.wStealItem > 0) add('item', config.wStealItem, { kind: 'enemy', id, label: '能从谁身上偷到' });
    if (config.wAttackEquivItem > 0) add('item', config.wAttackEquivItem, { kind: 'enemy', id, label: '谁的普攻附带它的效果' });
    if (config.wMagic > 0 && config.wMagic !== SELF && config.wMagicRate > 0) add('magic', config.wMagic, { kind: 'enemy', id, label: '哪些敌人会施放' });
  }
  for (let index = 0; index < ROLE_COUNT; index++) {
    for (const { magicId } of listLevelUpMagics(index)) add('magic', magicId, { kind: 'role', id: index, label: '谁升级时学会' });
    if (state.roles[index]?.cooperativeMagic) add('magic', state.roles[index].cooperativeMagic, { kind: 'role', id: index, label: '谁的合击' });
  }
  for (const id of listObjects('item')) {
    const { cooperativeMagic, poisons } = getEquipEffects({ equipments: { 0: id } }, state);
    if (cooperativeMagic > 0) add('magic', cooperativeMagic, { kind: 'item', id, label: '哪件装备的合击' });
    for (const poisonId of poisons) add('poison', poisonId, { kind: 'item', id, label: '哪件装备带有' });
  }
}

let built = null;
let version = 0;
const listeners = new Set();
const getXref = () => (built ??= build());
export const getXrefVersion = () => version;
export const onXrefReset = (listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function resetXref() {
  built = null;
  purposes.clear();
  version++;
  listeners.forEach((listener) => listener());
}

// 一条指令属于谁：[{ kind, id, label }]，label 为“触发脚本”等
export const getOwners = (scriptId) => getXref().owners.get(scriptId) ?? [];
// 从哪些指令跳到这里：[{ scriptId, label }]
export const getIncomingJumps = (scriptId) => getXref().jumps.get(scriptId) ?? [];
// 哪些指令提到了这个对象：[{ scriptId, label }]
export const getUsers = (kind, id) => getXref().users.get(toKey(kind, id)) ?? [];
// 哪些数据表提到了这个对象：[{ kind, id, label }]
export const getFacts = (kind, id) => getXref().facts.get(toKey(kind, id)) ?? [];
// 这个对象的脚本会执行到的全部指令
export const getScriptsOf = (kind, id) => getXref().scripts.get(toKey(kind, id)) ?? [];

// ---- 场景之间的通路 ----

const toSceneId = ({ kind, id }) => (kind === 'scene' ? id : kind === 'npc' ? findSceneOfObject(id) : 0);

// 从 setScene 往前找最近的落点；隔着跳转或结束就不算
function findLandingTile(scriptId) {
  for (let id = scriptId - 1; id > scriptId - 8 && state.scripts[id] && getFlow(id).next !== null; id--) {
    const { code, param1, param2, param3 } = state.scripts[id];
    if (code === CODE.setPosition) return { x: param1, y: param2, half: param3 };
  }
  return null;
}

const byId = (a, b) => a.id - b.id;

// 场景的出口：[{ sceneId, scriptId, owner, landing }]，landing 为到达后的位置，原版没写明时为 null
export function listExits(sceneId) {
  const objectIds = [];
  const { startEventId, endEventId } = state.scenes[sceneId];
  for (let id = startEventId + 1; id <= endEventId; id++) objectIds.push(id);
  const owners = [{ kind: 'scene', id: sceneId }, ...objectIds.map((id) => ({ kind: 'npc', id }))];
  const exits = owners.flatMap((owner) => getScriptsOf(owner.kind, owner.id)
    .filter((scriptId) => state.scripts[scriptId].code === CODE.setScene && state.scripts[scriptId].param1 !== sceneId)
    .map((scriptId) => ({ sceneId: state.scripts[scriptId].param1, scriptId, owner, landing: findLandingTile(scriptId) })));
  return exits.sort((a, b) => a.sceneId - b.sceneId || byId(a.owner, b.owner));
}

// 从哪些场景能来：[{ sceneId, scriptId, owner, landing }]，landing 为到达本场景的位置
export function listEntrances(sceneId) {
  return getUsers('scene', sceneId).filter(({ scriptId }) => state.scripts[scriptId].code === CODE.setScene)
    .flatMap(({ scriptId }) => getOwners(scriptId).map((owner) => ({ sceneId: toSceneId(owner), scriptId, owner, landing: findLandingTile(scriptId) })))
    .filter((entrance) => entrance.sceneId > 0 && entrance.sceneId !== sceneId)
    .sort((a, b) => a.sceneId - b.sceneId || byId(a.owner, b.owner));
}

export const getSceneOfOwner = toSceneId;

// 场景自己的进入脚本设定的战斗背景，没有设定时为 null
function getOwnBattlefield(sceneId) {
  const scriptId = getScriptsOf('scene', sceneId).find((id) => state.scripts[id].code === CODE.setBattlefield
    && getOwners(id).some((owner) => owner.kind === 'scene' && owner.id === sceneId && owner.label === '进入脚本'));
  return scriptId === undefined ? null : state.scripts[scriptId].param1;
}

/**
 * 正常走到 sceneId 时用哪个战斗背景。约一半有战斗的场景自己不设定，沿用来路上的，因此顺着入口往回找最近的一个。
 * fromSceneId 为现在所在的场景：它就在隔壁时，走过去本来就沿用现在的，返回 null；找不到时也返回 null
 * @returns {{ id: number, sceneId: number } | null} sceneId 为设定它的场景
 */
export function inferBattlefield(sceneId, fromSceneId) {
  const own = getOwnBattlefield(sceneId);
  if (own !== null) return { id: own, sceneId };
  const seen = new Set([sceneId]);
  for (let near = [sceneId]; near.length > 0;) {
    near = [...new Set(near.flatMap((id) => listEntrances(id).map((entrance) => entrance.sceneId)))].filter((id) => !seen.has(id));
    if (seen.size === 1 && near.includes(fromSceneId)) return null;
    near.forEach((id) => seen.add(id));
    const found = near.map((id) => ({ id: getOwnBattlefield(id), sceneId: id })).find(({ id }) => id !== null);
    if (found) return found;
  }
  return null;
}

// ---- 物件是谁、做什么用 ----

const purposes = new Map();
const MAX_NAME_LENGTH = 6;

// 对白里单独成行的“某某：”就是说话的人；主角自己的话不算
function findSpeaker(scriptIds) {
  const roleNames = new Set(Array.from({ length: ROLE_COUNT }, (_, i) => getRoleName(i)));
  for (const id of scriptIds) {
    const { code, param1 } = state.scripts[id];
    if (code !== CODE.talk) continue;
    const text = getMessageText(param1);
    const name = /[：:]$/.test(text) ? text.slice(0, -1).trim() : '';
    if (name && name.length <= MAX_NAME_LENGTH && !roleNames.has(name)) return name;
  }
  return '';
}

// 脚本改了哪些别的物件的状态；isSelf 表示也改了自己的状态或触发方式
function findChanged(scripts, npcId) {
  const ids = scripts.flatMap(({ code, param1, param2 }) => {
    if (code === CODE.setStates) return Array.from({ length: Math.max(0, param2 - param1 + 1) }, (_, i) => param1 + i);
    return code === CODE.setState || code === CODE.setMode ? [param1 === 0 || param1 === SELF ? npcId : param1] : [];
  });
  return { others: [...new Set(ids)].filter((id) => id !== npcId), isSelf: ids.includes(npcId) };
}

/**
 * 物件的名字与用途。原版没有给物件起名，名字取自它的对白，因此只是推测
 * money 为能得到的各笔金钱；changes 为它会改变状态的其他物件；talk 为它的第一句对白
 * @returns {{ speaker: string, items: number[], teams: number[], scenes: number[], money: number[], stores: number[], isBuying: boolean, magics: number[],
 *   changes: number[], isChangingSelf: boolean, isMoving: boolean, talk: string }}
 */
export function describePurpose(npcId) {
  if (!purposes.has(npcId)) {
    const ids = getScriptsOf('npc', npcId).filter((id) => getOwners(id).some((owner) => owner.kind === 'npc' && owner.id === npcId && owner.label === '触发脚本'));
    const own = ids.map((id) => state.scripts[id]);
    const collect = (code) => [...new Set(own.filter((script) => script.code === code).map(({ param1 }) => param1))];
    const { others, isSelf } = findChanged(own, npcId);
    const talk = own.find(({ code }) => code === CODE.talk);
    purposes.set(npcId, {
      speaker: findSpeaker(ids), items: collect(CODE.obtain), teams: collect(CODE.battle), scenes: collect(CODE.setScene),
      money: collect(CODE.money).filter((amount) => amount > 0 && amount < 0x8000), stores: collect(CODE.buy), isBuying: collect(CODE.sell).length > 0, magics: collect(CODE.learn),
      changes: others, isChangingSelf: isSelf, isMoving: own.some(({ code }) => MOVE_CODES.includes(code)), talk: talk ? getMessageText(talk.param1) : ''
    });
  }
  return purposes.get(npcId);
}
