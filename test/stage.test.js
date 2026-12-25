// 画面缩放测试：放得下、尽量大，并且每个游戏像素占整数个屏幕像素
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitScale } from '../js/ui/stage.js';

test('普通屏幕取整数倍，由较紧的一边决定', () => {
  assert.equal(fitScale(1440, 860), 4);
  assert.equal(fitScale(1440, 799), 3);
  assert.equal(fitScale(700, 2000), 2);
});

test('高清屏可以取更细的倍数，仍对齐屏幕像素', () => {
  assert.equal(fitScale(1440, 900, 2), 4.5);
  assert.equal(fitScale(390, 844, 3), 1); // 手机竖屏
  assert.equal(fitScale(844, 350, 3), 5 / 3); // 手机横屏
});

test('窗口极小时也至少占一个屏幕像素', () => {
  assert.equal(fitScale(10, 10), 1);
  assert.equal(fitScale(0, -5, 2), 0.5);
});
