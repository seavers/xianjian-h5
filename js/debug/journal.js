// 日志：按发生的先后记下剧情指令、战斗行动、场景切换与调试命令，时间线和指令列表都由它生成
//
// 每条记录：{ seq, kind, count, … }。kind 与探针事件同名，外加 command（调试命令）；其余字段见 toEntry。
// 连续重复的同一条指令（原地等待等）只占一条，count 为次数。

const CAPACITY = 4000;
const TRIM_COUNT = 500; // 超出后一次去掉这么多，避免每条都搬动数组

// 脚本由谁执行：物件、场景、道具或角色
export function describeActor(obj, type) {
  if (!obj) return null;
  if (type === 'scene') return { kind: 'scene', id: obj.sceneId };
  if (type === 'item') return obj.type === 'role' ? { kind: 'role', id: obj.index } : { kind: 'item', id: obj.id };
  if (obj.type === 'npc') return { kind: 'npc', id: obj.id };
  if (obj.type === 'role') return { kind: 'role', id: obj.index };
  if (obj.objId) return { kind: 'enemy', id: obj.objId };
  return null;
}

const TO_ENTRY = {
  instruction: ({ scriptId, script, desc, type, obj }) => ({
    scriptId, desc, code: script.code, params: [script.param1, script.param2, script.param3], source: type, actor: describeActor(obj, type)
  }),
  scene: ({ sceneId, fromSceneId }) => ({ sceneId, fromSceneId }),
  battleStart: ({ teamId }) => ({ teamId }),
  battleTurn: ({ turn }) => ({ turn }),
  battleEnd: ({ result }) => ({ result })
};

export function createJournal(onProbe) {
  let entries = [];
  let nextSeq = 1;
  let version = 0;       // 每次变化加一，供面板判断要不要重画
  let followed = new Set();

  function add(entry) {
    entries.push({ seq: nextSeq++, count: 1, ...entry });
    if (entries.length > CAPACITY) entries = entries.slice(TRIM_COUNT);
    version++;
  }

  const isRepeat = (last, entry) => last?.kind === 'instruction' && last.scriptId === entry.scriptId
    && last.source === entry.source && last.actor?.id === entry.actor?.id;

  for (const [kind, toEntry] of Object.entries(TO_ENTRY)) {
    onProbe(kind, (event) => {
      if (kind === 'instruction' && event.type === 'auto' && !followed.has(event.obj?.id)) return;
      const entry = { kind, ...toEntry(event) };
      const last = entries.at(-1);
      if (kind === 'instruction' && isRepeat(last, entry)) {
        last.count++;
        version++;
      } else {
        add(entry);
      }
    });
  }

  return {
    add,
    clear() {
      entries = [];
      version++;
    },
    follow(ids) { followed = new Set(ids); version++; },
    getEntries: () => entries,
    getVersion: () => version,
    getFollowed: () => [...followed]
  };
}
