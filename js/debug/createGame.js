// 调试接口的实现：功能区只能通过 read / run / on 与游戏通信，不直接改 state、不经过 window
//
//   game.read((state, live) => …)   读取；live 是 state 之外的运行状态：战斗、脚本、暂停、速度、日志
//   game.run('teleport', { … })     执行命令，见 commands.js；被拒绝时抛出 CommandError
//   game.on('update', () => …)      监听，返回取消监听的函数。update 表示可能有变化，至多每 100 毫秒一次；
//                                   command 表示执行过一条命令；其余为引擎探针的事件，见 engine/probe.js
//
// 依赖由 ctx 传入，因此可以脱离浏览器测试；真实依赖的组装见 index.js
import { createCommands } from './commands.js';
import { CommandError } from './errors.js';
import { createJournal } from './journal.js';
import { createPauser, STEP_KINDS } from './pauser.js';

export { CommandError };

const UPDATE_INTERVAL = 100; // 毫秒
const CHANGE_EVENTS = ['frame', 'input', 'instruction', 'scene', 'battleStart', 'battleTurn', 'battleEnd', 'action', 'hits'];

export function createGame(ctx) {
  const { state } = ctx;
  const ownListeners = { update: new Set(), command: new Set() };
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
  const pauser = createPauser({ onChange: scheduleUpdate });
  const commands = createCommands(ctx, { pauser, journal });
  STEP_KINDS.forEach((kind) => ctx.setGate(kind, (info) => pauser.gate(kind, info)));
  CHANGE_EVENTS.forEach((type) => ctx.onProbe(type, scheduleUpdate));

  // 剧情、战斗、菜单进行中插入命令会打乱它们的状态，此时返回原因，否则返回 null
  function getBusyReason(when) {
    if (when === 'always') return null;
    if (state.currentMode === 'startup') return '请先进入游戏';
    if (when === 'playing') return null;
    if (state.currentMode === 'battle') return '请先结束战斗';
    if (ctx.isScriptRunning()) return '剧情正在执行，请等它结束';
    if (state.uiMode !== 'operate') return '请先关闭游戏里的菜单或对话';
    if (state.isPaused || state.needToFadeIn) return '正在切换场景，请稍候';
    return null;
  }

  return {
    // 读取游戏状态，selector 不应修改传入的对象
    read(selector) {
      return selector(state, { ...ctx.getLive(), debug: pauser.getStatus(), speed: ctx.timing.speed, journal });
    },

    // 现在能否执行这条命令；不能时返回原因，能时返回 null
    whyNot: (name) => getBusyReason(commands[name].when),

    // 可以读取的存档，[{ slot, isLocal }]；仓库自带的在本机存过之后以本机的为准
    async listSaves() {
      const local = await ctx.listSaveSlots();
      const slots = new Set([...local, ...Array.from({ length: ctx.builtInSaves }, (_, i) => i + 1)]);
      return [...slots].sort((a, b) => a - b).map((slot) => ({ slot, isLocal: local.includes(slot) }));
    },

    // 执行命令；被拒绝时抛出 CommandError
    async run(name, args = {}) {
      if (!Object.hasOwn(commands, name)) throw new Error(`未知的调试命令：${name}`);
      const { when, run } = commands[name];
      const reason = getBusyReason(when);
      if (reason) throw new CommandError(reason);
      const result = await run(args);
      journal.add({ kind: 'command', name, args, result });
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
