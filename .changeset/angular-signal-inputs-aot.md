---
'gridnova-angular': patch
---

Cells whose component uses signal inputs (`input()`) are now tested compiled ahead of time: inputs a new `ngCell` leaves out go back to the component's initial values for signal inputs too, aliases and transforms included; a required signal input keeps its last value. No change in behaviour.
