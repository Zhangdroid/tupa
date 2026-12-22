import { renderToString } from 'react-dom/server';
import { expect, test } from 'vite-plus/test';
import {
  AsyncButton,
  Checkbox,
  Chip,
  Dock,
  Grow,
  HoldButton,
  Icon,
  IconButton,
  Menu,
  Progress,
  RadioGroup,
  SearchField,
  Segmented,
  Sheet,
  Slider,
  Stage,
  Stepper,
  SwitchRow,
  TextArea,
  TextField,
} from './index';

const items = [
  { value: 'a', label: 'First' },
  { value: 'b', label: 'Second' },
] as const;
const nothing = () => {};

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
  expect(html).toContain('aria-valuenow="50"');
  expect(html).toContain('<span>1</span></span><span><span>2</span>');
});
