// The reference the guides draw from the core's JSDoc: every block names real members, and
// every exported member has a comment, so no page shows an empty Description.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { api, membersOf } from '../src/docs/api';

const SRC = resolve(__dirname, '../src');

function mdxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? mdxFiles(join(dir, e.name))
      : e.name.endsWith('.mdx')
        ? [join(dir, e.name)]
        : [],
  );
}

const OWNER: Record<string, string> = {
  ApiMethods: 'Grid',
  ApiEvents: 'GridEventPayloads',
  ApiState: 'GridState',
};

/** Every `<ApiX … />` block of the guides, with the type and members it names. */
function blocks(): Array<{ file: string; type: string; names: string[] }> {
  const out: Array<{ file: string; type: string; names: string[] }> = [];
  for (const file of mdxFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(
      /<(Api(?:Table|Methods|Events|State|Page|Type))\b([\s\S]*?)\/>/g,
    )) {
      const [, block, attrs] = m;
      const type = OWNER[block] ?? /\b(?:of|name)="([^"]+)"/.exec(attrs)?.[1] ?? '(no type given)';
      const list = /\b(?:pick|omit)=\{\[([\s\S]*?)\]\}/.exec(attrs)?.[1] ?? '';
      const names = [...list.matchAll(/'([^']+)'/g)].map((n) => n[1]);
      out.push({ file: relative(SRC, file), type, names });
    }
  }
  return out;
}

describe('API reference blocks', () => {
  it('name exported types and their members', () => {
    const problems: string[] = [];
    for (const b of blocks()) {
      if (!api[b.type]) {
        problems.push(`${b.file}: no exported type ${b.type}`);
        continue;
      }
      const { missing } = membersOf(b.type, b.names);
      for (const name of missing) problems.push(`${b.file}: ${b.type} has no ${name}`);
    }
    expect(problems).toEqual([]);
  });
});

describe('JSDoc', () => {
  it('describes every member of every exported type', () => {
    const bare = Object.values(api).flatMap((t) =>
      t.members.filter((m) => !m.doc).map((m) => `${t.name}.${m.name} (${t.file})`),
    );
    expect(bare).toEqual([]);
  });
});
