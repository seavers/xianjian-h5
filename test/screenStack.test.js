// 界面栈测试：显示与还原、输入归属、关闭顺序、常驻界面
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { createScreenStack } from '../js/ui/screenStack.js';

let state, visible, drawn, screens;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setInterval'] });
  state = { uiMode: 'operate' };
  visible = false;
  drawn = [];
  screens = createScreenStack({
    state,
    clearCanvas: () => { drawn = []; },
    setVisible: (value) => { visible = value; }
  });
});

function createScreen(name, extra = {}) {
  const inputs = [];
  return { name, inputs, draw: () => drawn.push(name), onInput: (input) => { inputs.push(input); }, ...extra };
}

test('打开时显示并接管输入，关闭时还原并返回结果', async () => {
  const confirm = createScreen('confirm');
  const result = screens.open(confirm);
  assert.deepEqual([state.uiMode, visible, drawn], ['menu', true, ['confirm']]);
  screens.close(confirm, true);
  assert.deepEqual([state.uiMode, visible], ['operate', false]);
  assert.equal(await result, true);
});

test('界面叠放：从下往上绘制，输入只给栈顶', async () => {
  const [menu, confirm] = [createScreen('menu'), createScreen('confirm')];
  screens.open(menu);
  screens.open(confirm);
  assert.deepEqual(drawn, ['menu', 'confirm']);
  await screens.onInput('up');
  assert.deepEqual([menu.inputs, confirm.inputs], [[], ['up']]);

  // 关掉上层后，下层仍然显示并重新接收输入
  screens.close(confirm);
  assert.deepEqual([state.uiMode, visible, drawn], ['menu', true, ['menu']]);
  await screens.onInput('down');
  assert.deepEqual(menu.inputs, ['down']);
});

test('在对话期间打开界面，关闭后还原为对话模式', () => {
  const menu = createScreen('menu');
  screens.open(menu);
  state.uiMode = 'talk'; // 菜单里使用物品触发了对话
  const confirm = createScreen('confirm');
  screens.open(confirm);
  assert.equal(state.uiMode, 'menu');
  screens.close(confirm);
  assert.equal(state.uiMode, 'talk');
});

test('关闭下层界面时，上层一并关闭；重复关闭不起作用', async () => {
  const [menu, item] = [createScreen('menu'), createScreen('item')];
  const results = [screens.open(menu), screens.open(item)];
  screens.close(menu, 'done');
  assert.deepEqual(await Promise.all(results), ['done', undefined]);
  assert.deepEqual([state.uiMode, visible], ['operate', false]);

  state.uiMode = 'block';
  screens.close(menu);
  assert.equal(state.uiMode, 'block');
});

test('关闭全部时保留常驻的标题页', () => {
  const title = createScreen('title', { permanent: true });
  screens.open(title);
  screens.closeAll();
  assert.deepEqual([state.uiMode, visible, drawn], ['menu', true, ['title']]);

  screens.open(createScreen('load'));
  screens.open(createScreen('confirm'));
  screens.closeAll();
  assert.deepEqual([state.uiMode, visible, drawn], ['menu', true, ['title']]);

  screens.close(title);
  assert.deepEqual([state.uiMode, visible], ['operate', false]);
});

test('按键处理未完成时忽略新按键，但其上打开的界面可以操作', async () => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const received = [];
  const item = createScreen('item', { onInput: (input) => { received.push(input); return pending; } });
  screens.open(item);
  const first = screens.onInput('blank');
  await screens.onInput('blank');
  assert.deepEqual(received, ['blank']);

  const confirm = createScreen('confirm');
  screens.open(confirm);
  await screens.onInput('left');
  assert.deepEqual(confirm.inputs, ['left']);
  screens.close(confirm);

  finish();
  await first;
  screens.onInput('up');
  assert.deepEqual(received, ['blank', 'up']);
});

test('按键处理出错后仍能继续操作', async () => {
  let shouldFail = true;
  const menu = createScreen('menu', { onInput: () => { if (shouldFail) throw new Error('坏了'); menu.inputs.push('ok'); } });
  screens.open(menu);
  await assert.rejects(screens.onInput('up'), /坏了/);
  shouldFail = false;
  await screens.onInput('up');
  assert.deepEqual(menu.inputs, ['ok']);
});

test('打开期间定时重绘，全部关闭后停止', () => {
  const menu = createScreen('menu', { draw: mock.fn() });
  screens.open(menu);
  mock.timers.tick(160);
  assert.equal(menu.draw.mock.callCount(), 3);
  screens.close(menu);
  mock.timers.tick(160);
  assert.equal(menu.draw.mock.callCount(), 3);
});

test('点击默认当作方向键，界面可以指定改发的按键；没有界面时输入被忽略', async () => {
  await screens.onInput('up');
  await screens.onTap('up');
  const [title, menu] = [createScreen('title', { tapInput: 'blank' }), createScreen('menu')];
  screens.open(title);
  await screens.onTap('up');
  screens.open(menu);
  await screens.onTap('up');
  assert.deepEqual([title.inputs, menu.inputs], [['blank'], ['up']]);
});

test('有方向盘时点画面没有对应的方向，只有指定了按键的界面响应', async () => {
  const [title, menu] = [createScreen('title', { tapInput: 'blank' }), createScreen('menu')];
  screens.open(title);
  await screens.onTap(null);
  screens.open(menu);
  await screens.onTap(null);
  assert.deepEqual([title.inputs, menu.inputs], [['blank'], []]);
});
