// 批量模拟：在没有画面的环境里，用真实的战斗代码把同一场战斗打很多次。运行在后台线程，与正在玩的一局互不相干
//
// 任务 job：
//   save          开战前的存档内容；每一场都从这里重新开始
//   patch         对原版数据的修改 [{ key, value }]
//   teamId / battlefieldId / isBoss
//   seed / count  第 i 场（从 0 数）的随机数种子为 seed + i，同样的任务结果总是相同
//   schemes       要比较的方案 [{ changes, strategies }]：changes 的键见 js/debug/setup.js，也可以有原版数据；
//                 strategies 为 { 角色编号: 打法 }，打法见 js/rules/strategy.js
import './headless.js';
import * as battle from '../battle/battle.js';
import { field } from '../battle/field.js';
import { confirmPanel } from '../battle/victoryView.js';
import { createPatcher } from '../debug/patcher.js';
import { applySetup } from '../debug/setup.js';
import { scriptCodes } from '../engine/command.js';
import { onProbe } from '../engine/probe.js';
import { Script } from '../engine/script.js';
import { state } from '../engine/state.js';
import { applySaveData } from '../esc/saveData.js';
import { createRng } from '../utils/random.js';
import { createContext } from './headless.js';
import { MAX_TURNS } from './summary.js';

const RESULT = { stopped: 0, lost: 1, won: 3, escaped: 0xFFFF };
const OUTCOMES = { [RESULT.lost]: 'lost', [RESULT.won]: 'won', [RESULT.escaped]: 'escaped' };
const MAX_STEPS = 3000000; // 正常的一场不会超过几十万步，超过说明战斗卡住了
const NO_FLEE = 0;
const CAN_FLEE = 1;

// 什么都不做，也不等待。剧情指令要用的画面、声音、对话都接到这里
const silent = () => new Proxy({}, { get: () => () => {} });

// 战斗中每一步都会等待；没有画面时不必真的等。返回恢复原状的函数
function skipWaiting() {
  const original = globalThis.setTimeout;
  /** @type {any} */ (globalThis).setTimeout = (callback, _ms, ...args) => { queueMicrotask(() => callback(...args)); return 0; };
  return () => { globalThis.setTimeout = original; };
}

const countItems = (ids) => ids.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map());
function listUsedItems(before, after) {
  const left = countItems(after);
  return [...countItems(before)].map(([id, count]) => [id, count - (left.get(id) ?? 0)]).filter(([, count]) => count > 0);
}

// 资源与数据表就绪后调用一次
export function createBattleSim() {
  Script.init(scriptCodes, {
    battle, audio: silent(), screen: silent(), input: silent(), ui: { talk: silent(), shop: silent(), confirm: silent() }, clock: { wait: async () => {} }, loadArchive: async () => {}
  });
  const layer = createContext();
  state.contexts = { main: layer, back: layer, talk: layer, startup: layer, fade: layer, battle: undefined }; // 没有战斗层时，战斗不绘制画面
  const patcher = createPatcher(onProbe);

  // 打一场，返回 { outcome, turns, party, items }；party 是胜负分出时每名队员的情况，items 是用掉的物品 [[编号, 数量]]
  async function fight(job, { changes, strategies }, seed) {
    applySaveData(job.save);
    applySetup(changes, state);
    Object.assign(state, { battlefieldId: job.battlefieldId, currentMode: 'game', uiMode: 'operate', needToFadeIn: true, wNumMusic: 0, wNumBattleMusic: 0 });
    const bag = [...state.ownItems];
    let report = null;
    let isOver = false;
    const offs = [
      onProbe('battleTurn', ({ turn }) => { if (turn > MAX_TURNS) battle.setBattleResult(RESULT.stopped); }),
      onProbe('battleDecided', ({ result }) => {
        report = {
          outcome: field.turn > MAX_TURNS ? 'endless' : OUTCOMES[result] ?? 'stopped', turns: Math.min(field.turn, MAX_TURNS),
          party: battle.players.map(({ index, hp, maxHp, mp }) => ({ index, hp: Math.max(0, hp), maxHp, mp })), items: listUsedItems(bag, state.ownItems)
        };
      }),
      onProbe('battleEnd', () => { isOver = true; })
    ];
    const realRandom = Math.random;
    Math.random = createRng(seed);
    battle.setAutoPlay((roleIndex) => strategies[roleIndex]);
    try {
      let error = null;
      const ended = battle.start(job.teamId, 0, job.isBoss ? NO_FLEE : CAN_FLEE).catch((reason) => { error = reason; });
      for (let step = 0; !isOver; step++) {
        if (error) throw error;
        if (step > MAX_STEPS) throw new Error(`第 ${seed} 号种子的战斗卡在第 ${field.turn} 回合`);
        await null;
        confirmPanel(); // 结算面板不等人看
      }
      await ended;
    } finally {
      Math.random = realRandom;
      battle.setAutoPlay(null);
      offs.forEach((off) => off());
    }
    return report;
  }

  return {
    // 依次打完 fights 里的每一场，返回结果；同一方案的连着打，省去来回切换
    async run(job, schemeIndex, first, count) {
      const scheme = job.schemes[schemeIndex];
      const isTable = ({ key }) => key.startsWith('data ');
      patcher.set({ isEnabled: true, changes: job.patch.map((change) => ({ ...change, isOn: true })) });
      patcher.setExtra(scheme.changes.filter(isTable));
      const restoreWaiting = skipWaiting();
      const fights = [];
      try {
        for (let i = first; i < first + count; i++) fights.push(await fight(job, scheme, job.seed + i));
      } finally {
        restoreWaiting();
      }
      return fights;
    }
  };
}
