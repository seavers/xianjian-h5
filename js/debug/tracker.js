// 变化追踪：在每条指令、每次战斗行动、每条命令前后比较数值，把变化归到造成它的那件事上
//
// cause 为以下几种：
//   { kind: 'instruction', scriptId, script, source, actor, action }  一条剧情指令；action 为它所在的战斗行动，没有时为 null
//   { kind: 'action', side, actor, action }                            一次战斗行动；side 为 poison 时是回合开头的毒发
//   { kind: 'command', name, args }                                    调试命令
//   { kind: 'menu' }                                                   菜单与商店里的操作
//   { kind: 'auto' }                                                   物件的自动脚本等
import { describeActor } from './journal.js';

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

  const getCurrent = () => causes.at(-1)?.cause ?? finished ?? { kind: state.uiMode === 'menu' ? 'menu' : 'auto' };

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
    if (cause.kind === 'instruction') finished = cause;
  }

  // 自动脚本每帧有很多条，不逐条比较，留到帧末一起算
  const isAuto = ({ type }) => type === 'auto';
  onProbe('instruction', (info) => {
    if (isAuto(info)) return;
    const { scriptId, script, type, obj } = info;
    const action = causes.findLast(({ cause }) => cause.kind === 'action')?.cause ?? null;
    begin(info, { kind: 'instruction', scriptId, script: { ...script }, source: type, actor: describeActor(obj, type), action });
  });
  onProbe('instructionEnd', (info) => { if (!isAuto(info)) end(info); });
  onProbe('action', (info) => {
    const { side, index } = info;
    const battle = getBattle();
    const actor = side === 'player' ? { kind: 'role', id: battle.players[index].index } : side === 'enemy' ? { kind: 'enemy', id: battle.enemies[index].objId } : null;
    begin(info, { kind: 'action', side, actor, get action() { return info.action; } }); // 敌人出手时才填上
  });
  onProbe('actionEnd', end);
  onProbe('input', () => compare(getCurrent()));
  onProbe('frame', () => {
    compare(getCurrent());
    if (isScriptRunning() || getBattle()) return;
    causes.length = 0;
    finished = null;
  });

  return {
    // 执行一条命令，把期间的变化归到它名下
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
