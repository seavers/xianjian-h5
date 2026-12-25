// 资料库网址测试：解析、生成，以及切换分区后保留原来的位置
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECTIONS, emptyVisit, formatRoute, parseRoute, visit } from '../dashboard/libraryRoute.js';

const open = (visited, hash) => visit(visited, parseRoute(hash));

test('网址可以来回转换，每个栏目都能打开', () => {
  for (const [section, tabs] of Object.entries(SECTIONS)) {
    for (const tab of tabs) {
      assert.deepEqual(parseRoute(formatRoute(section, tab, 12)), { section, tab, id: 12 });
      assert.deepEqual(parseRoute(formatRoute(section, tab)), { section, tab, id: null });
    }
  }
  assert.equal(formatRoute('image', 'mgo', 0), '#image/mgo/0');
});

test('写错的网址不报错，回到能显示的页面', () => {
  assert.deepEqual(parseRoute(''), { section: 'game', tab: null, id: null });
  assert.deepEqual(parseRoute('#nothing/npc/1'), { section: 'game', tab: null, id: null });
  assert.deepEqual(parseRoute('#constructor'), { section: 'game', tab: null, id: null });
  assert.deepEqual(parseRoute('#battle/npc/1'), { section: 'battle', tab: null, id: null });
  for (const id of ['-1', '1.5', 'abc', '', '99999999']) {
    assert.equal(parseRoute(`#game/npc/${id}`).id, null, id);
  }
});

test('切到别的栏目或分区再回来，仍停在原来的位置', () => {
  let visited = open(emptyVisit, '#game/npc/12');
  visited = open(visited, '#game/item/99');
  visited = open(visited, '#battle/enemy/3');
  assert.equal(visited.section, 'battle');

  visited = open(visited, '#game');
  assert.equal(visited.pages.game.tab, 'item');
  visited = open(visited, '#game/npc');
  assert.deepEqual(visited.pages.game, { tab: 'npc', ids: { npc: 12, item: 99 } });
  assert.deepEqual(visited.pages.battle, { tab: 'enemy', ids: { enemy: 3 } });
});
