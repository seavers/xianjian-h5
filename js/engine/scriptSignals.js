// 指令返回给脚本引擎的特殊信号
export const RESET_SCRIPT = -1;   //返回最初的入口，下次触发从上次入口重新执行
export const CIRCLE_SCRIPT = -2;  //返回当前的入口，下次循环从当前入口再次执行
export const REPLACE_ENTRY = -3;  //将当前的入口替换为下一个脚本
export const GOTO_SCRIPT = 'GOTO_SCRIPT';    //将当前的入口替换为下一个脚本
