// 调试命令。when 说明何时可以执行：idle 只在空闲时，playing 进入游戏后，always 随时；视参数而定时写成函数
// run(args) 返回的结果会交给调用者；参数或时机不对时抛出 CommandError，说明可以直接展示
import { getTouchDistance } from '../engine/walk.js';
import { CommandError } from './errors.js';
import { STEP_KINDS } from './pauser.js';
import { checkValue, isTableKey } from '../data/tables.js';
import { applySetup } from './setup.js';
import { captureValues } from './snapshots.js';
import { describeKey, getEditor, isEditableInBattle, readValue, writeValue } from './values.js';
import { BREAKPOINT_KINDS, WATCH_CONDITIONS } from './watches.js';

// 物品、法术、敌人共用一张编号表，只有这一段是能放进背包的物品
const FIRST_ITEM_ID = 61;
const LAST_ITEM_ID = 294;
const MAX_ITEM_COUNT = 99;
const MAX_MONEY = 9999999;

const ONE_STEP = 32; // 走一步的距离：横 16 加两倍的纵 8

const FLAG = { usable: 1, equipable: 2, toAll: 16, firstRole: 64 };

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

export function requireInteger(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) throw new CommandError(`${label}必须是 ${min}～${max} 的整数`);
  return value;
}

const MAX_AUTO_SNAPSHOTS = 5; // 自动存的快照只留最近几份

const BATTLE_LOST = 1; // battle.start 返回的战斗结果
const BATTLE_STOPPED = 0;

export function createCommands(ctx, { pauser, journal, attention, edits, patcher, sandbox, track }) {
  const { state } = ctx;

  function requireScene(sceneId) {
    requireInteger(sceneId, 1, state.scenes.length - 1, '场景 ID ');
    return state.scenes[sceneId];
  }

  const requireItem = (itemId) => requireInteger(itemId, FIRST_ITEM_ID, LAST_ITEM_ID, '物品 ID ');
  const countItem = (itemId) => state.ownItems.filter((id) => id === itemId).length;

  function requireOwned(itemId) {
    requireItem(itemId);
    if (countItem(itemId) === 0) throw new CommandError('行囊里没有这件物品');
    return state.items[itemId];
  }

  function requirePartyRole(roleIndex) {
    const role = state.party.find(({ index }) => index === roleIndex);
    if (!role) throw new CommandError('这个角色不在队伍里');
    return role;
  }

  async function save(slot) {
    if (!await ctx.saveArchive(slot)) throw new CommandError('保存失败，请检查浏览器的存储空间');
    return { slot };
  }

  async function requireSnapshot(id) {
    const snapshot = await ctx.snapshotStore.get(id);
    if (!snapshot) throw new CommandError('没有这份快照');
    return snapshot;
  }

  async function removeOldAutoSnapshots() {
    const autos = (await ctx.snapshotStore.list()).filter(({ isAuto }) => isAuto).sort((a, b) => b.id - a.id);
    for (const { id } of autos.slice(MAX_AUTO_SNAPSHOTS)) await ctx.snapshotStore.remove(id);
  }

  function setValue(key, value) {
    const battle = ctx.getLive().battle;
    const editor = getEditor(key, state);
    const from = readValue(key, state, battle);
    if (!editor || from === undefined) throw new CommandError('现在不能改这个数值');
    const reason = checkValue(editor, value);
    if (reason) throw new CommandError(`${describeKey(key).label || '数量'}${reason}`);
    writeValue(key, value, state, battle);
    ctx.redraw();
    return { key, from, value };
  }

  // 从头到尾打一场沙盒战斗，结束后回到开战之前。onStart 在战场布置好、开始选择指令时调用
  async function runSandbox({ teamId, battlefieldId, isBoss, changes, strategies, isReturning }, onStart) {
    const save = ctx.createSave();
    const keptEdits = [...edits];
    let isLost = false;
    const off = ctx.onProbe('battleStart', onStart);
    sandbox.current = { teamId, isAuto: !!strategies, willReturn: isReturning || changes.length > 0 };
    try {
      applySetup(changes, state);
      patcher.setExtra(changes.filter(({ key }) => isTableKey(key)));
      state.battlefieldId = battlefieldId;
      ctx.setAutoPlay(strategies && ((roleIndex) => strategies[roleIndex]));
      isLost = await ctx.startBattle(teamId, isBoss) === BATTLE_LOST;
    } finally {
      off();
      sandbox.cancelStop?.(); // 点了“不打了”但战斗先自己结束了，别留到下一场
      ctx.setAutoPlay(null);
      patcher.setExtra([]);
      sandbox.current = null;
      if (isReturning || isLost || changes.length > 0) {
        await track({ kind: 'restore' }, () => ctx.restoreSave(save));
        keptEdits.forEach(([key, edit]) => edits.set(key, edit)); // 读档会清空改动清单
        ctx.setRolePos(state.mx, state.my, state.mhalf);
      }
      ctx.redraw();
      if (state.needToFadeIn) await ctx.fadeIn(); // 战斗里的剧情可能停在黑屏
    }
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

  // 直接进入场景，战斗背景换成正常走过来时的。换过时返回 { battlefield: { id, sceneId } }，sceneId 为原本设定它的场景
  async function jumpTo(sceneId, prepare = () => {}) {
    const battlefield = ctx.inferBattlefield(sceneId, state.sceneId);
    const isChanged = battlefield !== null && battlefield.id !== state.battlefieldId;
    await withFade(() => {
      prepare();
      if (isChanged) state.battlefieldId = battlefield.id; // 进入脚本若自己设定，随后会盖过它
      ctx.enterScene(sceneId);
    });
    return isChanged && battlefield.sceneId !== sceneId ? { battlefield } : {};
  }

  async function moveParty(sceneId, { x, y, half }) {
    if (sceneId !== state.sceneId) return jumpTo(sceneId, () => ctx.setRolePos(x, y, half));
    ctx.setRolePos(x, y, half);
    ctx.redraw();
    return {};
  }

  return {
    // ---- 场景与位置 ----

    // 传送到场景内能站立的位置；position 为希望的坐标，可省略
    teleport: { when: 'idle', async run({ sceneId, position }) {
      const { mapId } = requireScene(sceneId);
      const preferred = position && { x: position.x, y: position.y, half: position.half ?? 0 };
      const landing = ctx.findLanding({ mapId, sceneId, scripts: state.scripts, preferred });
      if (!landing) throw new CommandError(`场景 #${sceneId} 的地图上没有可以站立的位置`);

      return { sceneId, position: landing, ...await moveParty(sceneId, landing) };
    } },

    // 走到某个物件旁边并面向它。碰到就触发的，停在触发范围外一步
    visitObject: { when: 'idle', async run({ id }) {
      const npc = ctx.describeNpc(id);
      if (!npc?.sceneId) throw new CommandError(`没有编号为 #${id} 的物件`);
      const { mapId } = state.scenes[npc.sceneId];
      const landing = ctx.findLandingBeside(mapId, npc.tile, Math.max(ONE_STEP, getTouchDistance(npc.trigMode)));
      if (!landing) throw new CommandError(`物件 #${id} 附近没有可以站立的位置`);
      const { dir, ...position } = landing;
      const moved = await moveParty(npc.sceneId, position);
      ctx.turnLeader(dir);
      ctx.redraw();
      return { id, sceneId: npc.sceneId, position, ...moved };
    } },

    // 只切换场景、不改主角坐标；tile 说明主角此刻脚下的情况
    switchScene: { when: 'idle', async run({ sceneId }) {
      const { mapId } = requireScene(sceneId);
      if (sceneId === state.sceneId) throw new CommandError(`当前已经在场景 #${sceneId}`);

      const tile = ctx.inspectTile(mapId, { x: state.mx, y: state.my, half: state.mhalf });
      return { sceneId, tile, ...await jumpTo(sceneId) };
    } },

    // 把主角放到指定的格子，哪怕那里不能站人；tile 说明那一格的情况
    moveTo: { when: 'idle', run({ x, y, half = 0 }) {
      const tile = ctx.inspectTile(state.mapId, { x, y, half });
      if (tile === 'outside') throw new CommandError('坐标超出地图：X 为 0～63，Y 为 0～127，半格为 0 或 1');
      ctx.setRolePos(x, y, half);
      ctx.redraw();
      return { x, y, half, tile };
    } },

    // ---- 行囊 ----

    obtainItem: { when: 'idle', run({ itemId, count = 1 }) {
      requireItem(itemId);
      requireInteger(count, 1, MAX_ITEM_COUNT, '数量');
      ctx.obtain(itemId, count);
      return { itemId, count: countItem(itemId) };
    } },

    // 使用道具：效果由原版脚本决定。作用于全体的交给主循环执行，与在菜单里使用相同
    useItem: { when: 'idle', async run({ itemId, roleIndex = state.party[0]?.index }) {
      const item = requireOwned(itemId);
      if (!(item.flags & FLAG.usable)) throw new CommandError('这件物品不能使用');
      if (item.flags & FLAG.toAll) {
        ctx.startItemScript(itemId);
        return { itemId, isQueued: true };
      }
      const role = requirePartyRole(roleIndex);
      const isDone = await ctx.useItemOn(itemId, role);
      if (!isDone) throw new CommandError('现在使用没有效果');
      return { itemId, count: countItem(itemId) };
    } },

    equipItem: { when: 'idle', run({ itemId, roleIndex }) {
      const item = requireOwned(itemId);
      const role = requirePartyRole(roleIndex);
      const part = ctx.getEquipPart(itemId);
      if (!(item.flags & FLAG.equipable) || part < 0) throw new CommandError('这件物品不能装备');
      if (!(item.flags & (FLAG.firstRole << roleIndex))) throw new CommandError('这个角色不能装备它');
      ctx.equipItem(role, part, itemId);
      return { itemId, part };
    } },

    unequipItem: { when: 'idle', run({ roleIndex, part }) {
      const role = requirePartyRole(roleIndex);
      const itemId = role.equipments[part];
      if (!itemId) throw new CommandError('这个部位没有装备');
      ctx.equipItem(role, part, 0);
      return { itemId, part };
    } },

    setMoney: { when: 'idle', run({ amount }) {
      state.money = requireInteger(amount, 0, MAX_MONEY, '金钱');
      return { amount };
    } },

    // ---- 修改数值 ----

    // 改一个数值，键见 values.js。只影响正在玩的这一局
    setValue: { when: ({ key }) => (isEditableInBattle(key) ? 'playing' : 'idle'), run: ({ key, value }) => setValue(key, value) },

    // 撤销对一个数值的修改，改回第一次修改之前
    undoEdit: { when: ({ key }) => (isEditableInBattle(key) ? 'playing' : 'idle'), run({ key }) {
      const edit = edits.get(key);
      if (!edit) throw new CommandError('没有改过这个数值');
      const part = key.match(/^role (\d) equip(\d)$/);
      if (part) ctx.equipItem(state.roles[Number(part[1])], Number(part[2]), edit.from);
      else setValue(key, edit.from);
      edits.delete(key);
      return edit;
    } },

    // 换上一组对原版数据表的修改，见 patcher.js
    setPatch: { when: 'always', run: ({ isEnabled, changes }) => patcher.set({ isEnabled, changes }) },

    // ---- 存档 ----

    saveGame: { when: 'idle', async run({ slot }) {
      requireInteger(slot, 1, 9999, '存档编号');
      return save(slot);
    } },

    // 存到一个没用过的编号
    saveNewGame: { when: 'idle', async run() {
      return save(Math.max(ctx.builtInSaves, ...await ctx.listSaveSlots()) + 1);
    } },

    loadGame: { when: 'idle', async run({ slot }) {
      requireInteger(slot, 1, 9999, '存档编号');
      const isBuiltIn = slot <= ctx.builtInSaves;
      if (!isBuiltIn && !(await ctx.listSaveSlots()).includes(slot)) throw new CommandError(`没有存档 #${slot}`);
      if (!await ctx.loadArchive(slot)) throw new CommandError(`存档 #${slot} 读取失败`);
      ctx.setRolePos(state.mx, state.my, state.mhalf);
      ctx.redraw();
      return { slot, sceneId: state.sceneId };
    } },

    // ---- 快照 ----

    takeSnapshot: { when: 'idle', async run({ name = '', isAuto = false }) {
      const snapshot = { name, isAuto, time: Date.now(), buffer: ctx.createSave(), ...captureValues(state) };
      const id = await ctx.snapshotStore.put(snapshot);
      if (isAuto) await removeOldAutoSnapshots();
      return { id, name };
    } },

    restoreSnapshot: { when: 'idle', async run({ id }) {
      const { name, buffer } = await requireSnapshot(id);
      ctx.restoreSave(buffer);
      ctx.setRolePos(state.mx, state.my, state.mhalf);
      ctx.redraw();
      return { id, name, sceneId: state.sceneId };
    } },

    // 改名后的快照不再当作自动存的，不会被清理
    renameSnapshot: { when: 'always', async run({ id, name }) {
      await ctx.snapshotStore.put({ ...await requireSnapshot(id), name, isAuto: false });
    } },
    removeSnapshot: { when: 'always', run: ({ id }) => ctx.snapshotStore.remove(id) },

    // ---- 沙盒 ----

    // 与任意敌队开打，开战后返回。changes 为开战前的布置，见 setup.js；strategies 为自动出招的打法 { 角色编号: 打法 }，null 表示自己打
    // isReturning 为 false 时，打赢或逃走的结果会留下；打输或做过布置的总会回到开战之前
    startBattle: { when: 'idle', async run({ teamId, battlefieldId = state.battlefieldId, isBoss = false, changes = [], strategies = null, isReturning = true }) {
      if (!ctx.hasTeam(teamId)) throw new CommandError(`没有编号为 #${teamId} 的敌队`);
      requireInteger(battlefieldId, 0, ctx.battlefieldCount() - 1, '战场编号');
      await new Promise((resolve, reject) => {
        runSandbox({ teamId, battlefieldId, isBoss, changes, strategies, isReturning }, resolve).catch(reject);
      });
      return { teamId };
    } },

    // 改为自动出招，或改回自己打（strategies 为 null）
    setAutoPlay: { when: 'playing', run({ strategies }) {
      if (!sandbox.current) throw new CommandError('只有沙盒战斗能自动出招');
      sandbox.current = { ...sandbox.current, isAuto: !!strategies };
      ctx.setAutoPlay(strategies && ((roleIndex) => strategies[roleIndex]));
    } },

    // 不打了。要等正在进行的行动做完
    stopBattle: { when: 'playing', run() {
      if (!sandbox.current) throw new CommandError('现在没有沙盒战斗');
      const { field } = ctx.getLive().battle ?? {};
      if (field?.phase === 'select' && field.showCommandUI) {
        ctx.setBattleResult(BATTLE_STOPPED);
        return;
      }
      sandbox.cancelStop?.();
      const off = ctx.onProbe('actionEnd', () => {
        sandbox.cancelStop();
        ctx.setBattleResult(BATTLE_STOPPED);
      });
      sandbox.cancelStop = () => { off(); sandbox.cancelStop = null; };
    } },

    // ---- 盯住与断点，见 watches.js ----

    setWatches: { when: 'always', run({ watches }) {
      for (const { key, when, value } of watches) {
        if (typeof key !== 'string' || !WATCH_CONDITIONS.includes(when)) throw new CommandError('盯住的条件有误');
        if (when !== 'change' && !Number.isInteger(value)) throw new CommandError('请填写要比较的整数');
      }
      attention.watches = watches;
    } },
    setBreakpoints: { when: 'always', run({ breakpoints }) {
      for (const { kind, id } of breakpoints) {
        if (!BREAKPOINT_KINDS.includes(kind) || !Number.isInteger(id)) throw new CommandError('断点有误');
        if (kind === 'script' && !state.scripts[id]) throw new CommandError(`没有编号为 #${id} 的指令`);
      }
      attention.breakpoints = breakpoints;
    } },

    // ---- 日志 ----

    clearJournal: { when: 'always', run: () => journal.clear() },
    // 自动脚本每帧都在执行，只记录这些物件的
    followObjects: { when: 'always', run: ({ ids }) => journal.follow(ids) },

    // ---- 运行 ----

    setSpeed: { when: 'always', run({ speed }) {
      if (!SPEEDS.includes(speed)) throw new CommandError(`速度只能是 ${SPEEDS.join('、')} 倍`);
      ctx.timing.speed = speed;
      return { speed };
    } },

    pause: { when: 'playing', run: () => pauser.pause() },
    resume: { when: 'always', run: () => pauser.resume() },
    step: { when: 'playing', run({ kind }) {
      if (!STEP_KINDS.includes(kind)) throw new CommandError(`不能按 ${kind} 单步`);
      pauser.step(kind);
    } },
    abortScript: { when: 'always', run() {
      if (pauser.getStatus().stoppedAt?.kind !== 'instruction') throw new CommandError('只有停在指令上时才能中断脚本');
      pauser.abortScript();
    } }
  };
}
