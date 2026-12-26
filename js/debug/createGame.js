// 调试接口的实现：功能区只能通过 read / run / on 与游戏通信，不直接改 state、不经过 window
//
//   game.read((state, live) => …)   读取；live 是 state 之外的运行状态：战斗、脚本、暂停、速度、日志
//   game.run('teleport', { … })     执行命令，见 commands.js；被拒绝时抛出 CommandError
//   game.on('update', () => …)      监听，返回取消监听的函数。update 表示可能有变化，至多每 100 毫秒一次；
//                                   command 表示执行过一条命令；watch 表示盯住的数值有变化，参数为一句说明；
//                                   其余为引擎探针的事件，见 engine/probe.js
//
// 依赖由 ctx 传入，因此可以脱离浏览器测试；真实依赖的组装见 index.js
import { createCommands, requireInteger } from './commands.js';
import { CommandError } from './errors.js';
import { createJournal } from './journal.js';
import { createPatcher } from './patcher.js';
import { createPauser, STEP_KINDS } from './pauser.js';
import { captureValues, compareSnapshots } from './snapshots.js';
import { createTracker } from './tracker.js';
import { diffProgress, diffValues, readProgress, readValue, readValues } from './values.js';
import { describeChange, findEventBreakpoint, findInstructionBreakpoint, findMetWatches } from './watches.js';

export { CommandError };

const UPDATE_INTERVAL = 100; // 毫秒
export const MAX_FIGHTS = 10000;
const MAX_SEED = 999999999;
const MAX_LISTED_CHANGES = 30; // 一次变化超过这么多处（读档等），日志只记总数
// 哪些命令算是修改，以及它带来的哪些变化要记进清单：换装备时，属性与行囊会跟着变，只记装备本身
const isEquipment = ({ key }) => / equip\d$/.test(key);
const EDIT_COMMANDS = { setValue: () => true, setMoney: () => true, obtainItem: () => true, equipItem: isEquipment, unequipItem: isEquipment };

const CHANGE_EVENTS = ['frame', 'input', 'instruction', 'scene', 'battleStart', 'battleTurn', 'battleEnd', 'action', 'hits'];

export function createGame(ctx) {
  const { state } = ctx;
  const ownListeners = { update: new Set(), command: new Set(), watch: new Set() };
  const notify = (type, data) => ownListeners[type].forEach((listener) => listener(data));

  let updateTimer = null;
  function scheduleUpdate() {
    if (updateTimer !== null || ownListeners.update.size === 0) return;
    updateTimer = setTimeout(() => {
      updateTimer = null;
      notify('update');
    }, UPDATE_INTERVAL);
  }

  const journal = createJournal(ctx.onProbe);
  const attention = { watches: [], breakpoints: [] }; // 盯住的数值与断点，见 watches.js
  const pauser = createPauser({
    onChange: scheduleUpdate,
    findBreakpoint: (kind, info) => (kind === 'instruction' ? findInstructionBreakpoint(attention.breakpoints, info) : null)
  });
  const edits = new Map(); // 对这一局的修改：键 → { key, from, to }，from 是第一次修改之前的值
  const patcher = createPatcher(ctx.onProbe);
  const sandbox = { current: null }; // 正在打的沙盒战斗：{ teamId, isAuto, willReturn }，没有时为 null
  const commands = createCommands(ctx, { pauser, journal, attention, edits, patcher, sandbox, track: (cause, run) => tracker.during(cause, run) });

  function recordEdits({ kind, name }, changes) {
    if (kind !== 'command' || !Object.hasOwn(EDIT_COMMANDS, name)) return;
    for (const { key, from, to } of changes.filter(EDIT_COMMANDS[name])) {
      const first = edits.get(key)?.from ?? from;
      if (first === to) edits.delete(key);
      else edits.set(key, { key, from: first, to });
    }
  }
  // 换了一局，之前的修改就无从撤销；敌人在战斗结束后也不在了
  ctx.onProbe('loaded', () => edits.clear());
  ctx.onProbe('battleEnd', () => { for (const key of edits.keys()) if (key.startsWith('enemy ')) edits.delete(key); });

  const getBattle = () => ctx.getLive().battle;
  const tracker = createTracker({
    state, onProbe: ctx.onProbe, isScriptRunning: ctx.isScriptRunning, getBattle,
    readAll: () => ({ values: readValues(state, getBattle()), progress: readProgress(state) }),
    diffAll: (before, after) => [...diffValues(before.values, after.values), ...diffProgress(before.progress, after.progress, state)]
  }, (cause, changes) => {
    recordEdits(cause, changes);
    journal.add({ kind: 'change', cause, changes: changes.length > MAX_LISTED_CHANGES ? [] : changes, total: changes.length });
    for (const { watch, change } of findMetWatches(attention.watches, changes)) {
      const text = describeChange(change);
      notify('watch', text);
      if (watch.isPausing) pauser.pause(`盯住：${text}`);
    }
  });
  const stopAt = (kind, id) => {
    const reason = findEventBreakpoint(attention.breakpoints, kind, id);
    if (reason) pauser.pause(reason);
  };
  ctx.onProbe('scene', ({ sceneId }) => stopAt('scene', sceneId));
  ctx.onProbe('battleStart', ({ teamId }) => stopAt('battle', teamId));

  STEP_KINDS.forEach((kind) => ctx.setGate(kind, (info) => pauser.gate(kind, info)));
  CHANGE_EVENTS.forEach((type) => ctx.onProbe(type, scheduleUpdate));

  let isRunning = false; // 正在执行一条 idle 命令；传送等要黑屏一会儿，期间不能再插入别的

  // 剧情、战斗、菜单进行中插入命令会打乱它们的状态，此时返回原因，否则返回 null
  function getBusyReason(when) {
    if (when === 'always') return null;
    if (state.currentMode === 'startup') return '请先进入游戏';
    if (when === 'playing') return null;
    if (isRunning) return '上一个操作还没有完成';
    if (state.currentMode === 'battle') return '请先结束战斗';
    if (ctx.isScriptRunning()) return '剧情正在执行，请等它结束';
    if (state.uiMode !== 'operate') return '请先关闭游戏里的菜单或对话';
    if (state.isPaused || state.needToFadeIn) return '正在切换场景，请稍候';
    return null;
  }

  function getWhen(name, args) {
    const { when } = commands[name];
    return typeof when === 'function' ? when(args) : when;
  }

  return {
    // 读取游戏状态，selector 不应修改传入的对象
    read(selector) {
      const live = ctx.getLive();
      return selector(state, {
        ...live, debug: { ...pauser.getStatus(), ...attention }, speed: ctx.timing.speed, journal,
        getValue: (key) => readValue(key, state, live.battle), getEdits: () => [...edits.values()], getPatch: patcher.describe, getOriginal: patcher.getOriginal,
        sandbox: sandbox.current
      });
    },

    // 现在能否执行这条命令；不能时返回原因，能时返回 null
    whyNot: (name, args = {}) => getBusyReason(getWhen(name, args)),

    // 可以读取的存档，[{ slot, isLocal }]；仓库自带的在本机存过之后以本机的为准
    async listSaves() {
      const local = await ctx.listSaveSlots();
      const slots = new Set([...local, ...Array.from({ length: ctx.builtInSaves }, (_, i) => i + 1)]);
      return [...slots].sort((a, b) => a - b).map((slot) => ({ slot, isLocal: local.includes(slot) }));
    },

    // 全部快照，从新到旧，不带内容
    async listSnapshots() {
      const snapshots = await ctx.snapshotStore.list();
      return snapshots.map(({ id, name, time, isAuto, sceneId }) => ({ id, name, time, isAuto, sceneId })).sort((a, b) => b.id - a.id);
    },

    // 从一份快照到另一份（省略时为现在）的全部变化，[{ key, from, to }]
    async compareSnapshots(fromId, toId = null) {
      const [before, after] = [await ctx.snapshotStore.get(fromId), toId === null ? captureValues(state) : await ctx.snapshotStore.get(toId)];
      return compareSnapshots(before, after, state);
    },

    // 从现在的状态出发，在后台把同一场战斗打很多次，不影响正在玩的一局。任务的内容见 js/sim/battleSim.js
    // onProgress(方案序号, 新打完的场次)；全部打完返回 true，中途停止返回 false
    async simulate({ teamId, battlefieldId, isBoss, seed, count, schemes }, onProgress) {
      const reason = getBusyReason('idle');
      if (reason) throw new CommandError(reason);
      requireInteger(count, 1, MAX_FIGHTS, '场数');
      requireInteger(seed, 0, MAX_SEED, '种子');
      return ctx.simulator.run({ save: ctx.createSave(), patch: patcher.listActive().map(({ key, value }) => ({ key, value })), teamId, battlefieldId, isBoss, seed, count, schemes }, onProgress);
    },
    stopSimulation: () => ctx.simulator.stop(),

    // 执行命令；被拒绝时抛出 CommandError
    async run(name, args = {}) {
      if (!Object.hasOwn(commands, name)) throw new Error(`未知的调试命令：${name}`);
      const { run } = commands[name];
      const when = getWhen(name, args);
      const reason = getBusyReason(when);
      if (reason) throw new CommandError(reason);
      if (when === 'idle') isRunning = true;
      let result;
      try {
        result = await tracker.during({ kind: 'command', name, args }, async () => {
          const value = await run(args);
          journal.add({ kind: 'command', name, args, result: value });
          return value;
        });
      } finally {
        if (when === 'idle') isRunning = false;
      }
      notify('command', { name, args, result });
      scheduleUpdate();
      return result;
    },

    on(type, listener) {
      if (!Object.hasOwn(ownListeners, type)) return ctx.onProbe(type, listener);
      ownListeners[type].add(listener);
      return () => { ownListeners[type].delete(listener); };
    }
  };
}
