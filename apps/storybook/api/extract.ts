/**
 * Reads the API reference out of the core's sources: every type, function and class that
 * `gridnova`, `gridnova-charts` and `gridnova-planner` export, with the JSDoc of each member. The Storybook's reference tables are drawn
 * from it, so a property is described in one place only: the comment above it in the source.
 *
 * Conventions read from the comments:
 * - `@defaultValue x` (or a sentence "Default `x`." / "(default `x`)") gives the Default column;
 * - a member whose comment starts with "Cancelable" is a cancelable event;
 * - a line comment of dashes or equals signs (`// ---- values`) starts a section of the
 *   members below it;
 * - `@internal` and `private` members are left out; `@deprecated` is shown.
 */
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface ApiMember {
  name: string;
  /** The type as written in the source (aliases kept), or a method's signatures. */
  type: string;
  optional: boolean;
  /** The comment, markdown. */
  doc: string;
  default?: string;
  deprecated?: string;
  /** The section line comment above the member, if any. */
  section?: string;
  /** Members only: a method rather than a property. */
  kind: 'property' | 'method';
}

export interface ApiType {
  name: string;
  kind: 'interface' | 'type' | 'class' | 'function' | 'const';
  doc: string;
  /** Type aliases and functions: the text after `=` or the signature. */
  type?: string;
  members: ApiMember[];
  /** Source file, from `packages/core/src`; one of another package starts with `packages/`. */
  file: string;
}

export type ApiModel = Record<string, ApiType>;

const CORE_SRC = fileURLToPath(new URL('../../../packages/core/src/', import.meta.url));
const CHARTS_SRC = fileURLToPath(new URL('../../../packages/charts/src/', import.meta.url));
const PLANNER_SRC = fileURLToPath(new URL('../../../packages/planner/src/', import.meta.url));
const ENTRIES = [`${CORE_SRC}index.ts`, `${CHARTS_SRC}index.ts`, `${PLANNER_SRC}index.ts`];

const SECTION = /^\/\/\s*[-=]{3,}\s*(.*?)\s*[-=]*\s*$/;
// "Default `x`." as a sentence of its own, or "(default `x`)"; not "Default `x` for …", which
// depends on something
const DEFAULT_IN_TEXT =
  /(?:^|[.!?]\s+|\()[Dd]efault:?\s+(`[^`]+`|true|false|null|-?\d[\d_]*(?:\.\d+)?(?:\s*px)?)(?=\s*[.)]|\s*$)/;

function clean(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

/** The JSDoc tags of a declaration as text, by name. */
function tagsOf(symbol: ts.Symbol, checker: ts.TypeChecker): Map<string, string> {
  const tags = new Map<string, string>();
  for (const t of symbol.getJsDocTags(checker)) {
    tags.set(t.name, clean(ts.displayPartsToString(t.text)));
  }
  return tags;
}

function docOf(symbol: ts.Symbol, checker: ts.TypeChecker): string {
  return clean(ts.displayPartsToString(symbol.getDocumentationComment(checker)));
}

function defaultOf(doc: string, tags: Map<string, string>): string | undefined {
  const tag = tags.get('defaultValue') ?? tags.get('default');
  if (tag !== undefined) return tag.replace(/^`|`$/g, '');
  const m = DEFAULT_IN_TEXT.exec(doc);
  return m ? m[1].replace(/^`|`$/g, '') : undefined;
}

/** The section comment right above `node`, if one is among its leading comments. */
function sectionAbove(node: ts.Node, text: string): string | undefined {
  const ranges = ts.getLeadingCommentRanges(text, node.pos) ?? [];
  let found: string | undefined;
  for (const r of ranges) {
    if (r.kind !== ts.SyntaxKind.SingleLineCommentTrivia) continue;
    const m = SECTION.exec(text.slice(r.pos, r.end));
    if (m && m[1]) found = m[1];
  }
  return found;
}

function isHidden(node: ts.Node, symbol: ts.Symbol | undefined, checker: ts.TypeChecker): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (
    mods?.some(
      (m) => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword,
    )
  )
    return true;
  if (ts.isPrivateIdentifier((node as ts.NamedDeclaration).name ?? node)) return true;
  if (symbol?.getJsDocTags(checker).some((t) => t.name === 'internal')) return true;
  // the TSDoc tag lives on the node even when the symbol merges overloads
  return ts.getJSDocTags(node).some((t) => t.tagName.text === 'internal');
}

function signatureText(node: ts.SignatureDeclaration, sf: ts.SourceFile): string {
  const tp = node.typeParameters
    ? `<${node.typeParameters.map((p) => p.getText(sf)).join(', ')}>`
    : '';
  const params = node.parameters.map((p) => p.getText(sf)).join(', ');
  const ret = node.type ? `: ${node.type.getText(sf)}` : '';
  return `${tp}(${params})${ret}`.replace(/\s+/g, ' ');
}

function membersOf(
  decl: ts.InterfaceDeclaration | ts.ClassDeclaration | ts.TypeLiteralNode,
  checker: ts.TypeChecker,
  sf: ts.SourceFile,
): ApiMember[] {
  const text = sf.getFullText();
  const out: ApiMember[] = [];
  const byName = new Map<string, ApiMember>();
  let section: string | undefined;
  for (const m of decl.members as ts.NodeArray<ts.Node>) {
    const s = sectionAbove(m, text);
    if (s) section = s;
    if (ts.isConstructorDeclaration(m) || ts.isIndexSignatureDeclaration(m)) continue;
    const named = m as ts.NamedDeclaration;
    if (!named.name) continue;
    const symbol = checker.getSymbolAtLocation(named.name);
    if (isHidden(m, symbol, checker)) continue;
    const name = named.name.getText(sf).replace(/^['"]|['"]$/g, '');
    const isMethod = ts.isMethodDeclaration(m) || ts.isMethodSignature(m);
    let type: string;
    if (ts.isMethodDeclaration(m) || ts.isMethodSignature(m)) {
      // an implementation next to overloads is not part of the API
      if (ts.isMethodDeclaration(m) && m.body) {
        const overloads = (symbol?.declarations ?? []).filter(
          (d) => ts.isMethodDeclaration(d) && !d.body,
        );
        if (overloads.length) continue;
      }
      type = signatureText(m, sf);
    } else if (ts.isGetAccessor(m)) {
      type = m.type ? m.type.getText(sf) : 'unknown';
    } else if (ts.isPropertySignature(m) || ts.isPropertyDeclaration(m)) {
      type = m.type
        ? m.type.getText(sf)
        : symbol
          ? checker.typeToString(checker.getTypeOfSymbol(symbol))
          : '';
    } else continue;
    type = type.replace(/\s+/g, ' ').replace(/^\| /, '');
    const prev = byName.get(name);
    if (prev) {
      // another overload: one row with every signature
      prev.type += `\n${type}`;
      continue;
    }
    const doc = symbol ? docOf(symbol, checker) : '';
    const tags = symbol ? tagsOf(symbol, checker) : new Map<string, string>();
    const member: ApiMember = {
      name,
      type,
      optional: !!(m as ts.PropertySignature).questionToken,
      doc,
      kind: isMethod ? 'method' : 'property',
    };
    const def = defaultOf(doc, tags);
    if (def !== undefined) member.default = def;
    if (tags.has('deprecated')) member.deprecated = tags.get('deprecated') || 'Deprecated.';
    if (section) member.section = section;
    byName.set(name, member);
    out.push(member);
  }
  return out;
}

/** Reads every export of `gridnova`, `gridnova-charts` and `gridnova-planner` (their src/index.ts). */
export function extractApi(): ApiModel {
  const program = ts.createProgram(ENTRIES, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [],
    paths: { 'gridnova/internal': [`${CORE_SRC}internal.ts`] },
  });
  const checker = program.getTypeChecker();
  const exports = ENTRIES.flatMap((path) => {
    const entry = program.getSourceFile(path);
    if (!entry) throw new Error(`api: ${path} not found`);
    const moduleSymbol = checker.getSymbolAtLocation(entry);
    if (!moduleSymbol) throw new Error(`api: no module symbol for ${path}`);
    return checker.getExportsOfModule(moduleSymbol);
  });

  const model: ApiModel = {};
  for (const exported of exports) {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const name = exported.getName();
    const decl = symbol.declarations?.[0];
    if (!decl) continue;
    const sf = decl.getSourceFile();
    if (sf.isDeclarationFile) continue;
    if (isHidden(decl, symbol, checker)) continue;
    const path = sf.fileName.replace(/\\/g, '/');
    const file = path.split('/packages/core/src/')[1] ?? path.replace(/^.*(?=\/packages\/)\//, '');
    const doc = docOf(symbol, checker);
    if (ts.isInterfaceDeclaration(decl)) {
      // merged declarations (`declare module` additions) add their members
      const members: ApiMember[] = [];
      for (const d of symbol.declarations ?? []) {
        if (ts.isInterfaceDeclaration(d)) members.push(...membersOf(d, checker, d.getSourceFile()));
      }
      const inherited = (decl.heritageClauses ?? [])
        .flatMap((h) => h.types.map((t) => t.getText(sf)))
        .join(', ');
      model[name] = {
        name,
        kind: 'interface',
        doc,
        members,
        file,
        ...(inherited ? { type: `extends ${inherited}` } : {}),
      };
    } else if (ts.isClassDeclaration(decl)) {
      model[name] = { name, kind: 'class', doc, members: membersOf(decl, checker, sf), file };
    } else if (ts.isTypeAliasDeclaration(decl)) {
      const members = ts.isTypeLiteralNode(decl.type) ? membersOf(decl.type, checker, sf) : [];
      model[name] = {
        name,
        kind: 'type',
        doc,
        type: members.length
          ? undefined
          : decl.type.getText(sf).replace(/\s+/g, ' ').replace(/^\| /, ''),
        members,
        file,
      };
    } else if (ts.isFunctionDeclaration(decl)) {
      const sigs = (symbol.declarations ?? [])
        .filter((d): d is ts.FunctionDeclaration => ts.isFunctionDeclaration(d))
        .filter((d, _i, all) => all.length === 1 || !d.body)
        .map((d) => signatureText(d, sf));
      model[name] = { name, kind: 'function', doc, type: sigs.join('\n'), members: [], file };
    } else if (ts.isVariableDeclaration(decl)) {
      model[name] = {
        name,
        kind: 'const',
        doc,
        type: decl.type
          ? decl.type.getText(sf)
          : checker.typeToString(checker.getTypeOfSymbol(symbol)),
        members: [],
        file,
      };
    }
  }
  return Object.fromEntries(Object.entries(model).sort(([a], [b]) => a.localeCompare(b)));
}

/** The folders whose `.ts` files the model is read from, for the dev server to watch. */
export const API_SOURCES = [CORE_SRC, CHARTS_SRC, PLANNER_SRC];
