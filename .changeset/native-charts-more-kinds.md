---
'gridnova': minor
---

Native Excel charts (`chartFormat: 'native'`) for area, scatter, doughnut, stacked bar, 100% bar and stacked area range charts, and series drawn as areas in bar charts, besides bar, line, pie and combo. A pie or doughnut with more than eight slices above zero folds the eighth and later into "Other" as the grid draws it, reading formulas on a hidden `Chart data` sheet so it still follows edits; slices are colored by their place among the values above zero, and pie data labels show the shares. `XlsxChart` gains the types `area`, `scatter` and `doughnut`, `grouping`, `xValues`, `other` and `otherColor`, and series `type: 'area'`.
