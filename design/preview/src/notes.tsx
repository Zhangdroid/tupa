import { Card, tokens } from '@tupa/controls';

const rows = Object.entries(tokens.spring).map(([name, { duration, bounce }]) => {
  const stiffness = Math.round(((2 * Math.PI) / duration) ** 2);
  const damping = Number((1 - bounce).toFixed(2));
  return (
    <tr key={name}>
      <th>{name}</th>
      <td className="t-num">
        {duration} 秒，{bounce}
      </td>
      <td>
        <code>{`.spring(duration: ${duration}, bounce: ${bounce})`}</code>
      </td>
      <td>
        <code>{`spring(${damping}f, ${stiffness}f)`}</code>
      </td>
    </tr>
  );
});

export const Notes = () => (
  <Card as="section" className="notes" id="how">
    <div>
      <h2>三端能做到什么程度</h2>
      <div className="two">
        <div>
          <h3>iOS</h3>
          <p>
            iOS 26 起系统自带。
            <a href="https://developer.apple.com/documentation/swiftui/glasseffectcontainer">
              GlassEffectContainer
            </a>
            就能让几块玻璃靠近时融合、变形。旧系统退回普通毛玻璃。
          </p>
        </div>
        <div>
          <h3>安卓</h3>
          <p>
            安卓 13 起可以用
            <a href="https://developer.android.com/guide/topics/graphics/agsl">AGSL</a>
            写同样的折射算法，也有现成的
            <a href="https://github.com/Kyant0/AndroidLiquidGlass">Backdrop</a>
            库可以评估。更早的版本退回半透明底色。
          </p>
        </div>
        <div>
          <h3>网页</h3>
          <p>
            就是这个页面的做法：一个 WebGL
            画布负责所有玻璃，文字和按钮仍是普通网页元素。不支持时退回 CSS 毛玻璃。
          </p>
        </div>
      </div>
    </div>
    <div>
      <h2>玻璃用在哪里</h2>
      <div className="two">
        <div>
          <h3>会动的才透明</h3>
          <p>选中块静止时接近实色，文字最清楚。按住或移动时才变成透明镜片。</p>
        </div>
        <div>
          <h3>内容放在安静的底上</h3>
          <p>
            卡片和按钮都是平的，没有高光，卡片只靠一层柔和的阴影分开。只有工具栏、菜单、面板这些浮在内容上面的东西才是玻璃。
          </p>
        </div>
        <div>
          <h3>底色自己调整</h3>
          <p>
            玻璃会读取背后的明暗。浅色模式碰到深色画面会变白一些，深色模式碰到亮画面会变暗一些，保证文字可读。
          </p>
        </div>
      </div>
    </div>
    <div>
      <h2>动效参数</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>用途</th>
              <th>时长，回弹</th>
              <th>iOS（SwiftUI）</th>
              <th>安卓（Compose）</th>
            </tr>
          </thead>
          <tbody>{rows}</tbody>
        </table>
      </div>
    </div>
  </Card>
);
