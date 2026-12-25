// 类型检查：运行 tsc，与基线按"文件 + 错误码"逐项比较数量，只拦截新增错误
// 用法：npm run check:types；修掉历史错误后运行 npm run check:types -- --update 收紧基线
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isUpdate, readBaseline, writeBaseline } from './baseline.js';

// 这些错误意味着代码一运行就会坏，不允许进入基线：语法错误、未定义变量、找不到模块或导出
const isFatal = (code) => /^TS1\d{3}$/.test(code) || ['TS2304', 'TS2305', 'TS2307', 'TS2552', 'TS2614'].includes(code);

const root = fileURLToPath(new URL('..', import.meta.url));
const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
const result = spawnSync(process.execPath, [tsc, '-p', '.', '--pretty', 'false'], { cwd: root, encoding: 'utf8' });

const errors = [];
for (const line of result.stdout.split('\n')) {
  const match = line.match(/^(.+?)\(\d+,\d+\): error (TS\d+): /);
  if (match) errors.push({ key: `${match[1]} ${match[2]}`, code: match[2], line });
}

// tsc 自身没跑起来（例如未安装依赖、配置有误）时必须报错，不能当作"没有错误"
if (result.status !== 0 && errors.length === 0) {
  console.error('tsc 未能正常运行，请先执行 npm install\n' + result.stdout + result.stderr);
  process.exit(1);
}

const counts = {};
for (const { key } of errors) counts[key] = (counts[key] ?? 0) + 1;

const fatal = errors.filter((e) => isFatal(e.code));
if (fatal.length > 0) {
  console.error('✗ 存在会导致运行失败的错误：');
  fatal.forEach((e) => console.error('  ' + e.line));
  process.exit(1);
}

if (isUpdate) {
  writeBaseline('types', Object.fromEntries(Object.entries(counts).sort()));
  console.log(`✓ 类型基线已更新，共 ${errors.length} 条历史错误`);
  process.exit(0);
}

const baseline = readBaseline('types');
const grown = Object.keys(counts).filter((key) => counts[key] > (baseline[key] ?? 0));
if (grown.length > 0) {
  console.error('✗ 出现新增的类型错误：');
  for (const key of grown) {
    console.error(`  ${key}：基线 ${baseline[key] ?? 0} 条，现在 ${counts[key]} 条`);
    errors.filter((e) => e.key === key).forEach((e) => console.error('    ' + e.line));
  }
  process.exit(1);
}

const total = Object.values(baseline).reduce((a, b) => a + b, 0);
console.log(`✓ 类型检查通过（历史错误 ${errors.length} 条，基线 ${total} 条）`);
if (errors.length < total) console.log('  历史错误减少了，请运行 npm run check:types -- --update 收紧基线');
