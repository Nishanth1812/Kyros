import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { iconCodepoints } from '../src/components/iconCodepoints';
import { tokens } from '../src/theme/theme';

test('every Material Symbol in the design exports has a bundled glyph', () => {
  const names = new Set<string>();
  for (const directory of readdirSync('designs')) {
    const file = `designs/${directory}/code.html`;
    if (!existsSync(file)) continue;
    const html = readFileSync(file, 'utf8').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll("\\'", "'");
    for (const match of html.matchAll(/<span[^>]*material-symbols[^>]*>\s*([a-z_0-9]+)\s*<\/span>/g)) names.add(match[1]);
  }
  expect(names.size).toBeGreaterThan(50);
  for (const name of names) expect(iconCodepoints[name as keyof typeof iconCodepoints]).toBeDefined();
});

test('typography tokens reference bundled Android fonts', () => {
  for (const style of Object.values(tokens.type)) {
    expect(existsSync(`android/app/src/main/assets/fonts/${style.fontFamily}.ttf`)).toBe(true);
  }
});
