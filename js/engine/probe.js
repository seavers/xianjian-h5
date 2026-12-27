// 引擎的探针：向外报告正在发生什么，并允许外部在关键处把流程拦下（暂停、断点）。
// 引擎只管报告，不知道谁在听；没有人听时几乎没有开销。功能区经 js/debug 使用，不直接引用这里。
//
// 事件：
//   frame           每个逻辑帧或战斗帧结束时
//   instruction     一条剧情指令即将执行，{ scriptId, script, desc, type, obj }；type 为 auto 时是 NPC 的自动脚本
//   instructionEnd  这条指令执行完毕，参数同上
//   scene           进入场景，{ sceneId }
//   battleStart / battleTurn / battleEnd    战斗开始、新回合、结束
//   battleDecided   胜负已分、还没有结算，{ result }，与 battleEnd 相同
//   action / actionEnd                      战斗中一次行动的前后，{ side, index, action }；开始时 action 是选好的指令（敌人为空），
//                                           出手时换成实际做的。side 为 poison 时是回合开头的毒发与回补，action 带着 poisonId
//   input           处理完一次按键，{ input }；按键引起的确认、买卖等也已经做完
//   saving / saved   写存档内容的前后
//   loaded           换上一份存档的内容之后
//   hits                                    命中结果，{ side, hits, isPhysical }，side 为受击方
//
// 闸门与事件同名（frame、instruction、action），在事件之前经过。

const listeners = new Map();
const gates = new Map();

// 登记监听，返回取消登记的函数
export function onProbe(type, listener) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(listener);
  return () => { listeners.get(type).delete(listener); };
}

export function emit(type, data) {
  const group = listeners.get(type);
  if (!group?.size) return;
  for (const listener of [...group]) {
    // 旁观者出错不能影响游戏
    try { listener(data); } catch (error) { console.error(`[probe] 处理 ${type} 时出错:`, error); }
  }
}

// 设置闸门：gate(data) 返回 Promise 时，流程停在原地等它完成；传 null 撤掉
export function setGate(type, gate) {
  if (gate) gates.set(type, gate);
  else gates.delete(type);
}

let held = null; // 整个游戏被按住时，到放开才完成的 Promise
let letGo = null;

// 按住整个游戏：走到任何一道闸门都停下，放开后接着过原来的闸门
export function setHeld(isHeld) {
  if (isHeld === (held !== null)) return;
  letGo?.();
  letGo = null;
  held = isHeld ? new Promise((resolve) => { letGo = resolve; }) : null;
}

// 经过闸门。没有闸门或闸门放行时返回 undefined；返回 'stop' 表示要求中断
export function passGate(type, data) {
  if (held) return held.then(() => passGate(type, data));
  return gates.get(type)?.(data);
}
