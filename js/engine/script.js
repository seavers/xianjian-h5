import { consumeItem } from './inventory.js';
import { emit, passGate } from './probe.js';
import { state } from './state.js';
import { CIRCLE_SCRIPT, REPLACE_ENTRY, RESET_SCRIPT } from './scriptSignals.js';
import { faceTouchedNpc, isTouching, stepAside, walkParty } from './walk.js';

// 以画面左上角为准；下方多留 120 像素，避免高个子的怪物露出头来
function isOutOfView({ x, y }) {
  const left = state.mapX - 160;
  const top = state.mapY - 112;
  return x < left || x > left + 320 || y < top || y > top + 320;
}

const toHex = (code) => code.toString(16).toUpperCase().padStart(2, '0');

export const Script = {

  activeThread: null,
  nextThreads: [],

  commands: [],     // 指令表，下标为指令编号
  services: null,   // 画面、界面、音频、时钟、战斗，见 context.js

  // 启动时接入指令表与各项服务；引擎自身不依赖它们的实现
  init(commands, services) {
    Script.commands = commands;
    Script.services = services;
  },

  // 指令执行时的上下文，type 为脚本来源（scene / trig / auto / item 等）
  // scriptId 为正在执行的指令；战斗里的脚本不在主线程上，不能从 activeThread 取
  createContext(type, scriptId) {
    return { ...Script.services, engine: Script, type, scriptId };
  },

  startScene(scene) {
    Script.start(scene.enterScriptId, scene, 'scene');
  },

  startTrigScript(obj) {
    Script.start(obj.trigScr, obj, 'trig');
  },

  // 在地图上使用对全体生效的道具；脚本成功后才扣除，见 executeScript
  startItemScript(itemId) {
    const item = state.items[itemId];
    Script.nextThreads.push({ scriptId: item.useScr, obj: item, type: 'item', itemId });
  },

  // 启动并注册脚本线程状态
  start(scriptId, obj, type) {
    Script.nextThreads.push({scriptId, obj, type})
  },

  // 1. 每 clock.tick 毫秒调用一次的游戏主循环入口
  async mainLoop() {
    if (state.currentMode === 'game') await passGate('frame');
    await Script.tick();
    emit('frame');
  },

  // 4. 规范化的逻辑帧嘀嗒（负责原本单次游戏循环中的全部逻辑更新与统一渲染）
  async tick() {
    // 步骤 1.8：如果当前正处于对话模式，根据是否等待按键挂起更新闪烁箭头，并直接挂起逻辑帧
    if (state.uiMode === 'talk') {
      const { talk } = Script.services.ui;
      if (talk.isWaiting) {
        talk.tickArrow();
      }
      return;
    }

    // 步骤 1.5：其他非常规探索模式一律挂起逻辑帧
    if (state.currentMode !== 'game' || state.uiMode !== 'operate') {
      return;
    }

    // 步骤 2.5：增加全局逻辑帧 tick 计数，用于周期性状态转换
    state.dwFrameNum = (state.dwFrameNum || 0) + 1;

    // 步骤3：一直遍历加载执行所有的主动式脚本
    await Script.checkAndExecuteScript();

    // 步骤 4.5：更新事件物体，检查主角碰到了谁；碰触脚本切换了场景时，在同一帧内切换完
    if (await Script.updateEventObjects()) await Script.checkAndExecuteScript();

    // 步骤 6：步进 auto NPC 漫游，再让主角走一步，最后统一重绘
    await Script.stepAutoScripts();
    stepAside();
    const { screen, input } = Script.services;
    const direction = input.take();
    if (!state.isPaused) walkParty(direction, screen.canWalk);
    await screen.update();

    // 驱魔香、十里香到时间后失效
    if (state.chasespeedChangeCycles > 0 && --state.chasespeedChangeCycles === 0) {
      state.chaseRange = 1;
    }
  },

  // 每帧检查一次，因此主角站着不动、怪物自己走过来也会触发。返回是否切换了场景或读了档
  async updateEventObjects() {
    for (let i = state.startEventId + 1; i <= state.endEventId; i++) {
      const o = state.eventObjects[i];
      if (!o) continue;
      // 0x52 隐藏的怪物 state 为负；倒计时（nouse 即 sVanishTime）结束后，要等它离开画面才重新出现
      if (o.nouse !== 0) {
        o.nouse += (o.nouse < 0 ? 1 : -1);
      } else if (o.state < 0) {
        if (isOutOfView(o)) {
          o.state = -o.state;
          o.frame = 0;
        }
      } else if (!state.isPaused && isTouching(o)) {
        if (faceTouchedNpc(o)) Script.services.screen.update(true);
        const isFinished = await Script.executeScript({ scriptId: o.trigScr, obj: o, type: 'trig' });
        if (!isFinished || state.nextSceneId !== -1) return true;
      }
    }
    return false;
  },

  async checkAndExecuteScript() {
    while(true) {
      if (Script.nextThreads?.length) {
        const thread = Script.nextThreads.shift();
        await this.executeScript(thread);
        continue;
      }

      // 步骤 1：检测是否需要进行场景切换（一律在主循环头部做同步判定）
      // 这里不能判定 state.nextSceneId !== state.sceneId 因为有些场景会切换到同一个sceneId，比如水井下的地图切换脚本17454
      if (state.nextSceneId !== -1) {
        await this.handleSceneSwitch();
        state.nextSceneId = -1;
        continue;
      }

      // 步骤 4：检测是否有延迟触发的 trigger 交互脚本需要激活
      if (state.nextTriggerScriptObject != null) {
        const obj = state.nextTriggerScriptObject;
        const scriptId = obj.trigScr;
        
        // 重置延迟触发器状态
        state.nextTriggerScriptObject = null;
        
        Script.start(scriptId, obj, 'trig');
        // 激活后继续向下运行，以便在同一个 tick 中直接步进该脚本，保持高响应性
        continue;
      }
      break;
    }
  },

  // 执行一段脚本并记下它的新入口，返回是否正常结束
  async executeScript(thread) {
    // 步骤 5：步进当前活跃的非 auto 类主线程（进入场景脚本、交互触发脚本等）
    const t = Script.activeThread = thread;
    if (t) {
      if (t.type === 'item') state.scriptSuccess = true;
      const nextId = await this.runTriggerScript(t.scriptId, t.obj, t.type);
      // 脚本里读了档（0x4E），物件已是存档里的状态，不能再写入旧入口
      if (Script.activeThread !== t) return false;
      if (t.type === 'scene') {
        t.obj.enterScriptId = nextId;
      } else if (t.type === 'trig') {
        t.obj.trigScr = nextId;
      } else if (t.type === 'item') {
        t.obj.useScr = nextId;
        if (state.scriptSuccess !== false) consumeItem(t.itemId);
      }

      Script.activeThread = null;

      // 跳过这里，不update，不然切换场景ID+setRolePos后的update会丢失背景，见鬼阴山场景69切换脚本16975
    }
    return true;
  },

  handleSceneSwitch() {
    const targetSceneId = state.nextSceneId;
    
    // 1. 重置挂起的切换标志，避免重复执行
    state.nextSceneId = -1;
    
    // 2. 这里不再执行淡入淡出，因为有些场景不fadeInOut，比如锁妖塔底关于赵灵儿的回忆，切换场景ID后是clearEffect过场，而不是fadeInOut
    Script.enterScene(targetSceneId);
  },

  // 立即进入指定场景：重绘首屏并启动它的进入脚本
  enterScene(targetSceneId) {
    // 步骤 1：重置剧情大图 ID 为无，恢复常规大地图场景
    state.currentFbpId = -1;
    state.screenWave = 0;
    state.waveProgression = 0;

    const scene = state.scenes[targetSceneId];
    if (!scene) {
      console.warn('[enterScene] 未能匹配到目标场景配置: ' + targetSceneId);
      return;
    }

    const fromSceneId = state.sceneId;
    state.sceneId = targetSceneId;
    state.mapId = scene.mapId;
    state.startEventId = scene.startEventId;
    state.endEventId = scene.endEventId;

    console.log('切换场景: ' + targetSceneId + ' 地图: ' + state.mapId);

    // 刷新出首屏，为淡入做准备
    // 这里不再重绘，因为有些场景这个时候没有准备好，比如彩依的回忆剧情脚本26386
    Script.services.screen.update(true); // 重绘画面

    // 同步启动场景脚本
    Script.startScene(scene);
    state.nextSceneId = -1;
    emit('scene', { sceneId: targetSceneId, fromSceneId });
  },

  // 切换场景：脚本执行中只登记目标，由主循环切换；否则立即淡出、切换、淡入
  async toggleScene(sceneId) {
    // 步骤 1：仅设置目标场景 ID，不直接执行切换
    if (sceneId !== undefined && sceneId !== null && sceneId !== -1) {
      state.nextSceneId = sceneId;
    }

    // 步骤 2：如果是在非脚本线程环境（例如标题页开新故事），则立即在此执行过渡切换
    if (!Script.isExec()) {
      const targetSceneId = state.nextSceneId;
      if (targetSceneId !== undefined && targetSceneId !== null && targetSceneId !== -1 && targetSceneId !== state.sceneId) {
        state.nextSceneId = -1;

        if (!state.needToFadeIn) {
          await Script.services.screen.fadeOut();
        }

        await Script.enterScene(targetSceneId);
        await Script.services.screen.fadeIn();
      }
    }
  },

  // 步进执行动画/步态进度。如果动画正在进行则返回剩余步数，全部执行完毕则返回 0
  stepProgress(obj, total, func) {
    const current = (obj.animStep || 0) + 1;
    if (func) func(current);

    if (current >= total) {
      obj.animStep = 0;
      return 0;
    }
    obj.animStep = current;

    // 返回剩余步数，以作为非零信号挂起指令
    return total - current;
  },

  isExec() {
    const t = Script.activeThread;
    return !!t;
  },

  sleep(time) {
    return Script.stepProgress(state.roles[0], time);
  },

  // 集中推进非 auto 类型的阻塞脚本主线程，运行 While 指令解析循环
  async runTriggerScript(startScriptId, obj, type) {
    let scriptEntry = startScriptId;
    
    let endFlag = false;
    while (!endFlag) {
      // 1. 更新当前线程的指令指针，确保调试界面展现正确的当前执行 IP
      if (Script.activeThread) {
        Script.activeThread.scriptId = scriptEntry;
      }

      // 2. 读取当前指令
      const script = state.scripts[scriptEntry];
      if (!script) {
        console.warn(`脚本越界 ${scriptEntry}`);
        break;
      }

      const code = Script.commands[script.code];
      const desc = code ? code.desc : '未知指令';

      const info = { scriptId: scriptEntry, script, desc, type, obj };
      if (await passGate('instruction', info) === 'stop') return startScriptId; // 中断后入口不变，下次从头执行
      emit('instruction', info);

      if (!code) {
        console.warn(`[warn] [NPC ${obj?.id || '无'} scriptId:${scriptEntry}]: execute ${toHex(script.code)}`);
        scriptEntry++; // 未知指令跳过
        continue;
      }

      const tab = type.charAt(0).toUpperCase();
      console.log(`[info] [${tab} NPC:${obj?.id || '无'} IP:${scriptEntry}]: execute 0x${toHex(script.code)} - ${desc}`);

      if (!code.func) {
        // 指令还没有支持，跳过 
        return scriptEntry + 1;
      }

      let ret = -1;
      let result = await code.func.call(obj, script.param1, script.param2, script.param3, Script.createContext(type, scriptEntry));
      emit('instructionEnd', info);
      if (typeof result === 'object') {
        ret = result.nextScriptId;
        endFlag = result.endFlag;
      } else {
        ret = result;
      }

      if (ret == null) {
        scriptEntry = scriptEntry + 1;
      } else if (result.gotoFlag) {
        scriptEntry = ret;
      } else if (ret === REPLACE_ENTRY) {
        startScriptId = scriptEntry + 1;
        scriptEntry = scriptEntry + 1;
      } else if (ret === RESET_SCRIPT) {
        scriptEntry = startScriptId;
      } else if (ret >= 0) {    // 有可能会返回0，比如脚本号9437
        scriptEntry = ret;
      } else if (ret === CIRCLE_SCRIPT) {
        // 还是执行当前脚本，但可能是退出指令
        // continue;
      } else {
        // 留着给特殊情况，这里先走下一步
        scriptEntry = scriptEntry + 1;
      }

      emit('frame');
    }

    return scriptEntry;
  },

  // 步进执行单条指令，用于 auto NPC 在每次 tick 中仅执行单条命令，避免 While 循环阻塞
  async stepOneInstruction(obj) {
    const startScriptId = obj.autoScr;
    const scriptId = startScriptId;
    const type = 'auto';

    const script = state.scripts[scriptId];
    if (!script) {
      console.warn(`自动脚本越界 ${scriptId}`);
      return scriptId;
    }

    const code = Script.commands[script.code];
    const desc = code ? code.desc : '未知指令';

    const info = { scriptId, script, desc, type, obj };
    if (await passGate('instruction', info) === 'stop') return scriptId;
    emit('instruction', info);

    if (!code) {
      console.warn(`[warn] [NPC ${obj?.id || '无'} scriptId:${scriptId}]: execute ${toHex(script.code)}`);
      return scriptId + 1;
    }

    let scriptEntry = scriptId;
    if (!code.func) {
      // 指令还没有支持，跳过 
      return scriptEntry + 1;
    }

    let ret = -1;
    let result = await code.func.call(obj, script.param1, script.param2, script.param3, Script.createContext(type, scriptEntry));
    emit('instructionEnd', info);
    if (typeof result === 'object') {
      ret = result.nextScriptId;
    } else {
      ret = result;
    }
    
    if (ret == null) {
      return scriptEntry + 1;
    } else if (result.gotoFlag) {
      obj.autoScr = ret;
      return await Script.stepOneInstruction(obj);
    } else if (ret == RESET_SCRIPT) {
      obj.autoScr = null;
      return null;
    } else if (ret >= 0) {
      return ret;
    } else if (ret === CIRCLE_SCRIPT) {
      // scriptEntry 与 scriptId 都不动
      return scriptEntry;
    } else {
      // 留着给特殊情况，这里先走下一步
      scriptEntry = scriptEntry + 1;
    }
  },

  // 步进所有 auto NPC 并更新屏幕画面
  async stepAutoAndUpdate() {
    await Script.stepAutoScripts();
    await Script.services.screen.update();
  },

  async stepAutoScripts() {
    // 步骤 1：遍历所有的 NPC 事件物体并单步执行其 auto 脚本 (传参由 o.thread 修正为 o)
    for (let i = state.startEventId + 1; i <= state.endEventId; i++) {
      const o = state.eventObjects[i];
      
      // 这里不能添加条件 o.mgoId === 0 ，比如赵灵儿出场NPC212的脚本，是用来控制NPC211的，在主脚本9879处
      if (!o || o.state <= 0 || o.type !== 'npc' || o.nouse !== 0) continue;

      // autoScr 必须大于 0，不需要执行停止指令，同时又不是0xFF，比如NPC#135就是个0xFF
      if (o.autoScr && o.autoScr > 0 && o.autoScr < 65535) {
        const ret = await Script.stepOneInstruction(o);
        o.autoScr = ret;
      }
    }
  }

};
