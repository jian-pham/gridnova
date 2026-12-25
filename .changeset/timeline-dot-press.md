---
'gridnova-planner': patch
---

Timeline fixes found by new Playwright tests in Chromium, Firefox and WebKit:

- The connector dot of a task with an arrow leaving it can be pressed again: the arrow's wide pressable stroke took the press, so no link could be drawn from such a task.
- A click on a bar without dragging focuses its cell, so Alt+arrows work right after it.
- Bar labels meet WCAG contrast in every theme preset, light and dark: the bar is its full colour under the text, progress is a strip along the bottom in the text's colour instead of a darker fill, and a row's own `color` gets white or near-black text by its luminance (`--gn-timeline-text`).
