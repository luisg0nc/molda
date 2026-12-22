---
paths:
  - "host/src/renderer/ui/{ProjectPanel,ProjectScreen,ProjectNav,TitleBar,ItemPicker,NavLink,WindowControls}*.tsx"
  - "host/src/renderer/ui/{rowFit,useRowFit,pickerList,dismiss}*.ts"
  - "host/src/renderer/state/projectPanel*.ts"
  - "host/src/renderer/styles/frame.css"
  - "host/e2e/{projectPanel,titleBar,itemsRow}.spec.ts"
---

## The project's panel

What is set about the open project, under its name in the bar (`ui/ProjectPanel.tsx`): the name with "Rename", the
folder with "Show in folder", the toolkits, the zoom the Map opens at with "Back to 100 %", and "Close project". Neither
"Rename" nor "Close project" is in the bar.

- The name is a button, opened by a press or by `project.panel`, which is not heard while something is typed or chosen
  from a list, nor over another dialog. Escape and a press outside put it away, and the focus goes in and comes back to
  the name (`ui/dismiss.ts`). It is not modal, and stays up where the focus moves on.
- The bar draws the name and keeps a place after it (`state/projectPanel.ts`); `ProjectScreen`, which holds what the
  list of toolkits needs, draws the panel there, so it is the next stop after the name by Tab.
- "Rename" goes by the Projects room's rules (`useRenaming` of `ui/RenameProject.tsx`), and a name taken closes the
  panel. Specs open it with `projectPanel` and close the project with `closeProject` (`e2e/helpers.ts`).
- With a project open the bar's mark and "MOLDA" are one outlined button (`Home` of `ui/TitleBar.tsx`), which closes it
  as "Close project" does (`projects.close()`) and leads to Projects; its accessible name and title are
  `Close <name>, back to Projects`, and it is off while a project is opened or closed. With none they are no button.
  Its margin takes back its padding and line, so the letters stay put and the row of items keeps its room; on a Mac it
  does not reach left into the lights' room, and the letters stand 7 px to the right.

## The bar's row of items

- The row never scrolls (`ui/ProjectNav.tsx`). Brief, Map, Assembly and Export stay, then the items that fit in
  `molda.json`'s order, never by use; the rest are behind "N more". The item on show is always in the row, in the last
  place before the button where it would be past the edge, its id cut short if need be. Where fewer than three would
  fit, it is there alone. `ui/rowFit.ts` is the rule; `ui/useRowFit.ts` measures a ruler that draws every item unseen,
  with its words in `data-words`, so that no hidden text is found by a reader or a spec.
- The button has one dot, the worst way an item behind it stands (failed, building, waiting for you, off; none where
  all are well), said in its name.
- The picker (`ui/ItemPicker.tsx`, `pickerList.ts`) opens from the button and with `picker.open` anywhere in a
  project, but not while something is typed in a field that isn't its own, nor over another modal dialog. It has every
  item under the name and title it has in the row. Its rows are options of a listbox, which the field controls, in
  groups named by their headings, so a spec finds an item as a link in the row or as an option here. It opens over
  the title bar and is no-drag. The Map is where everything is seen at once.
