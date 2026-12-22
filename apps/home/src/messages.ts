import type { IconName } from '@tupa/controls';
import { useLanguage } from './preferences';

interface Benefit {
  icon: IconName;
  title: string;
  detail: string;
}
const en = {
  greeting: (name: string) => `Hello, ${name}`,
  apps: 'Your apps',
  noApps: 'No apps yet',
  noAppsHint: 'Apps you add to this server appear here.',
  phone: 'Use Tupa on your phone',
  phoneHint: 'Scan a code to sign in. No address or password to type.',
  showCode: 'Show the code',
  scan: 'Scan with a Tupa app',
  scanHint: 'On the sign-in screen of any Tupa app, tap Scan a code.',
  codeLabel: 'Code that signs in another device',
  codeSecret: 'It works once, for three minutes. Do not share it.',
  codeExpired: 'This code has expired.',
  newCode: 'Make a new code',
  codeFailed: 'Could not make a code. Check your connection.',
  paired: (device: string) => `${device} is signed in`,
  aDevice: 'Your device',
  sandbox: 'Test server',
  sandboxHint: 'Erases the account, records and files, then starts the setup again.',
  erase: 'Hold to erase everything',
  eraseFailed: 'Could not erase everything. Try again.',

  progress: (step: number, of: number) => `Step ${step} of ${of}`,
  promises: [
    {
      icon: 'pin',
      title: 'It stays with you',
      detail: 'Records and files are kept on this server, which you control.',
    },
    {
      icon: 'check',
      title: 'Sign in once',
      detail: 'One account opens every Tupa app, here and on your phone.',
    },
    {
      icon: 'share',
      title: 'Free to move',
      detail: 'Export everything and take it to another server.',
    },
  ] as Benefit[],

  setupTitle: 'This server is yours',
  setupIntro: 'Create the owner account. Everything you save stays on this server.',
  setupPasskey:
    'Create the owner account. A passkey signs you in with your fingerprint, face or screen lock, so there is no password to remember.',
  createWithPasskey: 'Continue with a passkey',
  usePassword: 'Use a password instead',
  usePasskey: 'Use a passkey instead',
  passkeyNotMade: 'The passkey was not created. Try again, or use a password.',
  codesTitle: 'Keep a way back in',
  codesIntro:
    'If you lose your passkey, each of these codes signs you in once. They are not shown again.',
  email: 'Email',
  password: 'Password (8 characters or more)',
  showPassword: 'Show password',
  needEmail: 'Enter your email address.',
  needPassword: 'Use at least 8 characters.',
  create: 'Create account',
  creating: 'Creating your account',
  created: 'It’s yours',
  linkExpired: 'This link has expired. Ask for a new one below.',
  setupFailed: 'Something went wrong. Try again.',
  unreachable: 'Could not reach the server. Check your connection.',

  passkeyTitle: 'Sign in without typing',
  passkeyIntro:
    'A passkey uses your fingerprint, face or screen lock. Your password keeps working.',
  addPasskey: 'Add a passkey',
  addingPasskey: 'Waiting for your device',
  addedPasskey: 'Passkey added',
  passkeyFailed: 'The passkey was not added. Try again, or add it later.',
  later: 'Not now',

  phoneTitle: 'Bring your phone',
  finish: 'Go to my apps',

  linkTitle: 'Open your setup link',
  linkIntro: 'This server has no owner yet. A one-time link proves that it is yours.',
  linkAgent: 'If an AI agent installed the server, ask it:',
  linkRequest: 'Give me a new Tupa setup link.',
  linkCommand: 'Or run this where you installed it:',
  ownedTitle: 'This server has an owner',
  ownedIntro: 'Setup is finished. Sign in to continue.',
  signIn: 'Sign in',

  pairTitle: 'Scan this inside Tupa',
  pairIntro: 'Open a Tupa app on this phone, tap Scan a code, and point it at the code again.',
};
export type Messages = typeof en;

const zh: Messages = {
  greeting: (name) => `你好，${name}`,
  apps: '你的应用',
  noApps: '还没有应用',
  noAppsHint: '添加到这台服务器的应用会出现在这里。',
  phone: '在手机上使用 Tupa',
  phoneHint: '扫一下就能登录，不用输入地址和密码。',
  showCode: '显示二维码',
  scan: '用 Tupa 应用扫码',
  scanHint: '在手机上打开任意 Tupa 应用，在登录界面点“扫码登录”。',
  codeLabel: '用来登录另一台设备的二维码',
  codeSecret: '只能用一次，三分钟内有效。请不要发给别人。',
  codeExpired: '二维码已过期。',
  newCode: '重新生成',
  codeFailed: '无法生成二维码，请检查网络。',
  paired: (device) => `${device} 已登录`,
  aDevice: '你的设备',
  sandbox: '测试服务器',
  sandboxHint: '清空账号、记录和文件，然后重新开始设置。',
  erase: '按住清空全部数据',
  eraseFailed: '没能全部清空，请再试一次。',

  progress: (step, of) => `第 ${step} 步，共 ${of} 步`,
  promises: [
    { icon: 'pin', title: '数据在你手里', detail: '记录和文件都保存在这台由你掌管的服务器上。' },
    { icon: 'check', title: '只登录一次', detail: '一个账号打开所有 Tupa 应用，手机上也一样。' },
    { icon: 'share', title: '随时能搬走', detail: '可以导出全部内容，换到另一台服务器。' },
  ],

  setupTitle: '这台服务器归你了',
  setupIntro: '先创建主人账号。你保存的内容都会留在这台服务器上。',
  setupPasskey: '先创建主人账号。通行密钥用指纹、面容或锁屏密码登录，不用记密码。',
  createWithPasskey: '用通行密钥继续',
  usePassword: '改用密码',
  usePasskey: '改用通行密钥',
  passkeyNotMade: '通行密钥没有创建成功。可以再试一次，或者改用密码。',
  codesTitle: '留一条后路',
  codesIntro: '丢了通行密钥时，每个恢复码可以登录一次。这里只显示这一次。',
  email: '邮箱',
  password: '密码（至少 8 个字符）',
  showPassword: '显示密码',
  needEmail: '请输入邮箱地址。',
  needPassword: '至少需要 8 个字符。',
  create: '创建账号',
  creating: '正在创建账号',
  created: '创建好了',
  linkExpired: '这个链接已过期，请按下面的方法重新获取。',
  setupFailed: '出了点问题，请再试一次。',
  unreachable: '连不上服务器，请检查网络。',

  passkeyTitle: '以后不用输密码',
  passkeyIntro: '通行密钥用指纹、面容或锁屏密码登录。原来的密码仍然可以用。',
  addPasskey: '添加通行密钥',
  addingPasskey: '正在等待你的设备',
  addedPasskey: '已添加',
  passkeyFailed: '没有添加成功。可以再试一次，或者以后再加。',
  later: '以后再说',

  phoneTitle: '手机也登录',
  finish: '打开我的应用',

  linkTitle: '请打开设置链接',
  linkIntro: '这台服务器还没有主人。一次性链接用来证明它是你的。',
  linkAgent: '如果是 AI 助手帮你装的，对它说：',
  linkRequest: '给我一个新的 Tupa 设置链接。',
  linkCommand: '或者在安装服务器的电脑上运行：',
  ownedTitle: '这台服务器已经有主人了',
  ownedIntro: '设置已经完成，登录后就能使用。',
  signIn: '登录',

  pairTitle: '请在 Tupa 里扫码',
  pairIntro: '在这台手机上打开 Tupa 应用，点“扫码登录”，再对准二维码。',
};

export const useMessages = () => (useLanguage() === 'zh-Hans' ? zh : en);
