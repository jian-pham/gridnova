// The public types of the Kanban board (createKanban, gridnova/modules/kanban).
import type { LocaleText } from '../../core/locale';

/** A lane id: the value of `laneField` that puts a card in the lane. */
export type KanbanKey = string | number;

/** A lane (a column of the board), as given in `lanes`. */
export interface KanbanLane {
  /** The value of `laneField` of the cards in this lane; written to a card moved here. */
  id: KanbanKey;
  /** The text in the lane's header. Default the id. */
  title?: string;
  /**
   * The work-in-progress limit: the header shows "count / limit" and is marked when the lane
   * holds more cards. With `enforceLimits` a move that would pass it is refused.
   */
  limit?: number;
  /** The lane starts collapsed to a narrow strip (its header, turned on its side). */
  collapsed?: boolean;
}

/** A swimlane (a row of the board, across every lane), as given in `swimlanes`. */
export interface KanbanSwimlane {
  /** The value of `swimlaneField` of the cards in this swimlane. */
  id: KanbanKey;
  /** The text in the swimlane's header. Default the id. */
  title?: string;
  /** The swimlane starts collapsed: its header shows, its cards do not. */
  collapsed?: boolean;
}

/** A field shown on each card under its title (`fields`). */
export interface KanbanField<R = Record<string, unknown>> {
  /** The row's field. */
  field: string;
  /** The text before the value. Default none: the value alone. */
  label?: string;
  /** Writes the value. Default its text (a date in `locale`); an empty value hides the line. */
  format?: (value: unknown, row: R) => string;
}

/** What `cardRenderer` gets beside the row. */
export interface KanbanCardContext {
  /** The id of the card's lane. */
  lane: KanbanKey;
  /** The id of the card's swimlane (undefined without `swimlaneField`). */
  swimlane?: KanbanKey;
  /** The card's position in its lane (in its swimlane), from 0. */
  index: number;
}

/** A card move (`onCardMove`): from where to where. */
export interface KanbanMove<R = Record<string, unknown>> {
  /** The row of the card. */
  card: R;
  /** The id of the lane it leaves. */
  from: KanbanKey;
  /** The id of the lane it goes to (the same lane when it is reordered). */
  to: KanbanKey;
  /** Its position in the lane it goes to (in that swimlane), from 0, counting every card. */
  index: number;
  /** Its position in the lane it leaves, from 0. */
  fromIndex: number;
  /** The swimlane it leaves (with `swimlaneField`). */
  fromSwimlane?: KanbanKey;
  /** The swimlane it goes to (with `swimlaneField`). */
  toSwimlane?: KanbanKey;
  /** How the move was made: a drag, the keyboard, or `moveCard`. */
  source: 'pointer' | 'keyboard' | 'api';
}

/** A lane as the board holds it now (`getLanes`). */
export interface KanbanLaneState {
  /** The lane's id. */
  id: KanbanKey;
  /** The text in its header. */
  title: string;
  /** Its work-in-progress limit, if it has one. */
  limit?: number;
  /** How many cards it holds, filtered out or not, in every swimlane. */
  count: number;
  /** Whether it holds more cards than its limit. */
  overLimit: boolean;
  /** Whether it is collapsed. */
  collapsed: boolean;
}

/** Options of `createKanban`. Every one but `data` can change later with `setOptions`. */
export interface KanbanOptions<R = Record<string, unknown>> {
  /** The rows: one card each. The board writes moves into them (`laneField`, `orderField`). */
  data: R[];
  /** The field holding each card's lane id. */
  laneField: string;
  /**
   * The lanes, in order. Default one lane per value of `laneField` in the rows, in the order
   * they first appear. A card whose value names no lane is not shown (`getData` keeps it).
   */
  lanes?: KanbanLane[];
  /** A card's id, unique among the rows. Default `row.id`. */
  getId?: (row: R) => KanbanKey;
  /**
   * A field holding each card's position in its lane. The cards are sorted by it, and a move
   * numbers the cards of the lanes it changed again from 0. Default none: the order of the rows,
   * which a move changes (`getData`).
   */
  orderField?: string;
  /** The field shown as each card's title. Default `title`. */
  titleField?: string;
  /** Fields shown under the title, one line each: names or `{ field, label, format }`. */
  fields?: Array<string | KanbanField<R>>;
  /**
   * Draws a card's content instead of its title and fields: an element, or text (written as
   * text, never as HTML). The card itself, its focus and its drag stay the board's.
   */
  cardRenderer?: (row: R, context: KanbanCardContext) => HTMLElement | string;
  /** Classes for a card (a color by priority, …). */
  cardClass?: (row: R) => string | undefined;
  /** The field holding each card's swimlane id: rows of lanes, one per value. Default none. */
  swimlaneField?: string;
  /** The swimlanes, in order. Default one per value of `swimlaneField`, in the order they appear. */
  swimlanes?: KanbanSwimlane[];
  /**
   * Refuses a drag or keyboard move that would put more cards in a lane than its `limit`
   * (reordering within a lane is always allowed; `moveCard` is not refused). Default false: the lane is marked over its limit.
   */
  enforceLimits?: boolean;
  /** Whether cards can be moved by the user (drag or keyboard). Default true. */
  draggable?: boolean;
  /** Whether this card can be moved by the user. Default every card. */
  canMove?: (row: R) => boolean;
  /**
   * Shows only the cards that pass: text matched (ignoring case) against the title and fields,
   * or a function. Default none. `setFilter` changes it.
   */
  filter?: string | ((row: R) => boolean) | null;
  /** The board's name for screen readers. Default "Board" in the board's language. */
  label?: string;
  /** Classes for the board's colors, as the grid's `theme` (`gn-theme-dark`, …). */
  theme?: string;
  /** Right to left: the first lane on the right, and ← / → follow what is seen. */
  rtl?: boolean;
  /** Formats numbers and dates on cards and in headers. Default the browser's. */
  locale?: string;
  /** Texts, as the grid's `localeText` (any of the locale packs). */
  localeText?: Partial<LocaleText>;
  /** The board's height (a number is pixels). Default the element's; the board scrolls inside. */
  height?: number | string;
  /**
   * A card is about to move (drag, keyboard or `moveCard`): return false to refuse the move. It
   * runs before the rows change.
   */
  onCardMove?: (move: KanbanMove<R>) => boolean | void;
  /** A click on a card, or Enter on the focused card. */
  onCardClick?: (card: R, event: Event) => void;
  /** The cards changed (a move, `addCard`, `removeCard`): the rows, in order (`getData`). */
  onChange?: (data: R[]) => void;
}

/** A Kanban board (`createKanban`). */
export interface KanbanHandle<R = Record<string, unknown>> {
  /** The board's root element, inside the element it was created in. */
  readonly element: HTMLElement;
  /** New rows; lanes taken from the rows are worked out again. */
  setData(data: R[]): void;
  /**
   * The rows in order: lane by lane, within a lane swimlane by swimlane, each cell's cards top
   * to bottom (rows in no lane or swimlane at the end), with every move written to their `laneField`,
   * `swimlaneField` and `orderField`. The same objects as given.
   */
  getData(): R[];
  /** Changes any options but `data`; the rest stay. */
  setOptions(options: Partial<Omit<KanbanOptions<R>, 'data'>>): void;
  /**
   * Adds a row as a card: in `lane` (written to `laneField`, default the row's own) at `index`
   * (default the end). With `swimlaneField` the row's own value places it.
   */
  addCard(row: R, lane?: KanbanKey, index?: number): void;
  /** Removes the card with this id; false when there is none. */
  removeCard(id: KanbanKey): boolean;
  /**
   * Moves a card to `lane` at `index` (default the end), in `swimlane` (default its own).
   * `onCardMove` can refuse it; false when it did not move.
   */
  moveCard(id: KanbanKey, lane: KanbanKey, index?: number, swimlane?: KanbanKey): boolean;
  /** Shows only the cards that pass (see `filter`); null shows them all. */
  setFilter(filter: string | ((row: R) => boolean) | null): void;
  /** Collapses or expands a lane (default: the other way). */
  toggleLane(id: KanbanKey, collapsed?: boolean): void;
  /** Collapses or expands a swimlane (default: the other way). */
  toggleSwimlane(id: KanbanKey, collapsed?: boolean): void;
  /** The lanes as they are now: counts, limits, collapsed. */
  getLanes(): KanbanLaneState[];
  /** Puts the keyboard focus on a card; false when it is not shown. */
  focusCard(id: KanbanKey): boolean;
  /** Draws the cards again from the rows (after changing rows in place). */
  refresh(): void;
  /** Takes the board out of the element. */
  destroy(): void;
}
