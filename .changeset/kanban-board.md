---
'gridnova': minor
---

A Kanban board without a grid: `createKanban(element, { data, laneField })` (in `gridnova` and `gridnova/modules/kanban`) draws the rows as cards in lanes, from `lanes` or from the values of `laneField`, optionally in collapsible swimlanes (`swimlaneField`). Cards are dragged between and within lanes (a long press on touch, a drop slot, scrolling near the edges) or moved from the keyboard (Space picks a card up, the arrow keys move it, Space drops it, Escape cancels), and every move is read out. Lanes have work-in-progress limits (marked, or refused with `enforceLimits`), collapse, and show card counts; `setFilter` filters the cards. `onCardMove` can refuse a move; `onCardClick` and `onChange` follow. Moves are written into the rows' `laneField`, `swimlaneField` and `orderField`, so the same rows can be shown in a grid. The board takes the grid's themes, right to left and `localeText` (new `kanban*` texts in every language).
