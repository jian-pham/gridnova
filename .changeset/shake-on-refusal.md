---
'gridnova': minor
---

The grid shakes for a moment when something the user did cannot be completed: a rejected value, a save that is refused or fails, a change to a protected cell, a row dropped where it cannot go. When the system asks for reduced motion, its border takes the invalid color instead. `shakeOnRefusal: false` turns it off; new `grid.shake()` does it for an action that your own code refuses.
