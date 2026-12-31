import type { Messages } from './en';

const zhHant: Messages = {
  tab: '連接你的 Tupa',
  title: '*你的 Tupa* 在哪裡？',
  intro: '接下來會打開你自己的伺服器。在那裡登入，再選 ChatGPT 能看什麼。',
  address: '你的伺服器位址',
  next: '繼續',
  looking: '正在尋找',
  found: '找到了',
  passes: 'ChatGPT 讀取和儲存的內容會經過 mcp.tupa.one，這裡不會留下任何內容。',
  privacy: '隱私說明',
  install: '我還沒有伺服器',
  cancel: '取消',
  offline: '沒有網路，請再試一次。',
  problems: {
    empty: () => '請填寫伺服器位址。',
    invalid: () => '這不是伺服器的位址。',
    insecure: () => '位址要以 https 開頭。',
    private: () => 'ChatGPT 只能連公開的位址，連不到家裡的網路。',
    silent: (host) => `${host} 沒有回應。`,
    other: (host) => `${host} 上沒有 Tupa。`,
    closed: (host) => `${host} 還沒有允許助手連接，做法見 tupa.one/docs/ai。`,
    limited: () => '嘗試太多次了，請一分鐘後再試。',
    expired: () => '等得太久了，請在 ChatGPT 裡重新開始。',
  },
  start: '請從 ChatGPT 開始',
  startHint: '在 ChatGPT 的外掛程式裡找到 Tupa，點「連接」，就會回到這裡。',
  over: '這次請求已經失效',
  overHint: '沒有連接任何東西。請回到 ChatGPT 再點一次「連接」。',
};
export default zhHant;
