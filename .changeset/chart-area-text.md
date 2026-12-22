---
'gridnova': patch
---

The axis labels and legend of `area` and `line` charts are no longer faded: the chart's SVG carries its type as a class, and the area's fill opacity (22%) applied to the whole SVG, so every text of an area chart, on screen and in SVG / PNG / Excel picture exports, was drawn at 22% opacity.
