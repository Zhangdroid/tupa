import type { Messages } from './en';

const ko: Messages = {
  tab: '내 Tupa 연결하기',
  title: '*내 Tupa*는 어디에 있나요?',
  intro: '다음으로 내 서버가 열려요. 거기서 로그인하고 ChatGPT가 볼 수 있는 것을 고르세요.',
  address: '서버 주소',
  next: '계속',
  looking: '찾는 중',
  found: '찾았어요',
  passes: 'ChatGPT가 읽고 저장하는 내용은 mcp.tupa.one을 거쳐 가요. 여기에는 아무것도 남지 않아요.',
  privacy: '개인정보 안내',
  install: '아직 서버가 없어요',
  cancel: '취소',
  offline: '연결이 없어요. 다시 시도하세요.',
  problems: {
    empty: () => '서버 주소를 입력하세요.',
    invalid: () => '서버 주소가 아니에요.',
    insecure: () => 'https로 시작하는 주소여야 해요.',
    private: () => 'ChatGPT는 공개된 주소에만 닿을 수 있어요. 집 안 주소는 안 돼요.',
    silent: (host) => `${host}에서 응답이 없어요.`,
    other: (host) => `${host}에는 Tupa가 없어요.`,
    closed: (host) => `${host}은(는) 아직 어시스턴트를 허용하지 않아요. tupa.one/docs/ai를 보세요.`,
    limited: () => '너무 많이 시도했어요. 1분 뒤에 다시 해 보세요.',
    expired: () => '시간이 너무 오래 걸렸어요. ChatGPT에서 다시 시작하세요.',
  },
  start: 'ChatGPT에서 시작하세요',
  startHint: 'ChatGPT의 플러그인에서 Tupa를 찾아 연결을 누르면 여기로 돌아와요.',
  over: '이 요청은 더 이상 쓸 수 없어요',
  overHint: '아무것도 연결되지 않았어요. ChatGPT로 돌아가 연결을 다시 누르세요.',
};
export default ko;
