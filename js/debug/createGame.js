// 调试接口的实现：功能区只能通过 read / run 与游戏通信，不直接改 state、不经过 window
// 依赖由 ctx 传入，因此可以脱离浏览器测试；真实依赖的组装见 index.js

// 物品、法术、敌人共用一张编号表，只有这一段是能放进背包的物品
const FIRST_ITEM_ID = 61;
const LAST_ITEM_ID = 294;

// 命令因参数或时机不对而被拒绝，message 可以直接展示给使用者
export class CommandError extends Error {}

export function createGame(ctx) {
  const { state } = ctx;

  // 剧情、战斗、菜单进行中插入命令会打乱它们的状态，一律拒绝
  function requireIdle() {
    if (state.currentMode === 'startup') throw new CommandError('请先进入游戏');
    if (state.currentMode === 'battle') throw new CommandError('请先结束战斗');
    if (ctx.isScriptRunning()) throw new CommandError('剧情正在执行，请等它结束');
    if (state.uiMode !== 'operate') throw new CommandError('请先关闭游戏里的菜单或对话');
    if (state.isPaused || state.needToFadeIn) throw new CommandError('正在切换场景，请稍候');
  }

  function requireScene(sceneId) {
    const last = state.scenes.length - 1;
    if (!Number.isInteger(sceneId) || sceneId < 1 || sceneId > last) {
      throw new CommandError(`场景 ID 必须是 1～${last} 的整数`);
    }
    return state.scenes[sceneId];
  }

  // 黑屏后执行 change，无论成败都恢复画面，避免游戏停在黑屏
  async function withFade(change) {
    try {
      await ctx.fadeOut();
      change();
    } finally {
      await ctx.fadeIn();
    }
  }

  const commands = {
    // 传送到场景内能站立的位置；position 为希望的坐标，可省略
    async teleport({ sceneId, position }) {
      const { mapId } = requireScene(sceneId);
      const preferred = position && { x: position.x, y: position.y, half: position.half ?? 0 };
      const landing = ctx.findLanding({ mapId, sceneId, scripts: state.scripts, preferred });
      if (!landing) throw new CommandError(`场景 #${sceneId} 的地图上没有可以站立的位置`);

      if (sceneId === state.sceneId) {
        ctx.setRolePos(landing.x, landing.y, landing.half);
        ctx.redraw();
      } else {
        await withFade(() => {
          ctx.setRolePos(landing.x, landing.y, landing.half);
          ctx.enterScene(sceneId);
        });
      }
      return { sceneId, position: landing };
    },

    // 只切换场景、不改主角坐标；tile 说明主角此刻脚下的情况
    async switchScene({ sceneId }) {
      const { mapId } = requireScene(sceneId);
      if (sceneId === state.sceneId) throw new CommandError(`当前已经在场景 #${sceneId}`);

      const tile = ctx.inspectTile(mapId, { x: state.mx, y: state.my, half: state.mhalf });
      await withFade(() => ctx.enterScene(sceneId));
      return { sceneId, tile };
    },

    async obtainItem({ itemId }) {
      if (!Number.isInteger(itemId) || itemId < FIRST_ITEM_ID || itemId > LAST_ITEM_ID) {
        throw new CommandError(`物品 ID 必须是 ${FIRST_ITEM_ID}～${LAST_ITEM_ID} 的整数`);
      }
      ctx.obtain(itemId);
      return { itemId, count: state.ownItems.filter((id) => id === itemId).length };
    }
  };

  return {
    // 读取游戏状态，selector 不应修改传入的 state
    read(selector) {
      return selector(state);
    },

    // 执行命令；被拒绝时抛出 CommandError
    async run(name, args = {}) {
      if (!Object.hasOwn(commands, name)) throw new Error(`未知的调试命令：${name}`);
      requireIdle();
      return commands[name](args);
    }
  };
}
