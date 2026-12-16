---
'gridnova': minor
---

Add custom keyboard shortcuts: the `keyBindings` option moves the grid's own key actions (`undo`, `redo`, `selectAll`, `find`, `replace`, `copy`, `cut`, `paste`, `clear`, `edit`) to other keys or turns them off with `null` (`Mod` is Ctrl, or Cmd on a Mac), and `grid.registerShortcut(keys, handler)` adds keys of your own and returns a remover. `DEFAULT_KEY_BINDINGS` and the `KeyAction`, `KeyBindings`, `KeyCombo` and `ShortcutHandler` types are exported. Command keys now match their modifiers exactly, so Ctrl+Alt+Z no longer undoes (AltGr+Z on some keyboards).
