// 开发页自己的界面状态：在看哪个工作区、选中了什么、叠加层显示什么。游戏的数据一律经 useGame 读取
import { React } from '../ui/react.js';

const { useSyncExternalStore } = React;
const SAVED_KEY = 'PAL_STUDIO';
const SAVED_FIELDS = ['workspace', 'isLocked', 'isInspectorSplit', 'overlay', 'sizes', 'timeline', 'watches', 'breakpoints', 'autoSnapshot', 'patch', 'lab'];

const initial = {
  workspace: 'scene',
  isLocked: false,        // 锁定后不随进出战斗切换工作区
  isInspectorSplit: false, // 检查器单独占右边一栏；否则与工作区共用一栏，作为其中一个标签
  isInspecting: false,    // 检查器作为标签时，是否正盖在工作区上面
  history: [],            // 检查器看过的对象 { kind, id }
  position: -1,           // 正在看 history 中的第几个
  overlay: { labels: false, ranges: false, onlyPeople: false, onlyVisible: true, onlyTriggers: false },
  sizes: { tabScale: null, scale: null, right: null }, // 画面倍数两种布局各记一个（scale 为分栏时的），null 为自动
  timeline: { stats: true, story: true, battle: true }, // 时间线显示哪几类
  watches: [],            // 盯住的数值与断点，改动一律经 attention.js
  breakpoints: [],
  autoSnapshot: true,     // 进入新场景时自动存快照
  storyPage: 'log',       // “剧情”里正在看哪一页
  patch: { isEnabled: true, changes: [] }, // 对原版数据的修改 [{ key, value, isOn }]，改动一律经 patch.js
  lab: null,              // 实验室里定的对手与方案，内容见 lab/experiment.js
  valueMenu: null,        // 点数值弹出的菜单：{ keys, x, y }
  toasts: []
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY)) ?? {};
    return { ...initial, ...saved, overlay: { ...initial.overlay, ...saved.overlay }, sizes: { ...initial.sizes, ...saved.sizes } };
  } catch {
    return initial; // 内容损坏时从头开始
  }
}

let current = load();
const listeners = new Set();

export const getStudio = () => current;

export function setStudio(changes) {
  current = { ...current, ...changes };
  localStorage.setItem(SAVED_KEY, JSON.stringify(Object.fromEntries(SAVED_FIELDS.map((key) => [key, current[key]]))));
  listeners.forEach((listener) => listener());
}

export const subscribeStudio = (listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useStudio = () => useSyncExternalStore(subscribeStudio, getStudio);

export const getSelection = () => current.history[current.position] ?? null;
export const isSelected = (kind, id) => {
  const selection = getSelection();
  return selection?.kind === kind && selection.id === id;
};

export const openWorkspace = (workspace) => setStudio({ workspace, isInspecting: false });

// 换布局后仍看着同一个对象
export const setInspectorSplit = (isInspectorSplit) => setStudio({ isInspectorSplit, isInspecting: !isInspectorSplit });

const MAX_HISTORY = 100;

// 在检查器里打开一个对象，像浏览器一样可以前进后退
export function openObject(kind, id) {
  setStudio({ isInspecting: true });
  if (isSelected(kind, id)) return;
  const history = [...current.history.slice(0, current.position + 1), { kind, id }].slice(-MAX_HISTORY);
  setStudio({ history, position: history.length - 1 });
}

export function goBack(steps) {
  const position = Math.min(current.history.length - 1, Math.max(0, current.position - steps));
  setStudio({ position });
}

// 短暂提示
let nextToastId = 1;
export function showToast(text, isBad = false) {
  const toast = { id: nextToastId++, text, isBad };
  setStudio({ toasts: [...current.toasts.slice(-2), toast] });
  setTimeout(() => setStudio({ toasts: current.toasts.filter(({ id }) => id !== toast.id) }), isBad ? 5000 : 2500);
}
