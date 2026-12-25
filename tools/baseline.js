// 基线工具：把"已知的历史问题"记录在 tools/baseline.json，检查时只拦截新增问题，数量只许减少不许增加
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('./baseline.json', import.meta.url);

export const isUpdate = process.argv.includes('--update');

function readAll() {
  return existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
}

export function readBaseline(section) {
  return readAll()[section] ?? {};
}

export function writeBaseline(section, value) {
  const all = readAll();
  all[section] = value;
  writeFileSync(FILE, JSON.stringify(all, null, 2) + '\n');
}
