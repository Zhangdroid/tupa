import {
  calm,
  icon,
  label,
  mountAsyncButton,
  mountChecklist,
  mountChips,
  mountDock,
  mountDroplet,
  mountField,
  mountHoldButton,
  mountMenu,
  mountProgress,
  mountRadioGroup,
  mountSearch,
  mountSegmented,
  mountSheet,
  mountSlider,
  mountStepper,
  mountSwitch,
  prefersDark,
  setBackdrop,
  setPhoto,
  startStage,
  tokens,
} from '../src/index.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const svg of $$('svg[data-i]')) svg.outerHTML = icon(svg.dataset.i, svg.classList[1]);
for (const button of $$('[data-ib]')) button.innerHTML = label(icon(button.dataset.ib));
for (const button of $$('.t-button')) {
  if (!button.querySelector('.t-label') && button.textContent.trim()) {
    button.innerHTML = label(button.innerHTML);
  }
}

/* Trip days */
const days = [
  ['5', '抵达京都', '下午入住四条，晚上走走鸭川'],
  ['6', '伏见稻荷', '清晨上山，人最少'],
  ['7', '岚山', '竹林，再坐小火车'],
  ['8', '奈良', '一日往返'],
  ['9', '清水寺', '沿二年坂慢慢逛'],
  ['10', '宇治', '喝茶，看平等院'],
  ['11', '返程', '上午去锦市场'],
];
const showDay = (index) => {
  $('#dPlace').textContent = days[index][1];
  $('#dNote').textContent = days[index][2];
};
showDay(2);
mountSegmented($('#days'), {
  items: days.map(
    ([date], index) =>
      `<small>周${'一二三四五六日'[index]}</small><span class="t-num">${date}</span>`,
  ),
  selected: 2,
  onChange(index) {
    showDay(index);
    if (calm) return;
    for (const element of [$('#dPlace'), $('#dNote')]) {
      element.animate(
        [
          { opacity: 0, filter: 'blur(5px)', transform: 'translateY(6px)' },
          { opacity: 1, filter: 'blur(0)', transform: 'none' },
        ],
        { duration: 300, easing: 'ease-out' },
      );
    }
  },
});
mountDroplet($('#drop'), { container: $('.hero'), title: $('h1') });

/* Toolbar, add panel and toast */
const sections = ['#trip', '#kit', '#how'].map($);
const additions = [
  { text: '航班', icon: 'plane' },
  { text: '酒店', icon: 'bed' },
  { text: '地点', icon: 'pin' },
  { text: '花费', icon: 'receipt' },
];
let ignoreScrollUntil = 0;
const { toast, selectPage } = mountDock($('#dock'), {
  pages: ['旅程', '控件', '说明'],
  onPage(index) {
    ignoreScrollUntil = performance.now() + 900;
    sections[index].scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  },
  add: {
    title: '添加到行程',
    items: additions,
    onSelect: (index) => toast(`${additions[index].text}已加入周三`, { onUndo: undone }),
  },
  labels: { navigation: '页面导航', add: '添加', close: '关闭', undo: '撤销' },
});
const undone = () => toast('已撤销');
let page = 0;
addEventListener(
  'scroll',
  () => {
    if (performance.now() < ignoreScrollUntil) return;
    const middle = innerHeight * 0.45;
    const passed = sections.filter((section) => section.getBoundingClientRect().top < middle);
    const next = Math.max(0, passed.length - 1);
    if (next !== page) selectPage(next);
    page = next;
  },
  { passive: true },
);
for (const button of $$('[data-say]')) {
  button.addEventListener('click', () => toast(button.dataset.say));
}
const messages = ['已加入周三', '已保存到收藏', '同伴更新了行程'];
let message = 0;
$('#oToast').addEventListener('click', () => {
  toast(messages[message++ % messages.length], { onUndo: undone });
});

/* Controls */
mountAsyncButton($('#save'), {
  idle: '保存行程',
  busy: '保存中',
  done: '已保存',
  action: () => wait(1300),
});
mountHoldButton($('#hold'), {
  text: '按住删除',
  onConfirm: () => toast('已删除旅程', { onUndo: undone }),
});
for (const element of $$('.t-switch')) mountSwitch(element);
mountSlider($('#budget'), {
  format: (value) => `${value} 元`,
  onChange(value) {
    $('#bud').textContent = `¥${value.toLocaleString('zh-CN')}`;
  },
});
mountStepper($('#people'), { value: 2, min: 1, max: 12 });
mountSegmented($('#seg2'), { items: ['计划', '想法', '花费'] });
mountChips($('#chips'), {
  items: [
    { text: '美食', selected: true },
    { text: '寺庙', selected: true },
    { text: '徒步' },
    { text: '购物' },
  ],
});
mountChecklist($('#todo'), {
  items: [{ text: '护照', checked: true }, { text: '转换插头' }, { text: '雨伞' }],
});
mountRadioGroup($('#rad'), { name: 'transport', items: ['公共交通', '租车', '步行为主'] });
const mail = mountField($('#mail'), { validate: (value) => /^\S+@\S+\.\S+$/.test(value) });
$('#invite').addEventListener('click', () => {
  if (mail.check()) toast('邀请已发送');
});
mountSearch($('#search'));
mountMenu($('#sort'), {
  items: [
    { text: '按时间排序', icon: 'clock' },
    { text: '按距离排序', icon: 'pin' },
    { text: '按收藏排序', icon: 'star' },
  ],
});
const sheet = mountSheet($('#sheet'));
$('#oSheet').addEventListener('click', () => sheet.open());

/* Loading */
const progress = mountProgress($('#bar'), { value: 1 });
let loadId = 0;
$('#reload').addEventListener('click', async () => {
  const id = ++loadId;
  $('#fl').dataset.off = '';
  progress.reset();
  for (const value of [0.2, 0.46, 0.8, 1]) {
    await wait(value === 0.2 ? 100 : 420);
    if (id !== loadId) return;
    progress.set(value);
  }
  await wait(340);
  if (id === loadId) $('#fl').removeAttribute('data-off');
});

/* Motion table */
$('#mot').innerHTML = Object.entries(tokens.spring)
  .map(([name, { duration, bounce }]) => {
    const stiffness = Math.round(((2 * Math.PI) / duration) ** 2);
    const damping = Number((1 - bounce).toFixed(2));
    return (
      `<tr><th>${name}</th><td class="t-num">${duration} 秒，${bounce}</td>` +
      `<td><code>.spring(duration: ${duration}, bounce: ${bounce})</code></td>` +
      `<td><code>spring(${damping}f, ${stiffness}f)</code></td></tr>`
    );
  })
  .join('');

/* Backdrop and color scheme */
const stage = startStage($('#main'));
const markBackdrop = (chosen) => {
  for (const button of $$('[data-bg]')) button.setAttribute('aria-pressed', button === chosen);
};
for (const button of $$('[data-bg]')) {
  button.addEventListener('click', () => {
    markBackdrop(button);
    setBackdrop(button.dataset.bg);
  });
}
const MAX_PHOTO = 2400;
$('#file').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    const ratio = Math.min(1, MAX_PHOTO / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    setPhoto(canvas);
    markBackdrop(null);
  } catch {
    toast('这张图片打不开，换一张试试');
  }
  target.value = '';
});
const mode = $('#mode');
const showMode = () => {
  mode.innerHTML = icon(prefersDark() ? 'sun' : 'moon');
};
mode.addEventListener('click', () => {
  stage.setScheme(prefersDark() ? 'light' : 'dark');
  showMode();
});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', showMode);
showMode();
