import type { DemoSituation, DemoVisit } from './index';

interface DemoMessages {
  /** Stands on every page. */
  open: string;
  short: string;
  opening: string;
  title: string;
  body: string;
  situation: string;
  situations: Record<DemoSituation, string>;
  connected: string;
  connectedHint: string;
  visits: Record<DemoVisit, [title: string, action: string]>;
  password: string;
  passwordHint: string;
  again: string;
  againHint: string;
  hold: string;
  own: string;
  ownHint: string;
  ownAction: string;
  failed: string;
  /** Next to a code or an address that is for another device. */
  onlyHere: (open: string) => string;
}

const en: DemoMessages = {
  open: 'Demo, all made up',
  short: 'Demo',
  opening: 'Opening Tupa Demo',
  title: 'This is a demo',
  body: 'Every person, trip, photo and number here is made up. The weather, the places and the AI answers are samples too. What you change stays in this browser and reaches nobody. We only count visitors and used features, never who it was.',
  situation: 'What the server is going through',
  situations: {
    everyday: 'An ordinary day',
    home: 'On a computer at home',
    'disk-low': 'The disk is nearly full',
    'plan-low': 'Free plan nearly used up',
    failing: 'Something is not working',
    empty: 'Brand new and empty',
    setup: 'Not set up yet',
  },
  connected: 'Connected',
  connectedHint: 'Turn it off to see how the apps go on without a connection.',
  visits: {
    assistant: ['An AI asks for access', 'Look'],
    invitation: ['Theo invites you to a trip', 'Look'],
    phone: ['A new phone signs in', 'Look'],
  },
  password: 'Password: example-password',
  passwordHint: 'Some changes ask for it, as on a real server.',
  again: 'Start over',
  againHint: 'Takes out what you changed and brings the examples back.',
  hold: 'Hold to start over',
  own: 'Tupa on your own server',
  ownHint: 'The same apps, with your things in them.',
  ownAction: 'Get your own',
  failed:
    'The demo runs a small server inside your browser, and this one does not allow that. Open this address in Safari, Chrome or another browser:',
  onlyHere: (open) =>
    `The demo only runs in your browser, so no phone and no AI can reach it. “${open}” at the bottom of the page shows what would come next.`,
};

const all: Record<string, DemoMessages> = {
  en,
  'zh-Hans': {
    open: '演示，内容全是假的',
    short: '演示',
    opening: '正在打开 Tupa 演示版',
    title: '这是演示',
    body: '这里的人、旅行、照片和数字全是编的，天气、地点和 AI 的回答也只是示例。你的改动只留在这个浏览器里，谁也收不到。我们只统计有多少人来、哪些功能被用过，不知道是谁。',
    situation: '服务器现在的情况',
    situations: {
      everyday: '平常的一天',
      home: '装在家里的电脑上',
      'disk-low': '硬盘快满了',
      'plan-low': '免费额度快用完了',
      failing: '有东西出了故障',
      empty: '刚装好，还是空的',
      setup: '还没有设置',
    },
    connected: '已联网',
    connectedHint: '关掉就能看到断网时应用怎么继续用。',
    visits: {
      assistant: ['AI 请求访问', '看看'],
      invitation: ['阿哲邀请你加入旅行', '看看'],
      phone: ['一台新手机要登录', '看看'],
    },
    password: '密码：example-password',
    passwordHint: '有些改动会问密码，和真的服务器一样。',
    again: '重新开始',
    againHint: '去掉你的改动，恢复最初的示例。',
    hold: '按住恢复',
    own: '用自己的服务器',
    ownHint: '同样的应用，装的是你自己的东西。',
    ownAction: '搭建自己的',
    failed:
      '演示要在浏览器里运行一个小服务器，而这里不允许。请在 Safari、Chrome 或其他浏览器里打开这个地址：',
    onlyHere: (open) =>
      `演示只在你的浏览器里运行，手机和 AI 都连不到它。页面底部的“${open}”可以看到接下来会发生什么。`,
  },
  'zh-Hant': {
    open: '展示版，內容全是假的',
    short: '展示版',
    opening: '正在開啟 Tupa 展示版',
    title: '這是展示版',
    body: '這裡的人、旅行、照片和數字全是編的，天氣、地點和 AI 的回答也只是範例。你的改動只留在這個瀏覽器裡，誰也收不到。我們只統計有多少人來、哪些功能被用過，不知道是誰。',
    situation: '伺服器現在的情況',
    situations: {
      everyday: '平常的一天',
      home: '裝在家裡的電腦上',
      'disk-low': '硬碟快滿了',
      'plan-low': '免費額度快用完了',
      failing: '有東西出了故障',
      empty: '剛裝好，還是空的',
      setup: '還沒有設定',
    },
    connected: '已連線',
    connectedHint: '關掉就能看到斷線時應用程式怎麼繼續用。',
    visits: {
      assistant: ['AI 請求存取', '看看'],
      invitation: ['Theo 邀請你加入旅行', '看看'],
      phone: ['一支新手機要登入', '看看'],
    },
    password: '密碼：example-password',
    passwordHint: '有些改動會問密碼，和真的伺服器一樣。',
    again: '重新開始',
    againHint: '去掉你的改動，恢復最初的範例。',
    hold: '按住恢復',
    own: '用自己的伺服器',
    ownHint: '同樣的應用程式，裝的是你自己的東西。',
    ownAction: '架設自己的',
    failed:
      '展示版要在瀏覽器裡執行一個小伺服器，而這裡不允許。請在 Safari、Chrome 或其他瀏覽器裡開啟這個網址：',
    onlyHere: (open) =>
      `示範只在你的瀏覽器裡執行，手機和 AI 都連不到它。頁面底部的「${open}」可以看到接下來會發生什麼。`,
  },
  ja: {
    open: 'デモ：すべて架空です',
    short: 'デモ',
    opening: 'Tupa のデモを開いています',
    title: 'これはデモです',
    body: 'ここに出てくる人、旅行、写真、数字はすべて架空です。天気、場所、AI の答えもサンプルです。変更はこのブラウザにだけ残り、誰にも届きません。数えるのは訪れた人数と使われた機能だけで、誰かは分かりません。',
    situation: 'サーバーの状態',
    situations: {
      everyday: 'いつもの日',
      home: '自宅のパソコンで動かす',
      'disk-low': 'ディスクがほぼいっぱい',
      'plan-low': '無料枠がほぼ終わり',
      failing: '何かが動いていない',
      empty: '入れたばかりで空',
      setup: 'まだ設定していない',
    },
    connected: '接続中',
    connectedHint: 'オフにすると、接続がないときの動きがわかります。',
    visits: {
      assistant: ['AI がアクセスを求める', '見る'],
      invitation: ['Theo が旅行に招待', '見る'],
      phone: ['新しい電話がサインイン', '見る'],
    },
    password: 'パスワード：example-password',
    passwordHint: '本物のサーバーと同じように、聞かれることがあります。',
    again: '最初からやり直す',
    againHint: '変更を取り消して、サンプルを元に戻します。',
    hold: '長押しでやり直す',
    own: '自分のサーバーで使う',
    ownHint: '同じアプリに、自分のものを入れられます。',
    ownAction: '自分用を用意する',
    failed:
      'デモはブラウザの中で小さなサーバーを動かしますが、ここでは許可されていません。Safari や Chrome などのブラウザで、このアドレスを開いてください。',
    onlyHere: (open) =>
      `デモはこのブラウザの中だけで動くため、スマートフォンや AI からはつながりません。この先の流れは、ページの下の「${open}」で見られます。`,
  },
  ko: {
    open: '데모, 모두 지어낸 내용',
    short: '데모',
    opening: 'Tupa 데모를 여는 중',
    title: '데모예요',
    body: '여기 있는 사람, 여행, 사진, 숫자는 모두 지어낸 것이에요. 날씨와 장소, AI의 답도 예시예요. 바꾼 내용은 이 브라우저에만 남고 아무에게도 가지 않아요. 방문자 수와 쓰인 기능만 세고, 누구인지는 알 수 없어요.',
    situation: '서버의 상태',
    situations: {
      everyday: '평범한 하루',
      home: '집에 있는 컴퓨터',
      'disk-low': '디스크가 거의 찼어요',
      'plan-low': '무료 한도가 거의 끝났어요',
      failing: '무언가 고장 났어요',
      empty: '막 설치해서 비어 있어요',
      setup: '아직 설정하지 않았어요',
    },
    connected: '연결됨',
    connectedHint: '끄면 연결이 없을 때 앱이 어떻게 이어지는지 볼 수 있어요.',
    visits: {
      assistant: ['AI가 접근을 요청해요', '보기'],
      invitation: ['Theo가 여행에 초대해요', '보기'],
      phone: ['새 휴대폰이 로그인해요', '보기'],
    },
    password: '비밀번호: example-password',
    passwordHint: '실제 서버처럼 물어볼 때가 있어요.',
    again: '처음부터 다시',
    againHint: '바꾼 내용을 지우고 예시를 되돌려요.',
    hold: '길게 눌러 다시 시작',
    own: '내 서버에서 쓰기',
    ownHint: '같은 앱에 내 것을 담아요.',
    ownAction: '내 것 만들기',
    failed:
      '데모는 브라우저 안에서 작은 서버를 실행하는데, 여기서는 허용되지 않아요. Safari나 Chrome 같은 브라우저에서 이 주소를 열어 주세요.',
    onlyHere: (open) =>
      `데모는 이 브라우저 안에서만 실행되므로 휴대폰이나 AI가 연결할 수 없습니다. 페이지 아래의 “${open}”에서 다음 단계를 볼 수 있습니다.`,
  },
  fr: {
    open: 'Démo, tout est inventé',
    short: 'Démo',
    opening: 'Ouverture de la démo Tupa',
    title: 'Ceci est une démo',
    body: 'Les personnes, les voyages, les photos et les chiffres sont inventés. La météo, les lieux et les réponses de l’IA sont aussi des exemples. Vos modifications restent dans ce navigateur et n’arrivent chez personne. Nous comptons seulement les visiteurs et les fonctions utilisées, sans savoir qui c’était.',
    situation: 'Ce que vit le serveur',
    situations: {
      everyday: 'Un jour ordinaire',
      home: 'Sur un ordinateur chez soi',
      'disk-low': 'Le disque est presque plein',
      'plan-low': 'Offre gratuite presque épuisée',
      failing: 'Quelque chose ne marche pas',
      empty: 'Tout neuf et vide',
      setup: 'Pas encore configuré',
    },
    connected: 'Connecté',
    connectedHint: 'Coupez pour voir comment les apps continuent sans connexion.',
    visits: {
      assistant: ['Une IA demande l’accès', 'Voir'],
      invitation: ['Theo vous invite à un voyage', 'Voir'],
      phone: ['Un nouveau téléphone se connecte', 'Voir'],
    },
    password: 'Mot de passe : example-password',
    passwordHint: 'Certains changements le demandent, comme sur un vrai serveur.',
    again: 'Recommencer',
    againHint: 'Retire vos modifications et remet les exemples.',
    hold: 'Maintenir pour recommencer',
    own: 'Tupa sur votre serveur',
    ownHint: 'Les mêmes apps, avec vos affaires.',
    ownAction: 'Avoir le vôtre',
    failed:
      'La démo fait tourner un petit serveur dans le navigateur, et celui-ci ne le permet pas. Ouvrez cette adresse dans Safari, Chrome ou un autre navigateur :',
    onlyHere: (open) =>
      `La démo ne tourne que dans votre navigateur : aucun téléphone et aucune IA ne peut l’atteindre. « ${open} », en bas de la page, montre la suite.`,
  },
  de: {
    open: 'Demo, alles erfunden',
    short: 'Demo',
    opening: 'Tupa-Demo wird geöffnet',
    title: 'Das ist eine Demo',
    body: 'Alle Personen, Reisen, Fotos und Zahlen sind erfunden. Auch Wetter, Orte und Antworten der KI sind Beispiele. Was du änderst, bleibt in diesem Browser und erreicht niemanden. Gezählt werden nur Besucher und genutzte Funktionen, nie wer es war.',
    situation: 'Wie es dem Server geht',
    situations: {
      everyday: 'Ein gewöhnlicher Tag',
      home: 'Auf dem Computer daheim',
      'disk-low': 'Die Platte ist fast voll',
      'plan-low': 'Gratistarif fast verbraucht',
      failing: 'Etwas funktioniert nicht',
      empty: 'Ganz neu und leer',
      setup: 'Noch nicht eingerichtet',
    },
    connected: 'Verbunden',
    connectedHint: 'Schalte es aus und sieh, wie die Apps ohne Verbindung weitergehen.',
    visits: {
      assistant: ['Eine KI bittet um Zugriff', 'Ansehen'],
      invitation: ['Theo lädt dich zu einer Reise ein', 'Ansehen'],
      phone: ['Ein neues Telefon meldet sich an', 'Ansehen'],
    },
    password: 'Passwort: example-password',
    passwordHint: 'Manche Änderungen fragen danach, wie auf einem echten Server.',
    again: 'Neu beginnen',
    againHint: 'Entfernt deine Änderungen und bringt die Beispiele zurück.',
    hold: 'Halten, um neu zu beginnen',
    own: 'Tupa auf deinem Server',
    ownHint: 'Dieselben Apps, mit deinen Sachen darin.',
    ownAction: 'Hol dir deine eigene',
    failed:
      'Die Demo lässt einen kleinen Server im Browser laufen, und dieser erlaubt das nicht. Öffne diese Adresse in Safari, Chrome oder einem anderen Browser:',
    onlyHere: (open) =>
      `Die Demo läuft nur in deinem Browser. Kein Telefon und keine KI kann sie erreichen. „${open}“ unten auf der Seite zeigt, wie es weitergeht.`,
  },
  es: {
    open: 'Demo, todo inventado',
    short: 'Demo',
    opening: 'Abriendo la demo de Tupa',
    title: 'Esto es una demo',
    body: 'Las personas, los viajes, las fotos y las cifras son inventados. El tiempo, los lugares y las respuestas de la IA también son ejemplos. Lo que cambies se queda en este navegador y no llega a nadie. Solo se cuentan los visitantes y las funciones usadas, nunca quién era.',
    situation: 'Cómo está el servidor',
    situations: {
      everyday: 'Un día cualquiera',
      home: 'En un ordenador de casa',
      'disk-low': 'El disco está casi lleno',
      'plan-low': 'Plan gratuito casi agotado',
      failing: 'Algo no funciona',
      empty: 'Recién instalado y vacío',
      setup: 'Aún sin configurar',
    },
    connected: 'Conectado',
    connectedHint: 'Apágalo para ver cómo siguen las apps sin conexión.',
    visits: {
      assistant: ['Una IA pide acceso', 'Ver'],
      invitation: ['Theo te invita a un viaje', 'Ver'],
      phone: ['Un teléfono nuevo inicia sesión', 'Ver'],
    },
    password: 'Contraseña: example-password',
    passwordHint: 'Algunos cambios la piden, como en un servidor real.',
    again: 'Empezar de nuevo',
    againHint: 'Quita lo que cambiaste y recupera los ejemplos.',
    hold: 'Mantén pulsado para empezar',
    own: 'Tupa en tu servidor',
    ownHint: 'Las mismas apps, con tus cosas dentro.',
    ownAction: 'Consigue el tuyo',
    failed:
      'La demo pone en marcha un pequeño servidor en el navegador, y este no lo permite. Abre esta dirección en Safari, Chrome u otro navegador:',
    onlyHere: (open) =>
      `La demo solo funciona en tu navegador, así que ningún teléfono ni ninguna IA puede llegar a ella. «${open}», al final de la página, muestra lo que vendría después.`,
  },
};

export const demoMessages = (language: string) => all[language] ?? en;
