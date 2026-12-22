/**
 * Doc blocks for the guides: reference tables drawn from the core's JSDoc (see api.ts), so a
 * page never restates an option's type, default or description by hand.
 *
 *   <ApiTable of="ColumnDef" pick={['width', 'minWidth']} />   properties of a type
 *   <ApiMethods pick={['setColumnWidth']} />                  methods of the grid
 *   <ApiEvents pick={['columnResized']} />                     events and their payloads
 *   <ApiState pick={['columns']} />                            parts of getState()
 *   <ApiType name="SortItem" />                                one type, whole
 *   <ApiPage of="GridOptions" />                               a searchable reference page
 *   <ApiTypeIndex />                                           every exported type
 *
 * A type name in a Type column opens that type's members under the row.
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { AnchorMdx, Markdown } from '@storybook/addon-docs/blocks';
import {
  api,
  docText,
  isCancelable,
  membersOf,
  TYPE_PAGES,
  typeOf,
  type ApiMember,
  type ApiType,
} from './api';
import './blocks.css';

type Variant = 'props' | 'methods' | 'events';

const IDENT = /[A-Za-z_$][\w$]*/g;

/** Type text with every exported type name a button that opens that type. */
function TypeText({ text, onOpen }: { text: string; onOpen: (name: string) => void }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(IDENT)) {
    const name = m[0];
    const t = api[name];
    if (!t || t.kind === 'function' || t.kind === 'const') continue;
    const at = m.index ?? 0;
    // a member name (`{ name: Type }`) is not a type
    if (text[at + name.length] === ':' || text.slice(at + name.length).startsWith('?:')) continue;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <button
        key={at}
        type="button"
        className="api-type-link"
        title={`Show ${name}`}
        onClick={() => onOpen(name)}
      >
        {name}
      </button>,
    );
    last = at + name.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <code className="api-type">{parts}</code>;
}

// plain code elements: Storybook's own turned a backtick span that wraps a line into a code
// panel, which cannot sit in a paragraph
const Code = (props: { children?: ReactNode }) => <code {...props} />;
const DOC_OPTIONS = { overrides: { a: AnchorMdx, code: Code } };

function Doc({ text }: { text: string }) {
  const clean = docText(text);
  return clean ? <Markdown options={DOC_OPTIONS}>{clean}</Markdown> : null;
}

function Badges({ m, variant, required }: { m: ApiMember; variant: Variant; required: boolean }) {
  return (
    <>
      {required && <span className="api-badge api-required">required</span>}
      {variant === 'events' && isCancelable(m) && (
        <span className="api-badge api-cancelable">cancelable</span>
      )}
      {m.deprecated && <span className="api-badge api-deprecated">deprecated</span>}
    </>
  );
}

function Row({
  m,
  variant,
  owner,
  columns,
}: {
  m: ApiMember;
  variant: Variant;
  owner: ApiType;
  columns: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (name: string) => setOpen((cur) => (cur === name ? null : name));
  const required = owner.kind === 'interface' && !m.optional && variant === 'props';
  const signature =
    variant === 'methods' && m.kind === 'method'
      ? m.type.split('\n').map((s) => `${m.name}${s}`)
      : null;
  return (
    <>
      <tr id={`${owner.name}-${m.name}`.toLowerCase()}>
        <td className="api-name">
          <code>{m.name}</code>
          <Badges m={m} variant={variant} required={required} />
        </td>
        <td className="api-type-cell">
          {signature
            ? signature.map((s) => (
                <div key={s}>
                  <TypeText text={s} onOpen={toggle} />
                </div>
              ))
            : m.type.split('\n').map((s) => (
                <div key={s}>
                  <TypeText text={s} onOpen={toggle} />
                </div>
              ))}
        </td>
        {variant === 'props' && (
          <td className="api-default">{m.default !== undefined ? <code>{m.default}</code> : ''}</td>
        )}
        <td className="api-doc">
          {m.deprecated && (
            <p className="api-deprecated-note">
              <strong>Deprecated.</strong> {docText(m.deprecated)}
            </p>
          )}
          <Doc text={m.doc} />
        </td>
      </tr>
      {open && (
        <tr className="api-nested">
          <td colSpan={columns}>
            <ApiType name={open} onClose={() => setOpen(null)} />
          </td>
        </tr>
      )}
    </>
  );
}

function headers(variant: Variant): string[] {
  if (variant === 'events') return ['Event', 'Payload', 'Description'];
  if (variant === 'methods') return ['Method', 'Signature', 'Description'];
  return ['Name', 'Type', 'Default', 'Description'];
}

function MemberTable({
  owner,
  members,
  missing = [],
  variant,
  grouped = false,
}: {
  owner: ApiType;
  members: ApiMember[];
  missing?: string[];
  variant: Variant;
  grouped?: boolean;
}) {
  const cols = headers(variant);
  const groups = new Map<string, ApiMember[]>();
  for (const m of members) {
    const key = grouped ? (m.section ?? '') : '';
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return (
    <div className="api-table-wrap">
      <table className="api-table">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {missing.map((name) => (
            <tr key={`missing-${name}`} className="api-missing">
              <td colSpan={cols.length}>
                <code>{name}</code> is not a member of <code>{owner.name}</code>
              </td>
            </tr>
          ))}
          {[...groups].map(([section, rows]) => (
            <Fragment key={section || '-'}>
              {grouped && section && (
                <tr className="api-section">
                  <th colSpan={cols.length}>{section}</th>
                </tr>
              )}
              {rows.map((m) => (
                <Row key={m.name} m={m} variant={variant} owner={owner} columns={cols.length} />
              ))}
            </Fragment>
          ))}
          {!members.length && !missing.length && (
            <tr>
              <td colSpan={cols.length} className="api-empty">
                Nothing matches.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function variantOf(type: ApiType): Variant {
  if (type.name === 'GridEventPayloads') return 'events';
  return type.kind === 'class' ? 'methods' : 'props';
}

interface PickProps {
  /** Members to show, in this order. */
  pick?: readonly string[];
  /** Members to leave out when `pick` is not given. */
  omit?: readonly string[];
  /** Subheadings from the source's section comments. */
  grouped?: boolean;
}

/** Properties (or methods) of an exported type, from its JSDoc. */
export function ApiTable({ of, ...rest }: PickProps & { of: string }) {
  const owner = typeOf(of);
  const { members, missing } = membersOf(of, rest.pick, rest.omit);
  return (
    <MemberTable
      owner={owner}
      members={members}
      missing={missing}
      variant={variantOf(owner)}
      grouped={rest.grouped}
    />
  );
}

/** Methods of the grid (`Grid`, what `createGrid` returns). */
export function ApiMethods(props: PickProps) {
  return <ApiTable of="Grid" {...props} />;
}

/** Grid events (`grid.on(name, handler)`) and their payloads. */
export function ApiEvents(props: PickProps) {
  return <ApiTable of="GridEventPayloads" {...props} />;
}

/** Parts of the saved state (`getState()` / `setState()` / `stateKey`). */
export function ApiState(props: PickProps) {
  return <ApiTable of="GridState" {...props} />;
}

/** One exported type, whole: its comment and its members or its definition. */
export function ApiType({ name, onClose }: { name: string; onClose?: () => void }) {
  const t = typeOf(name);
  const page = TYPE_PAGES[name];
  return (
    <div className="api-type-view">
      <div className="api-type-head">
        <code className="api-type-name">
          {t.kind === 'type' ? 'type' : t.kind} {t.name}
          {t.kind === 'interface' && t.type ? ` ${t.type}` : ''}
        </code>
        {page && <span className="api-page-hint">full reference: API Reference</span>}
        {onClose && (
          <button type="button" className="api-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        )}
      </div>
      <Doc text={t.doc} />
      {t.members.length ? (
        <MemberTable owner={t} members={t.members} variant={variantOf(t)} grouped />
      ) : t.type ? (
        <pre className="api-alias">
          <code>
            {t.kind === 'function' || t.kind === 'const' ? `${t.name}` : `type ${t.name} = `}
            {t.kind === 'function' ? t.type : t.kind === 'const' ? `: ${t.type}` : t.type}
          </code>
        </pre>
      ) : null}
    </div>
  );
}

function Search({
  value,
  onChange,
  count,
}: {
  value: string;
  onChange: (v: string) => void;
  count: number;
}) {
  return (
    <div className="api-search">
      <input
        type="search"
        placeholder="Filter by name or description"
        aria-label="Filter"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span>{count} shown</span>
    </div>
  );
}

const matches = (q: string, ...texts: string[]) => {
  const needle = q.trim().toLowerCase();
  return !needle || texts.some((t) => t.toLowerCase().includes(needle));
};

/** A whole type as a reference page: a filter box and every member, by section. */
export function ApiPage({ of }: { of: string }) {
  const owner = typeOf(of);
  const [q, setQ] = useState('');
  const members = owner.members.filter((m) => matches(q, m.name, m.doc, m.type));
  return (
    <>
      <Search value={q} onChange={setQ} count={members.length} />
      <MemberTable owner={owner} members={members} variant={variantOf(owner)} grouped={!q} />
    </>
  );
}

/** Every type `gridnova` exports, with a filter box. */
export function ApiTypeIndex() {
  const [q, setQ] = useState('');
  const all = useMemo(
    () => Object.values(api).filter((t) => t.kind !== 'const' && !(t.name in TYPE_PAGES)),
    [],
  );
  const shown = all.filter((t) => matches(q, t.name, t.doc));
  return (
    <>
      <Search value={q} onChange={setQ} count={shown.length} />
      {shown.map((t) => (
        <section key={t.name} id={`type-${t.name.toLowerCase()}`} className="api-index-entry">
          <ApiType name={t.name} />
        </section>
      ))}
    </>
  );
}
