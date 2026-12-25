// 实验的内容（对手、方案、场数）与模拟的结果。内容保存在界面状态的 lab 里；结果只留在内存中
//
// 方案 { slot, name, changes, strategies }：
//   slot        0～2，决定叫“方案 A”还是 B、C 以及图上的颜色，删掉别的方案也不会变
//   changes     开战前的布置 [{ key, value }]，见 js/debug/setup.js
//   strategies  每个人的打法 { 角色编号: 打法 }，见 js/rules/strategy.js
import { getUsers } from '../../../js/data/xref.js';
import { CommandError, game } from '../../../js/debug/index.js';
import { DEFAULT_STRATEGY } from '../../../js/rules/strategy.js';
import { React } from '../../ui/react.js';
import { getStudio, setStudio, showToast, useStudio } from '../store.js';

const { useSyncExternalStore } = React;

export const MAX_SCHEMES = 3;
export const SCHEME_COLORS = ['#338ced', '#e76624', '#00a888']; // 已校验：在面板底色上够醒目，色弱也分得清
const ROLE_COUNT = 6;

const createScheme = (slot) => ({ slot, name: '', changes: [], strategies: {} });
const DEFAULT = { teamId: 3, battlefieldId: null, isBoss: false, isReturning: true, count: 1000, seed: 1, schemes: [createScheme(0)] }; // 战场为 null 时用现在这个场景的

export const getExperiment = () => ({ ...DEFAULT, ...getStudio().lab });
export const useExperiment = () => ({ ...DEFAULT, ...useStudio().lab });
export const setExperiment = (changes) => setStudio({ lab: { ...getExperiment(), ...changes } });

export const formatScheme = ({ slot, name }) => name || `方案 ${'ABC'[slot]}`;
export const getStrategy = (scheme, roleIndex) => ({ ...DEFAULT_STRATEGY, ...scheme.strategies[roleIndex] });

export const updateScheme = (slot, changes) =>
  setExperiment({ schemes: getExperiment().schemes.map((scheme) => (scheme.slot === slot ? { ...scheme, ...changes } : scheme)) });
export const removeScheme = (slot) => setExperiment({ schemes: getExperiment().schemes.filter((scheme) => scheme.slot !== slot) });

// 换对手。原版剧情里与这一队的战斗都不能逃跑的，就是首领战
export function setOpponent(teamId) {
  const fleeTargets = game.read((state) => getUsers('team', teamId).map(({ scriptId }) => state.scripts[scriptId].param3));
  setExperiment({ teamId, isBoss: fleeTargets.length > 0 && fleeTargets.every((scriptId) => scriptId === 0) });
}

// 照着一个现有的方案再来一个，之后只改想比较的地方
export function copyScheme(source) {
  const { schemes } = getExperiment();
  const slot = Array.from({ length: MAX_SCHEMES }, (_, i) => i).find((i) => !schemes.some((scheme) => scheme.slot === i));
  if (slot === undefined) return;
  setExperiment({ schemes: [...schemes, { ...source, slot, name: '' }].sort((a, b) => a.slot - b.slot) });
}

export function putSchemeChange(scheme, key, value) {
  const isSame = value === getCurrentValue(key);
  const others = scheme.changes.filter((change) => change.key !== key);
  updateScheme(scheme.slot, { changes: isSame ? others : [...others, { key, value }] });
}
export const removeSchemeChange = (scheme, key) => updateScheme(scheme.slot, { changes: scheme.changes.filter((change) => change.key !== key) });

export const getCurrentValue = (key) => game.read((_state, live) => live.getValue(key));

const getBattlefield = ({ battlefieldId }) => battlefieldId ?? game.read((state) => state.battlefieldId);
const listStrategies = (scheme) => Object.fromEntries(Array.from({ length: ROLE_COUNT }, (_, index) => [index, getStrategy(scheme, index)]));

// ---- 沙盒 ----

let playing = null; // 正在沙盒里用的方案，中途改为自动出招时按它的打法

// 在正在玩的游戏里用这个方案打一场，返回 startBattle 命令的参数；isAuto 为自动出招
export function prepareBattle(scheme, isAuto) {
  const { teamId, isBoss, isReturning } = getExperiment();
  playing = scheme;
  return { teamId, battlefieldId: getBattlefield(getExperiment()), isBoss, isReturning, changes: scheme.changes, strategies: isAuto ? listStrategies(scheme) : null };
}
export const getPlayingStrategies = () => listStrategies(playing ?? createScheme(0));

// ---- 批量模拟 ----

const IDLE = { isRunning: false, setup: null, results: [], time: 0 }; // setup 为得出这些结果时的实验内容，results 与其中的 schemes 对应
let simulation = IDLE;
const listeners = new Set();
function setSimulation(changes) {
  simulation = { ...simulation, ...changes };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useSimulation = () => useSyncExternalStore(subscribe, () => simulation);

export async function runSimulation() {
  const setup = getExperiment();
  const start = performance.now();
  setSimulation({ isRunning: true, setup, results: setup.schemes.map(() => []), time: 0 });
  try {
    const { teamId, isBoss, seed, count, schemes } = setup;
    await game.simulate({
      teamId, battlefieldId: getBattlefield(setup), isBoss, seed, count,
      schemes: schemes.map((scheme) => ({ changes: scheme.changes, strategies: listStrategies(scheme) }))
    }, (index, fights) => {
      setSimulation({ results: simulation.results.map((result, i) => (i === index ? [...result, ...fights] : result)), time: performance.now() - start });
    });
  } catch (error) {
    if (!(error instanceof CommandError)) console.error(error);
    showToast(error.message, true);
  }
  setSimulation({ isRunning: false });
}
export const stopSimulation = () => game.stopSimulation();

// 影响结果的内容都没有变，结果才还作数
const getSignature = ({ teamId, battlefieldId, isBoss, seed, schemes }) => JSON.stringify([teamId, battlefieldId, isBoss, seed, schemes.map(({ slot, changes, strategies }) => [slot, changes, strategies])]);
export const isOutdated = (setup, experiment) => getSignature(setup) !== getSignature(experiment);
