// 系统菜单测试：音乐、音效的开关与结束游戏
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import './helpers/battleEnv.js';

/** @type {any} */ (document).getElementById = () => ({ style: {} });
const { isAnyAudioOn, isAudioOn, onAudioChange, setAllAudioOn } = await import('../js/resources/audioSettings.js');
const { state } = await import('../js/engine/state.js');
const { ESC } = await import('../js/esc/esc.js');
const { screens } = await import('../js/ui/screenStack.js');

const settle = () => new Promise(setImmediate);
const press = async (...keys) => { for (const key of keys) { await screens.onInput(key); await settle(); } };
const MUSIC = 2; // 从上往下第几项
const EFFECTS = 3;
const QUIT = 4;
// 菜单会停在上次那一项，因此按离当前位置的距离移动
const ITEM_COUNT = 5;
let current = 0;
const pick = async (position) => {
  ESC.onSystem();
  await press(...Array((position - current + ITEM_COUNT) % ITEM_COUNT).fill('down'), 'blank');
  current = position;
};

beforeEach(() => {
  Object.assign(state, { currentMode: 'game', uiMode: 'operate' });
  setAllAudioOn(true);
});

test('音乐与音效分别开关，取消时不变', async () => {
  let notices = 0;
  onAudioChange(() => { notices++; });
  await pick(MUSIC);
  await press('left', 'blank');
  assert.deepEqual([isAudioOn('music'), isAudioOn('effects'), isAnyAudioOn(), state.uiMode, notices], [false, true, true, 'operate', 1]);
  await pick(MUSIC);
  await press('ESC');
  assert.equal(isAudioOn('music'), false);
  await pick(EFFECTS);
  await press('ESC');
  assert.equal(isAudioOn('effects'), true);
  await pick(MUSIC);
  await press('left', 'blank');
  assert.equal(isAudioOn('music'), true);
});

test('没有单独设过时，沿用旧版的总开关', () => {
  const { getItem } = localStorage;
  localStorage.getItem = (key) => (key === 'sound_enabled' ? 'false' : null);
  assert.equal(isAnyAudioOn(), false);
  localStorage.getItem = getItem;
});

test('结束游戏要先确认，默认为否', async () => {
  const visited = [];
  /** @type {any} */ (globalThis).location = { pathname: '/play.html', assign: (url) => visited.push(url) };
  await pick(QUIT);
  await press('blank');
  assert.deepEqual([visited, state.uiMode], [[], 'operate']);
  await pick(QUIT);
  await press('right', 'blank');
  for (let i = 0; i < 2000 && visited.length === 0; i++) await settle();
  assert.deepEqual(visited, ['/play.html']);
});
