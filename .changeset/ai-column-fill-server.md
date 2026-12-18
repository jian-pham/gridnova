---
'gridnova': minor
---

An AI column can be filled on the server: `ai.fillServer` gets the row ids to fill (rows drawn without a value) or, from `fillAiColumn`, `refillAiColumn`, `setAiPrompt` and Fill again, the grid's query to fill every row of; the server stores the values and the grid loads its rows again, or shows the values and errors it returns at once. Loading and error states are as for `fill`, which becomes optional when `fillServer` is given. Pivot values whose `calculate` is an expression string are now kept by `getState` / `persistState` and put back by `setState`; calculated functions are still left out.
