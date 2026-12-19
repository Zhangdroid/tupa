// Tupa's own lint rules. They keep visual values in @tupa/tokens so a design
// change made there reaches every app.
import { definePlugin, defineRule } from 'vite-plus/lint/plugins';

const COLOR =
  /^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgba?|hsla?|oklch|oklab|hwb|color)\(.*\))$/i;

const noColorLiteral = defineRule({
  meta: {
    type: 'problem',
    messages: {
      color: 'Color literal "{{value}}". Read a semantic color from useTheme() instead.',
    },
  },
  create(context) {
    const check = (node, value) => {
      if (COLOR.test(value.trim())) context.report({ node, messageId: 'color', data: { value } });
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateLiteral(node) {
        if (node.expressions.length === 0) check(node, node.quasis[0]?.value.cooked ?? '');
      },
    };
  },
});

// Style keys whose values must come from the token scales.
const SCALED =
  /^(margin|padding)(Top|Bottom|Left|Right|Horizontal|Vertical|Start|End|Inline|Block)?$|^(gap|rowGap|columnGap|fontSize|lineHeight|letterSpacing|borderWidth|border(Top|Bottom|Left|Right)Width|borderRadius|border(Top|Bottom)(Left|Right|Start|End)Radius)$/;

function numberValue(node) {
  if (node.type === 'Literal' && typeof node.value === 'number') return node.value;
  if (
    node.type === 'UnaryExpression' &&
    node.operator === '-' &&
    node.argument.type === 'Literal' &&
    typeof node.argument.value === 'number'
  ) {
    return -node.argument.value;
  }
  return undefined;
}

const noRawStyleNumber = defineRule({
  meta: {
    type: 'problem',
    messages: {
      number:
        '"{{key}}: {{value}}" is a raw number. Use a token (space, radius, typography, borderWidth).',
    },
  },
  create(context) {
    return {
      Property(node) {
        const key =
          node.key.type === 'Identifier'
            ? node.key.name
            : node.key.type === 'Literal'
              ? String(node.key.value)
              : undefined;
        if (key === undefined || !SCALED.test(key)) return;
        const value = numberValue(node.value);
        if (value !== undefined && value !== 0) {
          context.report({
            node: node.value,
            messageId: 'number',
            data: { key, value: String(value) },
          });
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: 'tupa' },
  rules: {
    'no-color-literal': noColorLiteral,
    'no-raw-style-number': noRawStyleNumber,
  },
});
