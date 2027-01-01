import type { Messages } from './en';

const zhHans: Messages = {
  tab: '连接你的 Tupa',
  title: '*你的 Tupa* 在哪里？',
  intro: '接下来会打开你自己的服务器。在那里登录，再选 ChatGPT 能看什么。',
  address: '你的服务器地址',
  next: '继续',
  looking: '正在查找',
  found: '找到了',
  passes: 'ChatGPT 读取和保存的内容会经过 mcp.tupa.one，这里不会留下任何内容。',
  privacy: '隐私说明',
  install: '我还没有服务器',
  cancel: '取消',
  offline: '没有网络，请再试一次。',
  problems: {
    empty: () => '请填写服务器地址。',
    invalid: () => '这不是服务器的地址。',
    insecure: () => '地址要以 https 开头。',
    private: () => 'ChatGPT 只能连公开的地址，连不到家里的网络。',
    silent: (host) => `${host} 没有回应。`,
    other: (host) => `${host} 上没有 Tupa。`,
    closed: (host) => `${host} 还没有允许助手连接，做法见 tupa.one/docs/ai。`,
    limited: () => '尝试太多次了，请一分钟后再试。',
    expired: () => '等得太久了，请在 ChatGPT 里重新开始。',
  },
  start: '请从 ChatGPT 开始',
  startHint: '在 ChatGPT 的插件里找到 Tupa，点“连接”，就会回到这里。',
  over: '这次请求已经失效',
  overHint: '没有连接任何东西。请回到 ChatGPT 再点一次“连接”。',
};
export default zhHans;
