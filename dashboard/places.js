// 地点书签：场景在原版数据里没有名字，名字和落点都来自这里。保存在本机，可以增删
import { React } from './ui/react.js';

const KEY = 'PAL_COORDS';
// 落点取自原版脚本里进入该场景的位置，名字按画面与对白起
export const DEFAULT_PLACES = [
  { sceneId: 1, x: 37, y: 22, half: 1, name: '客栈客房' },
  { sceneId: 2, x: 38, y: 47, half: 1, name: '李大娘房间' },
  { sceneId: 3, x: 33, y: 104, half: 0, name: '客栈大堂' },
  { sceneId: 4, x: 46, y: 104, half: 1, name: '客栈外' },
  { sceneId: 5, x: 20, y: 78, half: 0, name: '渔港酒铺' },
  { sceneId: 6, x: 56, y: 119, half: 0, name: '村外树林' },
  { sceneId: 8, x: 20, y: 31, half: 1, name: '丁大伯家' }
];
// 以前的默认地点，名字和落点都不对，没有改动过就换成新的
const OLD_DEFAULTS = '逍遥卧室 客栈一楼 大娘病房 盛渔村集市 仙灵岛荷花池 仙灵岛水月宫';

const isPlace = (place) => [place?.sceneId, place?.x, place?.y].every(Number.isInteger) && typeof place.name === 'string' && place.name !== '';

// 校验一份书签，返回问题说明；没有问题时返回 null
export function findPlaceError(places) {
  if (!Array.isArray(places)) return '必须是一个数组';
  const index = places.findIndex((place) => !isPlace(place));
  return index === -1 ? null : `第 ${index + 1} 项缺少 sceneId、x、y（整数）或 name（文字）`;
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    const isUsable = saved && !findPlaceError(saved) && saved.map(({ name }) => name).join(' ') !== OLD_DEFAULTS;
    return isUsable ? saved : DEFAULT_PLACES;
  } catch {
    return DEFAULT_PLACES;
  }
}

let places = load();
const listeners = new Set();

export function savePlaces(next) {
  places = next;
  localStorage.setItem(KEY, JSON.stringify(places));
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getPlaces = () => places;
export const usePlaces = () => React.useSyncExternalStore(subscribe, () => places);

// 场景的名字，取第一个书签；没有时返回空字符串
export const getSceneName = (sceneId) => places.find((place) => place.sceneId === sceneId)?.name ?? '';
export const formatScene = (sceneId) => (getSceneName(sceneId) ? `${getSceneName(sceneId)} #${sceneId}` : `场景 #${sceneId}`);
