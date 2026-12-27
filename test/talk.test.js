// 对白测试：停顿后自动接下去的句子、按键才继续的句子、会自己关闭的小窗口
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import './helpers/battleEnv.js';

const { state } = await import('../js/engine/state.js');
const { Talk } = await import('../js/ui/talk.js');
const { Script } = await import('../js/engine/script.js');

const settle = async () => { for (let i = 0; i < 400; i++) await new Promise(setImmediate); };
// 执行一句对白，返回是否不按键就结束了
async function runs(action) {
  let isDone = false;
  const done = action().then(() => { isDone = true; });
  await settle();
  const isAutomatic = isDone;
  for (let i = 0; i < 20 && !isDone; i++) { Talk.onInput('blank'); await settle(); }
  await done;
  return isAutomatic;
}
// 86 号的最后一个字恰好含有与停顿符相同的字节，不能误认
const LINE = { paused: 319, plain: 86 };

beforeEach(() => {
  Talk.resetTalk();
  Object.assign(state, { currentMode: 'game', uiMode: 'operate', scripts: [{ code: 0 }] });
  Script.activeThread = null;
});

test('句尾带停顿的对白自动接下去，其余的要等按键', async () => {
  Script.activeThread = { scriptId: 1 }; // 后面没有别的对白
  state.scripts = [{ code: 0 }, { code: 0xFFFF }, { code: 0x47 }];
  assert.equal(await runs(() => Talk.drawTalk(LINE.paused)), true);
  Talk.resetTalk();
  assert.equal(await runs(() => Talk.drawTalk(LINE.plain)), false);
});

test('0x4D 等任意键：按键后恢复原来的操作状态', async () => {
  assert.equal(await runs(() => Talk.waitAnyKey()), false);
  assert.equal(state.uiMode, 'operate');
});
