// 回到标题页。重新载入页面，才能把数据都恢复成开始时的样子；不带参数，否则工作台会直接载入网址里指定的存档
export const returnToTitle = () => location.assign(location.pathname);
