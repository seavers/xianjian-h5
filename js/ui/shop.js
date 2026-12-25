import { state } from '../engine/state.js';
import { loadBall, loadPic } from '../resources/pal.js';
import { loadMkf } from '../resources/loader.js';
import { UI } from './panel.js';
import { update } from './draw.js';
import { Confirm } from './confirm.js';
import { screens } from './screenStack.js';

// 卖出时确认按钮的位置
const SELL_CONFIRM_LAYOUT = { no: { box: 120, word: 136 }, yes: { box: 200, word: 211 } };

export const Shop = {
  storeId: 0,
  storeItems: [],
  sellableItems: [],
  selectedIndex: 0,
  scrollIndex: 0, // 滚动视口起始索引
  confirming: false, // 确认框打开期间，列表不显示选中项
  isSelling: false, // 标识当前是否在卖出模式下

  // 打开买入菜单，玩家退出后 Promise 完成
  async open(storeId) {
    this.ensureStoresLoaded();

    this.storeItems = state.stores[storeId] || [];
    if (this.storeItems.length === 0) {
      console.warn(`[Shop] 商店 ID ${storeId} 内没有可售商品`);
      return;
    }

    this.storeId = storeId;
    await this.show(false);
  },

  // 打开卖出菜单，玩家退出后 Promise 完成
  async openSellMenu() {
    await this.show(true);
  },

  show(isSelling) {
    this.isSelling = isSelling;
    this.selectedIndex = 0;
    this.scrollIndex = 0;
    update(true); // 先把场景画到最新，菜单期间场景不再刷新
    return screens.open(this);
  },

  ensureStoresLoaded() {
    if (!state.stores || state.stores.length === 0) {
      const data = loadMkf('data.mkf', 0);
      if (!data) return;

      const view = data.toDataView();
      const num = data.length / 18; // 每个商店 9 个 WORD (18 字节)
      state.stores = [];

      for (let i = 0; i < num; i++) {
        const items = [];
        for (let j = 0; j < 9; j++) {
          const itemId = view.nextShort();
          if (itemId !== 0) {
            items.push(itemId);
          }
        }
        state.stores.push(items);
      }
      console.log(`载入商店数据 ${state.stores.length} 个`);
    }
  },

  draw() {
    const startupCtx = state.contexts.startup;
    if (this.isSelling) {
      this.drawSellMenu(startupCtx);
    } else {
      this.drawBuyMenu(startupCtx);
    }
  },

  drawBuyMenu(startupCtx) {
    // 步骤 1：绘制右侧可供挑选的商品大卷轴框 (x: 122, y: 8, width: 9, height: 9)
    UI.drawScrollBox(122, 8, 9, 9);

    const highlightColor = UI.getBlinkColor();
    const normalColor = 0xD4D0C0;

    // 步骤 2：逐行渲染当前商店商品名称和价格 (限制最大可见为 9，且防止溢出大红框)
    for (let i = 0; i < 9; i++) {
      const itemIdx = this.scrollIndex + i;
      if (itemIdx >= this.storeItems.length) break;

      const itemId = this.storeItems[itemIdx];
      const itemConfig = state.items[itemId];
      if (!itemConfig) continue;

      const isSelected = (this.selectedIndex === itemIdx && !this.confirming);
      const color = isSelected ? highlightColor : normalColor;

      // 绘制商品名称
      UI.drawWord(itemId, 150, 22 + i * 18, color);

      // 绘制商品价格 (数字比文字偏下 5 像素以完美对齐)
      UI.drawNum(itemConfig.gold, 268, 27 + i * 18, 'yellow');
    }

    // 步骤 3：绘制左上方选中商品的挂画大底框及其球形大图标 (x: 40, y: 8)
    const boxImg = loadPic(71);
    if (boxImg) {
      startupCtx.drawImage(boxImg, 40, 8);
    }

    const currentItemId = this.storeItems[this.selectedIndex];
    const currentItemConfig = state.items[currentItemId];
    if (currentItemConfig) {
      const ballImg = loadBall(currentItemConfig.roleId);
      if (ballImg) {
        startupCtx.drawImage(ballImg, 48, 15);
      }
    }

    // 步骤 4：计算并绘制左侧“现有”及数量框 (现有短语 ID: 35)
    UI.drawLabel(20, 100, 5);
    UI.drawWord(35, 28, 109, 0x000000);

    // 检索计算自己行囊及各名队员装备中所包含的此商品总数
    let count = state.ownItems.filter(id => id === currentItemId).length;
    for (const role of state.party) {
      if (role && role.equipments) {
        for (let part = 0; part < 6; part++) {
          if (role.equipments[part] === currentItemId) {
            count++;
          }
        }
      }
    }
    // 数字偏下 4 像素（109 + 4 = 113）以与文字在卷轴小框内垂直居中对齐
    UI.drawNum(count, 102, 113, 'yellow');

    // 步骤 5：绘制左侧“金钱”及金额框 (金钱短语 ID: 21)
    UI.drawLabel(20, 141, 5);
    UI.drawWord(21, 28, 150, 0x000000);
    // 数字偏下 4 像素（150 + 4 = 154）以与文字在卷轴小框内垂直居中对齐
    UI.drawNum(state.money, 102, 154, 'yellow');
  },

  drawSellMenu(startupCtx) {
    // 步骤 1.1：从玩家行囊中统计出所有可售卖的道具 (flags & 4 代表可售)
    const sellableItems = [];
    const itemCounts = {};
    const ownItems = state.ownItems || [];
    for (const id of ownItems) {
      const itemConfig = state.items[id];
      if (itemConfig && (itemConfig.flags & 4) !== 0) {
        if (itemCounts[id] === undefined) {
          itemCounts[id] = 0;
          sellableItems.push(id);
        }
        itemCounts[id]++;
      }
    }

    this.sellableItems = sellableItems; // 存储可售物品列表，供输入处理模块使用

    // 步骤 1.2：边界检查与保护
    if (this.selectedIndex >= sellableItems.length) {
      this.selectedIndex = Math.max(0, sellableItems.length - 1);
    }
    if (this.selectedIndex < 0) {
      this.selectedIndex = 0;
    }

    // 步骤 1.3：动态调整可见行数滚动 (3 列网格，可见为 7 行)
    this.adjustSellScroll(sellableItems.length);

    // 步骤 2：在顶部绘制三列可售卖道具的大红框背景 (0, 0, width: 18, height: 7, style: 10)
    UI.drawScrollBox(0, 0, 18, 7);

    const highlightColor = UI.getBlinkColor();
    const normalColor = 0xD4D0C0;

    // 步骤 3：逐个绘制当前可视行的行囊道具名称与持有数量
    const n = sellableItems.length;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 3);
      const col = i % 3;

      // 如果超出当前可视视口（最多 7 行），则不渲染
      if (row < this.scrollIndex || row >= this.scrollIndex + 7) {
        continue;
      }

      const itemId = sellableItems[i];
      const xText = 28 + col * 88;
      const yText = 16 + (row - this.scrollIndex) * 18;
      const isSelected = (i === this.selectedIndex && !this.confirming);

      const color = isSelected ? highlightColor : normalColor;
      UI.drawWord(itemId, xText, yText, color);

      // 绘制数量 (只有大于 1 时才显示，数字偏下 4 像素对齐)
      const count = itemCounts[itemId];
      if (count > 1) {
        UI.drawNum(count, xText + 72, yText + 4, 'cyan');
      }

      // 绘制三角形选择指示器 (固定在第二个中文字符右侧)
      if (isSelected) {
        const arrowImg = loadPic(70);
        if (arrowImg) {
          startupCtx.drawImage(arrowImg, xText + 25, yText + 10);
        }
      }
    }

    // 步骤 4：在左下方绘制大挂画底框与大道具球 (0, 140)
    const boxImg = loadPic(71);
    if (boxImg) {
      startupCtx.drawImage(boxImg, 0, 140);
    }

    // 步骤 5：如果当前有选中的可售物品，在底框中央绘制大图标，并渲染金钱和售价框
    if (n > 0 && this.selectedIndex < n) {
      const currentItemId = sellableItems[this.selectedIndex];
      const currentItemConfig = state.items[currentItemId];
      if (currentItemConfig) {
        const ballImg = loadBall(currentItemConfig.roleId);
        if (ballImg) {
          startupCtx.drawImage(ballImg, 8, 147);
        }
      }

      // 绘制金钱标签框 (x: 100, y: 150) 与金钱数值 (居中对齐)
      UI.drawLabel(100, 150, 5);
      UI.drawWord(21, 108, 159, 0x000000);
      UI.drawNum(state.money, 188, 163, 'yellow');

      // 绘制售价标签框 (x: 224, y: 150) 与售价数值 (原价的一半，居中对齐)
      UI.drawLabel(224, 150, 5);
      UI.drawWord(25, 232, 159, 0x000000);
      if (currentItemConfig) {
        const price = Math.floor(currentItemConfig.gold / 2);
        UI.drawNum(price, 312, 163, 'yellow');
      }
    } else {
      // 若无可售道具，只绘制默认金钱框即可
      UI.drawLabel(100, 150, 5);
      UI.drawWord(21, 108, 159, 0x000000);
      UI.drawNum(state.money, 188, 163, 'yellow');
    }
  },

  adjustScroll() {
    if (this.selectedIndex < this.scrollIndex) {
      this.scrollIndex = this.selectedIndex;
    } else if (this.selectedIndex >= this.scrollIndex + 9) {
      this.scrollIndex = this.selectedIndex - 9 + 1;
    }
    this.scrollIndex = Math.max(0, Math.min(this.scrollIndex, this.storeItems.length - 9));
  },

  adjustSellScroll(totalCount) {
    const totalRows = Math.ceil(totalCount / 3);
    const currentRow = Math.floor(this.selectedIndex / 3);

    if (currentRow < this.scrollIndex) {
      this.scrollIndex = currentRow;
    } else if (currentRow >= this.scrollIndex + 7) {
      this.scrollIndex = currentRow - 7 + 1;
    }
    this.scrollIndex = Math.max(0, Math.min(this.scrollIndex, totalRows - 7));
  },

  onInput(input) {
    if (input === 'ESC' || input === 'e') {
      screens.close(this);
      return;
    }
    return this.isSelling ? this.onSellInput(input) : this.onBuyInput(input);
  },

  async confirm(layout) {
    this.confirming = true;
    const isConfirmed = await Confirm.open(layout);
    this.confirming = false;
    return isConfirmed;
  },

  async onBuyInput(input) {
    const itemCount = this.storeItems.length;
    switch (input) {
      case 'up':
        this.selectedIndex = (this.selectedIndex - 1 + itemCount) % itemCount;
        this.adjustScroll();
        break;
      case 'down':
        this.selectedIndex = (this.selectedIndex + 1) % itemCount;
        this.adjustScroll();
        break;
      case 'blank': {
        const itemId = this.storeItems[this.selectedIndex];
        const price = state.items[itemId].gold;
        // 仅在金钱足够时，才弹出确认框
        if (state.money >= price && await this.confirm()) {
          state.money -= price;
          state.ownItems.push(itemId);
        }
        break;
      }
    }
  },

  async onSellInput(input) {
    const itemCount = this.sellableItems.length;
    if (itemCount === 0) return;

    switch (input) {
      case 'up':
        if (this.selectedIndex >= 3) this.selectedIndex -= 3;
        break;
      case 'down':
        if (this.selectedIndex + 3 < itemCount) this.selectedIndex += 3;
        break;
      case 'left':
        if (this.selectedIndex > 0) this.selectedIndex--;
        break;
      case 'right':
        if (this.selectedIndex + 1 < itemCount) this.selectedIndex++;
        break;
      case 'blank': {
        const itemId = this.sellableItems[this.selectedIndex];
        if (await this.confirm(SELL_CONFIRM_LAYOUT)) {
          // 减去行囊内此道具一件，并得到原价的一半
          state.ownItems.splice(state.ownItems.indexOf(itemId), 1);
          state.money += Math.floor(state.items[itemId].gold / 2);
        }
        break;
      }
    }
  }
};
