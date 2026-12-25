// 把原版资源解析成 state 里的数据表。只填数据，不启动游戏，因此资料库页面也能单独使用。
import { loadMagics } from '../battle/battleData.js';
import { state } from '../engine/state.js';
import { load, loadMkf } from '../resources/loader.js';
import { loadDat, loadSss } from '../resources/pal.js';
import { intToShort } from '../utils/number.js';

export function loadGameTables() {
  initEventObject();
  initScript();
  initScene();
  initItem();
  loadMagics();
  initDat();
  initDesc();
  initPlayerRoles();
}

function initEventObject() {
  const sssId = 0;
  const data = loadSss(sssId);
  const view = data.toDataView();

  state.eventObjects[0] = null;

  const num = data.length / 32; // 每个 32 字节
  for (let i = 0; i < num; i++) {
    const obj = {
      type: 'npc',
      id: i + 1, // base 1
      nouse: intToShort(view.nextShort()),
      x: view.nextShort(),
      y: view.nextShort(),
      layer: view.nextShort(),
      trigScr: view.nextShort(),
      autoScr: view.nextShort(),
      state: intToShort(view.nextShort()), // 负数表示暂时隐藏
      trigMode: view.nextShort(),
      mgoId: view.nextShort(),
      frameWalkCount: view.nextShort(),
      dir: view.nextShort(),
      frame: view.nextShort(),
      idleFrame: view.nextShort(),
      ptrOffset: view.nextShort(),
      frameAutoCount: view.nextShort(),
      idleFrameCountAuto: view.nextShort(),
    };
    state.eventObjects[i + 1] = obj;
  }
  console.log(`载入 NPC 事件物体 ${state.eventObjects.length - 1} 个`);
}

function initScript() {
  const sssId = 4;
  const data = loadSss(sssId);
  const view = data.toDataView();

  const num = data.length / 8; // 每个 8 字节
  for (let i = 0; i < num; i++) {
    const script = {
      id: i,
      code: view.nextShort(),
      param1: view.nextShort(),
      param2: view.nextShort(),
      param3: view.nextShort()
    };
    state.scripts.push(script);
  }
  console.log(`载入游戏脚本指令 ${state.scripts.length} 条`);
}

function initScene() {
  const sssId = 1;
  const data = loadSss(sssId);

  state.scenes[0] = null;
  const num = data.length / 8;
  for (let i = 0; i < num; i++) {
    state.scenes[i + 1] = {
      sceneId: i + 1,
      mapId: data.getShort(i * 8 + 0),
      enterScriptId: data.getShort(i * 8 + 2),
      exitScriptId: data.getShort(i * 8 + 4),
      startEventId: data.getShort(i * 8 + 6),
      endEventId: data.getShort(i * 8 + 8 + 6)
    };
  }
  console.log(`载入地图场景 ${state.scenes.length - 1} 个`);
}

function initItem() {
  const sssId = 2;
  const data = loadSss(sssId);

  const num = data.length / 12; // 每个 12 字节
  for (let i = 0; i < num; i++) {
    const item = {
      id: i,
      roleId: data.getShort(i * 12 + 0),
      gold: data.getShort(i * 12 + 2),
      useScr: data.getShort(i * 12 + 4),
      equScr: data.getShort(i * 12 + 6),
      dropScr: data.getShort(i * 12 + 8),
      flags: data.getShort(i * 12 + 10)
    };
    state.items.push(item);
  }
  console.log(`载入包裹道具表 ${state.items.length} 件`);
}

function initDat() {
  const data = loadDat();

  const num = data.length / 10; // 每个 10 字节
  for (let i = 0; i < num; i++) {
    const d = data.slice(i * 10, i * 10 + 10);
    state.words.push(d);
  }
  console.log(`载入简体汉字短语字表完成`);
}

function initDesc() {
  state.desc = {};
  const data = load('desc.dat');
  if (!data) return;

  let start = 0;
  for (let i = 0; i < data.length; i++) {
    const b = data.getByte(i);
    // 步骤 1：按照换行符分割 desc.dat 文本文件的每一行
    if (b === 10 || i === data.length - 1) {
      let end = i;
      if (b === 10 && data.getByte(i - 1) === 13) {
        end = i - 1; // 排除 \r
      }
      if (i === data.length - 1 && b !== 10 && b !== 13) {
        end = i + 1;
      }

      const lineData = data.slice(start, end);
      start = i + 1;

      // 步骤 2：在每一行中寻找分隔符 '=' 并解析 ID 与说明描述
      let eqIdx = -1;
      for (let j = 0; j < lineData.length; j++) {
        if (lineData.getByte(j) === 61) {
          eqIdx = j;
          break;
        }
      }
      if (eqIdx !== -1) {
        let idStr = '';
        for (let j = 0; j < eqIdx; j++) {
          idStr += String.fromCharCode(lineData.getByte(j));
        }
        const wObjectID = parseInt(idStr.trim(), 16);

        const content = lineData.slice(eqIdx + 1, lineData.length);
        state.desc[wObjectID] = content;
      }
    }
  }
  console.log(`载入描述词表完成，共计 ${Object.keys(state.desc).length} 条`);
}

function initPlayerRoles() {
  const data = loadMkf('data.mkf', 3);
  if (!data) {
    console.error('无法加载 data.mkf #3 默认角色属性数据块');
    return;
  }
  const prView = data.toDataView();

  const rgwAvatar = prView.nextShortArray(6);
  const rgwSpriteNumInBattle = prView.nextShortArray(6);
  const rgwSpriteNum = prView.nextShortArray(6);
  const rgwName = prView.nextShortArray(6);
  const rgwAttackAll = prView.nextShortArray(6);
  prView.skipByte(12); // rgwUnknown1 (6 * 2B = 12B)
  const rgwLevel = prView.nextShortArray(6);
  const rgwMaxHP = prView.nextShortArray(6);
  const rgwMaxMP = prView.nextShortArray(6);
  const rgwHP = prView.nextShortArray(6);
  const rgwMP = prView.nextShortArray(6);

  const rgwEquipment = [];
  for (let part = 0; part < 6; part++) {
    rgwEquipment[part] = prView.nextShortArray(6);
  }

  const rgwAttackStrength = prView.nextShortArray(6);
  const rgwMagicStrength = prView.nextShortArray(6);
  const rgwDefense = prView.nextShortArray(6);
  const rgwDexterity = prView.nextShortArray(6);
  const rgwFleeRate = prView.nextShortArray(6);
  const rgwPoisonResistance = prView.nextShortArray(6);

  const rgwElementalResistance = [];
  for (let elem = 0; elem < 5; elem++) {
    rgwElementalResistance[elem] = prView.nextShortArray(6);
  }

  prView.skipByte(36); // rgwUnknown2, 3, 4 (3 * 12B = 36B)
  const rgwCoveredBy = prView.nextShortArray(6);

  const rgwMagic = [];
  for (let m = 0; m < 32; m++) {
    rgwMagic[m] = prView.nextShortArray(6);
  }

  const rgwWalkFrames = prView.nextShortArray(6);
  const rgwCooperativeMagic = prView.nextShortArray(6);
  prView.skipByte(24); // rgwUnknown5, 6 (2 * 12B = 24B)
  const rgwDeathSound = prView.nextShortArray(6);
  const rgwAttackSound = prView.nextShortArray(6);
  const rgwWeaponSound = prView.nextShortArray(6);
  const rgwCriticalSound = prView.nextShortArray(6);
  const rgwMagicSound = prView.nextShortArray(6);
  const rgwCoverSound = prView.nextShortArray(6);
  const rgwDyingSound = prView.nextShortArray(6);

  for (let i = 0; i < 6; i++) {
    let role = state.roles[i];
    if (!role) {
      role = { type: 'role', index: i, count: 0 };
      state.roles[i] = role;
    }
    role.avatar = rgwAvatar[i];
    role.spriteNumInBattle = rgwSpriteNumInBattle[i];
    role.spriteNum = rgwSpriteNum[i];
    role.nameId = rgwName[i];
    role.attackAll = rgwAttackAll[i];
    role.level = rgwLevel[i];
    role.maxHp = rgwMaxHP[i];
    role.maxMp = rgwMaxMP[i];
    role.hp = rgwHP[i];
    role.mp = rgwMP[i];

    role.equipments = {};
    for (let part = 0; part < 6; part++) {
      role.equipments[part] = rgwEquipment[part][i];
    }

    role.attackStrength = rgwAttackStrength[i];
    role.magicStrength = rgwMagicStrength[i];
    role.defense = rgwDefense[i];
    role.dexterity = rgwDexterity[i];
    role.fleeRate = rgwFleeRate[i];
    role.poisonResistance = rgwPoisonResistance[i];

    role.elementalResistance = [];
    for (let elem = 0; elem < 5; elem++) {
      role.elementalResistance[elem] = rgwElementalResistance[elem][i];
    }

    role.coveredBy = rgwCoveredBy[i];

    role.magics = [];
    for (let m = 0; m < 32; m++) {
      const magicId = rgwMagic[m][i];
      if (magicId !== 0) {
        role.magics.push(magicId);
      }
    }

    role.walkFrames = rgwWalkFrames[i];
    role.frameWalkCount = rgwWalkFrames[i] || 3;

    role.cooperativeMagic = rgwCooperativeMagic[i];
    role.deathSound = rgwDeathSound[i];
    role.attackSound = rgwAttackSound[i];
    role.weaponSound = rgwWeaponSound[i];
    role.criticalSound = rgwCriticalSound[i];
    role.magicSound = rgwMagicSound[i];
    role.coverSound = rgwCoverSound[i];
    role.dyingSound = rgwDyingSound[i];
  }
  console.log('载入默认角色战斗属性 PlayerRoles 完成');

  // 步骤 1：初始化全员的空经验值结构，以便在新游戏状态下也能正常读取等级和初始经验
  state.exp = {
    rgPrimaryExp: [],
    rgHealthExp: [],
    rgMagicExp: [],
    rgAttackExp: [],
    rgMagicPowerExp: [],
    rgDefenseExp: [],
    rgDexterityExp: [],
    rgFleeExp: []
  };
  for (let i = 0; i < 6; i++) {
    const role = state.roles[i];
    const initialLevel = role ? role.level : 1;
    const emptyExp = () => ({ wExp: 0, wReserved: 0, wLevel: initialLevel, wCount: 0 });
    state.exp.rgPrimaryExp.push(emptyExp());
    state.exp.rgHealthExp.push(emptyExp());
    state.exp.rgMagicExp.push(emptyExp());
    state.exp.rgAttackExp.push(emptyExp());
    state.exp.rgMagicPowerExp.push(emptyExp());
    state.exp.rgDefenseExp.push(emptyExp());
    state.exp.rgDexterityExp.push(emptyExp());
    state.exp.rgFleeExp.push(emptyExp());
  }

  // 步骤 2：根据仙剑原版升级经验公式动态计算升级经验表，防止版本及块错位问题
  state.levelUpExp = [];
  state.levelUpExp[0] = 0;
  state.levelUpExp[1] = 15; // 1 级升 2 级需要 15 经验
  
  for (let i = 2; i <= 99; i++) {
    if (i < 51) {
      state.levelUpExp[i] = state.levelUpExp[i - 1] + 25 * (i - 1);
    } else {
      state.levelUpExp[i] = 32000; // 51 级及以上封顶为 32000 点
    }
  }
}
