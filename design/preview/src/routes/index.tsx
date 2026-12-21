import { createFileRoute } from '@tanstack/react-router';
import {
  AsyncButton,
  type BackdropName,
  Bar,
  Button,
  calm,
  Card,
  Checkbox,
  Chip,
  Dock,
  Droplet,
  HoldButton,
  Icon,
  IconButton,
  Menu,
  Progress,
  RadioGroup,
  SearchField,
  Segmented,
  setScheme,
  Sheet,
  Slider,
  Stage,
  Stepper,
  SwitchRow,
  TextArea,
  TextField,
  toast,
  useField,
  usePrefersDark,
} from '@tupa/controls';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Notes } from '../notes';

export const Route = createFileRoute('/')({ component: Preview });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const days = [
  { date: '5', place: '抵达京都', note: '下午入住四条，晚上走走鸭川' },
  { date: '6', place: '伏见稻荷', note: '清晨上山，人最少' },
  { date: '7', place: '岚山', note: '竹林，再坐小火车' },
  { date: '8', place: '奈良', note: '一日往返' },
  { date: '9', place: '清水寺', note: '沿二年坂慢慢逛' },
  { date: '10', place: '宇治', note: '喝茶，看平等院' },
  { date: '11', place: '返程', note: '上午去锦市场' },
];
const pages = [
  { value: 'trip', label: '旅程' },
  { value: 'kit', label: '控件' },
  { value: 'how', label: '说明' },
] as const;
type Page = (typeof pages)[number]['value'];
const additions = [
  { id: 'flight', label: '航班', icon: 'plane' },
  { id: 'hotel', label: '酒店', icon: 'bed' },
  { id: 'place', label: '地点', icon: 'pin' },
  { id: 'cost', label: '花费', icon: 'receipt' },
] as const;
const backdrops: { name: BackdropName; label: string }[] = [
  { name: 'mist', label: '雾' },
  { name: 'sand', label: '沙' },
  { name: 'lake', label: '湖' },
];
const undone = () => toast('已撤销');

function Preview() {
  const [backdrop, setBackdrop] = useState<BackdropName>('mist');
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [page, setPage] = useCurrentPage();
  return (
    <Stage
      className="page"
      backdrop={backdrop}
      photo={photo}
      dock={
        <Dock
          pages={pages}
          value={page}
          onValueChange={setPage}
          add={{
            title: '添加到行程',
            items: additions,
            onSelect: (id) => {
              const item = additions.find((addition) => addition.id === id);
              toast(`${item?.label}已加入周三`, { onUndo: undone });
            },
          }}
          labels={{ navigation: '页面导航', add: '添加', close: '关闭', undo: '撤销' }}
        />
      }
    >
      <Trip>
        <BackdropPicker
          chosen={photo ? null : backdrop}
          onChoose={(name) => {
            setPhoto(null);
            setBackdrop(name);
          }}
          onPhoto={setPhoto}
        />
      </Trip>
      <Controls />
      <Notes />
    </Stage>
  );
}

/** The section on screen. Choosing one scrolls to it. */
const useCurrentPage = () => {
  const [page, setPage] = useState<Page>('trip');
  const ignoreScrollUntil = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      if (performance.now() < ignoreScrollUntil.current) return;
      const middle = innerHeight * 0.45;
      const passed = pages.filter(({ value }) => {
        const section = document.getElementById(value);
        return section && section.getBoundingClientRect().top < middle;
      });
      setPage(passed.at(-1)?.value ?? 'trip');
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  const choose = (next: Page) => {
    ignoreScrollUntil.current = performance.now() + 900;
    setPage(next);
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
  };
  return [page, choose] as const;
};

const Trip = ({ children }: { children: ReactNode }) => {
  const title = useRef<HTMLHeadingElement>(null);
  const [date, setDate] = useState('7');
  const day = days.find((item) => item.date === date);
  return (
    <section className="hero" id="trip">
      <div className="topbar">
        <strong>Tupa</strong>
        {children}
      </div>
      <div className="title">
        <h1 ref={title}>京都，七天</h1>
        <p>4月5日至11日，三人同行</p>
      </div>
      <Droplet target={title} aria-label="玻璃液滴，可拖动，也可用方向键移动" />
      <div className="days">
        <div className="now" key={date}>
          <b>{day?.place}</b>
          <span>{day?.note}</span>
        </div>
        <Segmented
          id="days"
          size="large"
          surface="bar"
          aria-label="选择日期"
          value={date}
          onValueChange={setDate}
          items={days.map((item, index) => ({
            value: item.date,
            label: (
              <>
                <small>周{'一二三四五六日'[index]}</small>
                <span className="t-num">{item.date}</span>
              </>
            ),
          }))}
        />
      </div>
    </section>
  );
};

const MAX_PHOTO = 2400;
const readPhoto = async (file: File) => {
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, MAX_PHOTO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * ratio);
  canvas.height = Math.round(bitmap.height * ratio);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
};

const BackdropPicker = ({
  chosen,
  onChoose,
  onPhoto,
}: {
  chosen: BackdropName | null;
  onChoose: (name: BackdropName) => void;
  onPhoto: (photo: HTMLCanvasElement) => void;
}) => {
  const dark = usePrefersDark();
  return (
    <Bar className="bgs" role="group" aria-label="背景">
      {backdrops.map(({ name, label }) => (
        <button
          key={name}
          type="button"
          data-bg={name}
          aria-label={`背景：${label}`}
          aria-pressed={name === chosen}
          onClick={() => onChoose(name)}
        />
      ))}
      <label className="ph" title="用自己的照片，只在本机显示">
        <Icon name="photo" />
        <input
          type="file"
          accept="image/*"
          aria-label="用自己的照片做背景"
          onChange={({ target }) => {
            const file = target.files?.[0];
            if (file) readPhoto(file).then(onPhoto, () => toast('这张图片打不开，换一张试试'));
            target.value = '';
          }}
        />
      </label>
      <button
        type="button"
        aria-label="切换浅色或深色"
        onClick={() => setScheme(dark ? 'light' : 'dark')}
      >
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
    </Bar>
  );
};

const Controls = () => (
  <section className="grid" id="kit" aria-label="控件">
    <Card className="w4 full">
      <h2>按钮</h2>
      <div className="row">
        <Button variant="primary" onClick={() => toast('已创建旅程')}>
          新建旅程
        </Button>
        <Button onClick={() => toast('已复制链接')}>复制链接</Button>
        <Button variant="ghost" onClick={() => toast('已跳过')}>
          跳过
        </Button>
        <IconButton icon="share" label="分享" onClick={() => toast('已打开分享')} />
        <Button disabled>不可用</Button>
      </div>
      <div className="row push">
        <AsyncButton
          id="save"
          variant="primary"
          action={() => wait(1300)}
          busy="保存中"
          done="已保存"
        >
          保存行程
        </AsyncButton>
        <HoldButton id="hold" onConfirm={() => toast('已删除旅程', { onUndo: undone })}>
          按住删除
        </HoldButton>
        <span className="hint">点一下看加载，按住才会删除</span>
      </div>
    </Card>
    <Card>
      <h2>开关</h2>
      <div>
        <SwitchRow defaultChecked>离线可用</SwitchRow>
        <SwitchRow>与同伴共享</SwitchRow>
        <SwitchRow defaultChecked>航班变动提醒</SwitchRow>
      </div>
    </Card>
    <Amounts />
    <Card className="w3">
      <h2>分段和标签</h2>
      <Segmented
        id="seg2"
        aria-label="视图"
        items={[
          { value: 'plan', label: '计划' },
          { value: 'ideas', label: '想法' },
          { value: 'costs', label: '花费' },
        ]}
      />
      <div className="row" id="chips">
        <Chip defaultPressed>美食</Chip>
        <Chip defaultPressed>寺庙</Chip>
        <Chip>徒步</Chip>
        <Chip>购物</Chip>
      </div>
      <span className="hint push">按住选中的一格左右拖，看文字在镜片下的变化</span>
    </Card>
    <Fields />
    <Card className="w3">
      <h2>菜单和搜索</h2>
      <SearchField id="search" label="搜索地点" clearLabel="清空" defaultValue="鸭川边的咖啡馆" />
      <Menu
        id="sort"
        aria-label="排序"
        items={[
          { value: 'time', label: '按时间排序', icon: 'clock' },
          { value: 'distance', label: '按距离排序', icon: 'pin' },
          { value: 'saved', label: '按收藏排序', icon: 'star' },
        ]}
      />
      <span className="hint push">菜单从按钮里流出来，再断开</span>
    </Card>
    <Card>
      <h2>复选</h2>
      <div id="todo">
        <Checkbox strike defaultChecked>
          护照
        </Checkbox>
        <Checkbox strike>转换插头</Checkbox>
        <Checkbox strike>雨伞</Checkbox>
      </div>
    </Card>
    <Card>
      <h2>单选</h2>
      <RadioGroup
        id="rad"
        aria-label="出行方式"
        defaultValue="public"
        items={[
          { value: 'public', label: '公共交通' },
          { value: 'car', label: '租车' },
          { value: 'walk', label: '步行为主' },
        ]}
      />
    </Card>
    <Loading />
    <Overlays />
  </section>
);

const Amounts = () => {
  const [budget, setBudget] = useState(800);
  return (
    <Card className="w3">
      <h2>滑块和步进器</h2>
      <div id="budget">
        <div className="t-row">
          <span>每日预算</span>
          <span className="t-value t-num" id="bud">
            ¥{budget.toLocaleString('zh-CN')}
          </span>
        </div>
        <Slider
          aria-label="每日预算"
          max={2000}
          step={50}
          value={budget}
          onValueChange={setBudget}
          format={(value) => `${value} 元`}
        />
      </div>
      <div className="t-row push" id="people">
        <span>同行人数</span>
        <Stepper
          defaultValue={2}
          min={1}
          max={12}
          labels={{ value: '同行人数', less: '减少', more: '增加' }}
        />
      </div>
    </Card>
  );
};

const Fields = () => {
  const mail = useField('lin@example', (value) =>
    /^\S+@\S+\.\S+$/.test(value) ? null : '邮箱还差一点，比如 lin@example.com',
  );
  return (
    <Card className="w3">
      <h2>输入框</h2>
      <TextField label="旅程名称" example="比如 京都秋天" autoComplete="off" />
      <TextField id="fMail" type="email" label="同伴邮箱" autoComplete="off" {...mail.props} />
      <div className="row push">
        <Button
          id="invite"
          onClick={() => {
            if (mail.check()) toast('邀请已发送');
          }}
        >
          发送邀请
        </Button>
        <span className="hint">直接点，看出错时的反馈</span>
      </div>
    </Card>
  );
};

const Loading = () => {
  const [progress, setProgress] = useState(1);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  const reload = async () => {
    const id = ++latest.current;
    setLoading(true);
    setProgress(0);
    for (const value of [0.2, 0.46, 0.8, 1]) {
      await wait(value === 0.2 ? 100 : 420);
      if (id !== latest.current) return;
      setProgress(value);
    }
    await wait(340);
    if (id === latest.current) setLoading(false);
  };
  return (
    <Card>
      <h2>加载</h2>
      <div className="fl" id="fl" data-off={loading ? '' : undefined}>
        <b className="t-num">NH 962　10:05 起飞</b>
        <span className="hint">北京首都 到 东京羽田，示例数据</span>
      </div>
      <Progress aria-label="加载进度" value={progress} />
      <div className="row push">
        <Button id="reload" onClick={() => void reload()}>
          重新加载
        </Button>
      </div>
    </Card>
  );
};

const messages = ['已加入周三', '已保存到收藏', '同伴更新了行程'];
const Overlays = () => {
  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const message = useRef(0);
  return (
    <Card className="full all">
      <h2>浮层</h2>
      <div className="row">
        <Button id="oSheet" onClick={() => setSharing(true)}>
          打开底部面板
        </Button>
        <Button id="oForm" onClick={() => setEditing(true)}>
          打开长表单
        </Button>
        <Button
          id="oToast"
          onClick={() => {
            toast(messages[message.current++ % messages.length] ?? '', { onUndo: undone });
          }}
        >
          弹出提示
        </Button>
        <span className="hint">提示从底部工具栏里分离出来，向下划会融回去</span>
      </div>
      <Sheet
        id="sheet"
        open={sharing}
        onOpenChange={setSharing}
        title="共享设置"
        footer={
          <Button variant="primary" onClick={() => setSharing(false)}>
            完成
          </Button>
        }
      >
        <SwitchRow defaultChecked>同伴可以编辑行程</SwitchRow>
        <SwitchRow>显示每人花费</SwitchRow>
      </Sheet>
      <FlightSheet open={editing} onOpenChange={setEditing} />
    </Card>
  );
};

const FlightSheet = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const flight = useField('', (value) => (value.trim() ? null : '填一下航班号'));
  return (
    <Sheet
      id="form"
      open={open}
      onOpenChange={onOpenChange}
      title="添加航班"
      footer={
        <Button
          variant="primary"
          onClick={() => {
            if (flight.check()) onOpenChange(false);
          }}
        >
          加入行程
        </Button>
      }
    >
      <div className="form">
        <TextField label="航班号" example="比如 NH 962" {...flight.props} />
        <TextField label="出发日期" type="date" defaultValue="2027-04-05" />
        <TextField label="起飞时间" type="time" defaultValue="10:05" />
        <Segmented
          aria-label="舱位"
          items={[
            { value: 'economy', label: '经济舱' },
            { value: 'business', label: '商务舱' },
          ]}
        />
        <div className="t-row">
          <span>乘客人数</span>
          <Stepper
            defaultValue={3}
            min={1}
            max={9}
            labels={{ value: '乘客人数', less: '减少', more: '增加' }}
          />
        </div>
        <SwitchRow defaultChecked>航班变动时提醒</SwitchRow>
        <SwitchRow>同步给同伴</SwitchRow>
        <TextArea label="备注" example="座位、行李或接机" />
      </div>
    </Sheet>
  );
};
