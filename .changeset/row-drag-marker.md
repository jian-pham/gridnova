---
'gridnova': patch
---

Row dragging: the drop line is equally thick at every row border at any display scale (it sits on whole device pixels, so at 125% Windows scaling it no longer alternates between 2 and 3 pixels), and with tree data the marker no longer flickers between a line and a box, or on and off, while the pointer rests on the border of two drop zones: the drop shown holds until the pointer is 4px past the border.
