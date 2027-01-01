import { it, expect } from 'vite-plus/test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { isBuiltin } from 'node:module';

// Keep runtime SDKs at entry points and in adapters. Check direct dependencies in portable code.
it('keeps platform-specific imports out of shared schemas and business logic', () => {
  const violations: string[] = [];
  for (const name of ['server', 'packages/typescript/schemas/src', 'packages/typescript/sdk/src']) {
    const root = fileURLToPath(new URL('../../' + name + '/', import.meta.url));
    for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      const relative = path.replaceAll('\\', '/');
      if (
        !relative.endsWith('.ts') ||
        relative.endsWith('.test.ts') ||
        /^(runtime|storage|node_modules|dist|\.wrangler)\//.test(relative)
      )
        continue;
      const source = readFileSync(join(root, path), 'utf8');
      for (const [, dependency] of source.matchAll(
        /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)['"]([^'"]+)['"]/g,
      )) {
        if (
          dependency &&
          (isBuiltin(dependency) ||
            /^(?:@cloudflare\/|@aws-sdk\/|@hono\/node-server|aws4fetch|exifr|tesseract.js|bun:|cloudflare:|@huggingface\/)|\/runtime\//.test(
              dependency,
            ))
        )
          violations.push(relative + ' imports ' + dependency);
      }
    }
  }
  expect(violations).toEqual([]);
});
