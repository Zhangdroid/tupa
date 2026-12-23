import { renderToString } from 'react-dom/server';
import { expect, test } from 'vite-plus/test';
import {
  AsyncButton,
  AvatarButton,
  Button,
  Checkbox,
  Chip,
  DateField,
  DateRangeField,
  Dock,
  Grow,
  HoldButton,
  Icon,
  IconButton,
  IconChoice,
  Menu,
  Progress,
  RadioGroup,
  SearchField,
  Segmented,
  SelectField,
  Sheet,
  Slider,
  Stage,
  Stepper,
  SuggestField,
  SuggestListField,
  SwitchRow,
  TextArea,
  TextField,
  TimeField,
} from './index';

const items = [
  { value: 'a', label: 'First' },
  { value: 'b', label: 'Second' },
] as const;
const nothing = () => {};

test('a toolbar without pages keeps only the add button, in the corner', () => {
  const html = renderToString(
    <Dock
      add={{ title: 'Add', items: [], onSelect: nothing }}
      labels={{ navigation: 'Pages', add: 'Add', close: 'Close', undo: 'Undo' }}
    />,
  );
  expect(html).toContain('data-corner');
  expect(html).not.toContain('<nav');
});

test('a page of the toolbar with an address is a link', () => {
  const html = renderToString(
    <Dock
      pages={[...items, { value: 'docs', label: 'Docs', href: '/docs' }]}
      value="docs"
      labels={{ navigation: 'Pages', add: 'Add', close: 'Close', undo: 'Undo' }}
    />,
  );
  expect(html).toMatch(/<a href="\/docs"[^>]*aria-current="page"/);
  expect(html.match(/<button type="button"(?! class)/g)).toHaveLength(2);
});

test('a button with an address is a link', () => {
  const html = renderToString(<Button href="/demo">Try it</Button>);
  expect(html).toContain('<a href="/demo"');
  expect(html).not.toContain('type=');
  expect(renderToString(<Button>Save</Button>)).toContain('<button type="button"');
});

test('an avatar shows a letter of any script, or a figure without a name', () => {
  expect(renderToString(<AvatarButton label="Settings" name=" 林 " />)).toContain('林');
  expect(renderToString(<AvatarButton label="Settings" name="ada" href="/me" />)).toContain('>A<');
  expect(renderToString(<AvatarButton label="Settings" name="" />)).toContain('<svg');
});

test('every control renders on a server without a document', () => {
  expect(typeof document).toBe('undefined');
  const html = renderToString(
    <Stage
      dock={
        <Dock
          pages={items}
          value="b"
          onValueChange={nothing}
          add={{ title: 'Add', items: [{ id: 'x', label: 'X', icon: 'plus' }], onSelect: nothing }}
          labels={{ navigation: 'Pages', add: 'Add', close: 'Close', undo: 'Undo' }}
        />
      }
    >
      <AsyncButton action={() => Promise.resolve()} busy="Saving" done="Saved">
        Save
      </AsyncButton>
      <HoldButton onConfirm={nothing}>Hold to delete</HoldButton>
      <IconButton icon="share" label="Share" />
      <Icon name="suitcase" />
      <SwitchRow defaultChecked>Offline</SwitchRow>
      <Slider aria-label="Budget" value={30} />
      <Progress aria-label="Loading" value={0.5} />
      <Stepper defaultValue={12} labels={{ value: 'People', less: 'Fewer', more: 'More' }} />
      <Segmented aria-label="View" items={items} value="b" />
      <RadioGroup aria-label="Transport" items={items} value="b" />
      <Checkbox defaultChecked>Passport</Checkbox>
      <Chip defaultPressed>Food</Chip>
      <TextField label="Mail" error="Not an address" />
      <TextArea label="Notes" />
      <SearchField label="Search" clearLabel="Clear" />
      <SelectField label="Day" items={items} value="b" />
      <DateField label="Date" locale="en" defaultValue="2047-04-05" />
      <DateRangeField
        startLabel="From"
        endLabel="To"
        locale="en"
        defaultValue={{ start: '2027-04-05', end: '2027-04-09' }}
        summary={() => '4 nights'}
      />
      <TimeField label="Ends" locale="en-GB" from="09:00" defaultValue="10:30" />
      <SuggestField
        label="Place"
        value="Kyo"
        onValueChange={nothing}
        items={[{ id: '1', title: 'Kyoto' }]}
        onPick={nothing}
      />
      <SuggestListField
        label="Places"
        values={[{ id: '1', title: 'Kyoto' }]}
        onValuesChange={nothing}
        query=""
        onQueryChange={nothing}
        items={[]}
        removeLabel={(title) => `Remove ${title}`}
      />
      <IconChoice
        aria-label="Kind"
        items={[{ value: 'stay', label: 'Stay', icon: 'bed' }]}
        defaultValue="stay"
      />
      <Grow>content</Grow>
      <Menu aria-label="Sort" items={items} defaultValue="b" />
      <Sheet open={false} onOpenChange={nothing} title="Sharing">
        Content
      </Sheet>
    </Stage>,
  );
  expect(html).toContain('Hold to delete');
  expect(html).toContain('aria-checked="true"');
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain('Apr 5, 2047');
  expect(html).toContain('4 nights');
  expect(html).toContain('1.5 hr');
  expect(html).toContain('aria-label="Remove Kyoto"');
  expect(html).toContain('aria-valuenow="50"');
  expect(html).toContain('<span>1</span></span><span><span>2</span>');
});

test('a thing carries its finish for glass, a plain control has none', () => {
  const thing = renderToString(<Icon name="suitcase" />);
  expect(thing).toContain('t-gloss');
  expect(thing).toContain('url(#t-glow-suitcase)');
  expect(renderToString(<Icon name="close" />)).not.toContain('t-gloss');
});
