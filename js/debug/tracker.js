// 变化追踪：在每条指令、每次战斗行动、每条命令前后比较数值，把变化归到造成它的那件事上
//
// cause 为以下几种：
//   { kind: 'instruction', scriptId, script, source, actor, action }  一条剧情指令；action 为它所在的战斗行动，没有时为 null
//   { kind: 'action', side, actor, action }                            一次战斗行动；side 为 poison 时是回合开头的毒发
//   { kind: 'battle', isDecided }                                      战斗里不属于任何行动的变化；isDecided 表示胜负已分，正在结算
//   { kind: 'command', name, args }                                    调试命令
//   { kind: 'restore' }                                                沙盒战斗打完，回到开战之前
//   { kind: 'menu' }                                                   菜单与商店里的操作
//   { kind: 'auto' }                                                   说不清来由的
import { describeActor } from './journal.js';

// 自动脚本每帧有很多条，而比较一次要读几万个数。等待、走动、转向、跳转、音效等不改变追踪的数值，不必比较
const IDLE_CODES = new Set([
  0x00, 0x01, 0x02, 0x03, 0x06, 0x09, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x11, 0x14, 0x15, 0x16, 0x47, 0x4C, 0x6C, 0x7C, 0x7D, 0x82, 0x83, 0x87, 0xFFFF
]);
const isIdle = ({ type, script }) => type === 'auto' && IDLE_CODES.has(script.code);
const isOwnSpan = ({ kind }) => kind === 'command' || kind === 'restore'; // 由 during 负责收尾的

/**
 * @param {{
 *   state: any, onProbe: Function, isScriptRunning: () => boolean, getBattle: () => any,
 *   readAll: () => any, diffAll: (before: any, after: any) => { key: string, from: any, to: any }[]
 * }} ctx
 * @param {(cause: any, changes: { key: string, from: any, to: any }[]) => void} onChange
 */
export function createTracker({ state, onProbe, isScriptRunning, getBattle, readAll, diffAll }, onChange) {
  let last = null;     // 上次读到的全部数值；null 表示还没有进入游戏
  const causes = [];   // 正在发生的事：战斗行动里可以再执行指令，因此是一叠
  let isDecided = false; // 战斗胜负已分，正在结算
  let finished = null; // 刚结束的那条指令：物件的新入口要等整段脚本结束才写回去，也算它造成的

  function compare(cause) {
    if (state.currentMode === 'startup') {
      last = null;
      return;
    }
    const next = readAll();
    const changes = last ? diffAll(last, next) : [];
    last = next;
    if (changes.length > 0) onChange(cause, changes);
  }

  function getCurrent() {
    if (causes.length > 0) return causes.at(-1).cause;
    if (getBattle()) return { kind: 'battle', isDecided };
    return finished ?? { kind: state.uiMode === 'menu' ? 'menu' : 'auto' };
  }

  function begin(info, cause) {
    compare(getCurrent());
    causes.push({ info, cause });
  }
  function end(info) {
    const index = causes.findLastIndex((entry) => entry.info === info);
    if (index === -1) return;
    const { cause } = causes[index];
    compare(cause);
    causes.length = index; // 中途被打断的一并去掉
    if (cause.kind === 'instruction' && cause.source !== 'auto') finished = cause; // 自动脚本常穿插在剧情里，不能顶替它
  }

  onProbe('instruction', (info) => {
    if (isIdle(info)) return;
    const { scriptId, script, type, obj } = info;
    const around = causes.findLast(({ cause }) => cause.kind === 'action')?.cause;
    const action = around ? { ...around } : null; // 记下此刻的：一次行动里会依次发作几种毒
    begin(info, { kind: 'instruction', scriptId, script: { ...script }, source: type, actor: describeActor(obj, type), action });
  });
  onProbe('instructionEnd', (info) => { if (!isIdle(info)) end(info); });
  onProbe('action', (info) => {
    const { side, index } = info;
    const battle = getBattle();
    const actor = side === 'player' ? { kind: 'role', id: battle.players[index].index } : side === 'enemy' ? { kind: 'enemy', id: battle.enemies[index].objId } : null;
    begin(info, { kind: 'action', side, actor, get action() { return info.action; } }); // 出手时才知道实际做了什么
  });
  onProbe('actionEnd', end);
  onProbe('battleStart', () => { isDecided = false; });
  onProbe('battleDecided', () => { compare(getCurrent()); isDecided = true; });
  onProbe('battleEnd', () => { compare(causes.at(-1)?.cause ?? { kind: 'battle', isDecided }); isDecided = false; });
  onProbe('input', () => compare(getCurrent()));
  onProbe('frame', () => {
    compare(getCurrent());
    if (isScriptRunning() || getBattle()) return;
    causes.splice(0, causes.length, ...causes.filter(({ cause }) => isOwnSpan(cause))); // 命令可能要等好几帧
    finished = null;
  });

  return {
    // 执行一条命令等，把期间的变化归到它名下
    async during(cause, run) {
      const info = {};
      begin(info, cause);
      try {
        return await run();
      } finally {
        end(info);
      }
    }
  };
}
