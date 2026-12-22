export const en = {
  title: 'Tupa controls',
  otherLanguage: 'Switch to Chinese',
  pages: { trip: 'Trip', kit: 'Controls', how: 'Notes' },
  navigation: 'Page navigation',
  close: 'Close',
  undo: 'Undo',
  undone: 'Undone',
  less: 'Decrease',
  more: 'Increase',
  add: {
    button: 'Add',
    title: 'Add to trip',
    flight: 'Flight',
    hotel: 'Hotel',
    place: 'Place',
    cost: 'Expense',
    added: (item: string) => `${item} added to Wednesday`,
  },
  trip: {
    title: 'Kyoto, 7 days',
    dates: 'April 5 to 11, three travelers',
    droplet: 'Glass droplet. Drag it or use the arrow keys to move it',
    chooseDay: 'Choose a day',
    days: [
      {
        date: '5',
        weekday: 'Mon',
        place: 'Arrive in Kyoto',
        note: 'Check in, then walk by the river',
      },
      { date: '6', weekday: 'Tue', place: 'Fushimi Inari', note: 'Go early, before the crowds' },
      {
        date: '7',
        weekday: 'Wed',
        place: 'Arashiyama',
        note: 'Bamboo grove, then the scenic train',
      },
      { date: '8', weekday: 'Thu', place: 'Nara', note: 'Day trip' },
      { date: '9', weekday: 'Fri', place: 'Kiyomizu-dera', note: 'A slow walk along Ninenzaka' },
      { date: '10', weekday: 'Sat', place: 'Uji', note: 'Tea, then Byodo-in' },
      { date: '11', weekday: 'Sun', place: 'Fly home', note: 'Nishiki Market in the morning' },
    ],
  },
  page: {
    label: 'Page options',
    noPhoto: 'Remove the photo',
    photo: 'Use your own photo as the background',
    photoHint: 'Use your own photo. It stays on this device',
    photoFailed: 'Could not open this image. Try another one',
    scheme: 'Switch between light and dark',
  },
  buttons: {
    heading: 'Buttons',
    create: 'New trip',
    created: 'Trip created',
    copy: 'Copy link',
    copied: 'Link copied',
    skip: 'Skip',
    skipped: 'Skipped',
    share: 'Share',
    shared: 'Sharing opened',
    disabled: 'Disabled',
    save: 'Save trip',
    saving: 'Saving',
    saved: 'Saved',
    remove: 'Hold to delete',
    removed: 'Trip deleted',
    hint: 'Tap to see loading, hold to delete',
  },
  switches: {
    heading: 'Switches',
    offline: 'Available offline',
    share: 'Share with companions',
    alerts: 'Flight change alerts',
  },
  amounts: {
    heading: 'Slider and stepper',
    budget: 'Daily budget',
    money: (value: number) => `¥${value.toLocaleString('en')}`,
    spoken: (value: number) => `${value} yen`,
    travelers: 'Travelers',
  },
  choices: {
    heading: 'Segments and chips',
    view: 'View',
    plan: 'Plan',
    ideas: 'Ideas',
    costs: 'Costs',
    food: 'Food',
    temples: 'Temples',
    hiking: 'Hiking',
    shopping: 'Shopping',
    hint: 'Hold the selected segment and drag it to see the text through the lens',
  },
  fields: {
    heading: 'Text fields',
    name: 'Trip name',
    nameExample: 'For example, Autumn in Kyoto',
    mail: 'Companion’s email',
    mailError: 'Enter a full email address, like lin@example.com',
    invite: 'Send invitation',
    invited: 'Invitation sent',
    hint: 'Press it now to see the error',
  },
  search: {
    heading: 'Menu and search',
    label: 'Search places',
    clear: 'Clear',
    value: 'Café by the river',
    sort: 'Sort',
    time: 'Sort by time',
    distance: 'Sort by distance',
    saved: 'Sort by saved',
    hint: 'The menu flows out of its button, then separates',
  },
  checks: {
    heading: 'Checkboxes',
    passport: 'Passport',
    adapter: 'Plug adapter',
    umbrella: 'Umbrella',
  },
  transport: {
    heading: 'Radio buttons',
    label: 'Getting around',
    public: 'Public transport',
    car: 'Rental car',
    walk: 'Mostly walking',
  },
  loading: {
    heading: 'Loading',
    flight: 'NH 962  10:05 departure',
    route: 'Beijing to Tokyo Haneda, sample data',
    progress: 'Loading progress',
    reload: 'Reload',
  },
  icons: {
    heading: 'Icons',
    hint: 'A thing keeps one light on, like the door in the logo. A plain control has no light',
  },
  overlays: {
    heading: 'Overlays',
    openSheet: 'Open sheet',
    openForm: 'Open long form',
    showMessage: 'Show message',
    messages: ['Added to Wednesday', 'Saved', 'A companion updated the trip'],
    hint: 'Messages split off from the toolbar. Swipe down to merge them back',
    sharing: 'Sharing',
    done: 'Done',
    canEdit: 'Companions can edit the trip',
    showCosts: 'Show costs per person',
  },
  flight: {
    title: 'Add flight',
    submit: 'Add to trip',
    number: 'Flight number',
    numberExample: 'For example, NH 962',
    numberError: 'Enter the flight number',
    date: 'Departure date',
    time: 'Departure time',
    cabin: 'Cabin',
    economy: 'Economy',
    business: 'Business',
    passengers: 'Passengers',
    seat: 'Seat',
    anySeat: 'Any seat',
    window: 'Window seat',
    aisle: 'Aisle seat',
    alerts: 'Alert me to changes',
    sync: 'Share with companions',
    notes: 'Notes',
    notesExample: 'Seats, bags or pickup',
  },
  notes: {
    platforms: 'What each platform can do',
    ios: (
      <>
        Built in from iOS 26.{' '}
        <a href="https://developer.apple.com/documentation/swiftui/glasseffectcontainer">
          GlassEffectContainer
        </a>{' '}
        lets nearby pieces of glass merge and change shape. Older versions fall back to a plain
        blur.
      </>
    ),
    android: (
      <>
        From Android 13, <a href="https://developer.android.com/guide/topics/graphics/agsl">AGSL</a>{' '}
        can run the same refraction. The{' '}
        <a href="https://github.com/Kyant0/AndroidLiquidGlass">Backdrop</a> library is worth
        evaluating. Older versions fall back to a translucent color.
      </>
    ),
    webName: 'Web',
    web: 'What this page does: one WebGL canvas draws all the glass, and text and buttons stay ordinary page elements. Without WebGL it falls back to a CSS blur.',
    where: 'Where glass is used',
    movingTitle: 'Clear only in motion',
    moving:
      'A selection at rest is almost solid, so its text is easy to read. It becomes a clear lens only while you hold or move it.',
    quietTitle: 'Content sits on a quiet surface',
    quiet:
      'Cards and buttons are matte, with no highlights. Only a soft shadow separates the cards. Glass is for what floats above the content: the toolbar, menus and sheets.',
    adaptTitle: 'The tint adapts',
    adapt:
      'Glass reads how bright the content behind it is. It gets whiter over dark content in light mode, and darker over bright content in dark mode, so text stays readable.',
    motion: 'Motion values',
    use: 'Use',
    spring: 'Duration, bounce',
    seconds: (duration: number, bounce: number) => `${duration} s, ${bounce}`,
  },
};

export type Messages = typeof en;
