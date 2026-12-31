import type { Messages } from './en';

const ja: Messages = {
  tab: 'あなたの Tupa につなぐ',
  title: '*あなたの Tupa* はどこにありますか？',
  intro: '次にあなたのサーバーが開きます。そこでサインインし、ChatGPT に見せるものを選びます。',
  address: 'サーバーのアドレス',
  next: '続ける',
  looking: '探しています',
  found: '見つかりました',
  passes: 'ChatGPT が読む内容と保存する内容は mcp.tupa.one を通ります。ここには何も残りません。',
  privacy: 'プライバシー',
  install: 'サーバーがまだありません',
  cancel: 'キャンセル',
  offline: '接続がありません。もう一度お試しください。',
  problems: {
    empty: () => 'サーバーのアドレスを入力してください。',
    invalid: () => 'サーバーのアドレスではありません。',
    insecure: () => 'https で始まるアドレスが必要です。',
    private: () => 'ChatGPT は公開アドレスにだけ届きます。家の中には届きません。',
    silent: (host) => `${host} から応答がありません。`,
    other: (host) => `${host} に Tupa はありません。`,
    closed: (host) =>
      `${host} はまだアシスタントの接続を許可していません。tupa.one/docs/ai をご覧ください。`,
    limited: () => '試した回数が多すぎます。1 分後にお試しください。',
    expired: () => '時間がかかりすぎました。ChatGPT からやり直してください。',
  },
  start: 'ChatGPT から始めてください',
  startHint: 'ChatGPT のプラグインで Tupa を探し、接続を選ぶと、ここに戻ります。',
  over: 'このリクエストはもう使えません',
  overHint: '何も接続されていません。ChatGPT に戻り、もう一度接続を選んでください。',
};
export default ja;
