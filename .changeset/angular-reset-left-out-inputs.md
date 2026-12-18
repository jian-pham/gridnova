---
'gridnova-angular': patch
---

A cell component updated by a pushed value: an input the previous `ngCell` set and the new one leaves out goes back to the value the component had when it was created, as a prop left out does in the React, Vue and Svelte wrappers. It used to keep the old value.
