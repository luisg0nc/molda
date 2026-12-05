# A study solved for real

MOLDA's tests run stand-ins for torno's engine, limite's engine and the agent, so no test meshes a part or solves one.
This check does both in the app, by hand, with torno's real engine, gmsh, CalculiX and your own Claude Code login.
Nothing here runs from a test. Allow about half an hour, plus the first downloads.

## Set up

1. Install CalculiX, version 2.20 or later, with your distribution's package manager. Debian and Ubuntu call the package
   `calculix-ccx`; other distributions may name it otherwise, or keep it in a community repository. On a Mac, use the steps of
   [the install page](../manual/install.md#on-macos). limite looks for
   `ccx`, then for the newest `ccx_2.*`, on `PATH`.
2. Start MOLDA with `pnpm start`. In the Toolkits room, press **Make it now** under torno (about 900 MB the first time)
   and under limite (gmsh's wheel, about 100 MB).
3. Press **Check again** under limite.

**Pass:** limite reads **Ready**, and its row shows the versions of limite's engine, gmsh and CalculiX. On Linux, if
gmsh does not start, the row names the system library it needs (such as `libGLU.so.1`). Install that and check again.

## The bracket

Make a throwaway project and switch torno and limite on. Ask Claude to make a torno part called `bracket` with exactly
this model:

```python
from dataclasses import dataclass

from build123d import Align, Box, Cylinder, Pos, Rot


@dataclass(frozen=True)
class Params:
    reach: float = 60.0
    width: float = 30.0
    height: float = 40.0
    thickness: float = 4.0


def assembly(p):
    corner = (Align.MIN, Align.CENTER, Align.MIN)
    wall = Box(p.thickness, p.width, p.height, align=corner)
    arm = Box(p.reach, p.width, p.thickness, align=corner)
    hole = Rot(0, 90, 0) * Cylinder(2.25, p.thickness)
    holes = [Pos(p.thickness / 2, y, p.height - 10) * hole for y in (-8, 8)]
    return {"body": wall + arm - holes[0] - holes[1]}
```

It is an L: a wall with two screw holes, and an arm 60 mm long that sticks out along +X. Also ask it to write the
part's `making.json`: machined, PETG. Wait for a good build.

## The study

In a chat in "Ask before edits", type:

```text
Check with limite whether bracket holds a 2 kg weight at the end of its arm, pulling down. The two screw holes in the
wall hold it still. I want a safety factor of 2. Keep that as a requirement, then tell me what you solved.
```

Allow the new item. **Pass:**

- Claude makes the study with `item_new`, names the two hole faces as fixed and the arm's end face as loaded, with a
  force of about 20 N along -Z, and reads the faces from a build of `bracket` it names in `of_build`.
- The status line shows the study's build with its progress and **Cancel**. If the solve takes more than 15 s, the turn
  ends and the next prompt says it is still building.
- The holes, which are curved faces, are found: no `matches no surface of the mesh`.
- Claude gives the factor and says what it did not check. For a solid part the verdict has no "Estimate".

On the study's page:

- **The colours** run from dark blue (low) to light yellow (high). Expect the light colours near the corner and the
  screw holes, and a dark free end.
- **The legend** reads "Stress, von Mises (MPa)", its top is the largest von Mises in the panel, and it has an
  `allowed` mark when the stress reaches the limit over the safety factor.
- Both themes: the legend, the labels, the arrow and the hatch on the held faces are readable.
- By beam theory the arm alone sees about 14 MPa at its root, and its end moves about 3.5 mm. The corner and the screw
  holes read higher, and the wall bends too, so expect the panel's numbers to be larger, but not ten times larger.
- With **Bent** switched off, move the pointer over the colours. A label with MPa and mm follows it, and goes when the
  pointer leaves the part. Say whether turning the view feels slower with the pointer over the part.
- With **Stress** and **Bent** both off, the plain part is drawn.
- In the Assembly, switch `s1` (or whatever the study is called) on: it takes the part's place.

**The requirement:** the brief's entry reads `Passing` or `Failing` with the same factor as the panel.

## When the part changes

1. Ask Claude to make `thickness` 6. **Pass:** the entry reads `Not checked: bracket changed since ...`, the study is
   built again on its own, and the entry gets its new verdict. Its factor is higher than before.
2. Open the study's builds from the Map and compare the last two. **Pass:** each side draws its own result, and the
   rows that differ are in bold.

## Printed, and gravity

1. Ask Claude to change `making.json` to a print in PETG, with `-y` on the bed (the bracket lies on its side), 1.2 mm
   walls, 0.8 mm top and bottom, and 40 % gyroid. **Pass:** the study is built again, and its verdict, legend and panel
   say it is an estimate and why.
2. Ask for a second study of `bracket` with the same faces and load, and `-z` on the bed in its own `making.down`.
   **Pass:** `-z` on the bed is the weaker of the two, and `limite_studies` sets them side by side.
3. Ask Claude to add the part's own weight (a gravity load) to the first study and wait for it. Then ask it to turn
   `bracket` 90 degrees about X with `item_place`. **Pass:** no build starts. The panel and the requirement say `the
   part was turned since #n: build again`, and **Build again** in the panel solves it as the part now stands.

## A long solve

Ask Claude to set `mesh_mm` to 0.5 on one study. **Pass:** either the build is refused before CalculiX starts, with the
`mesh_mm` that would fit, or it runs. While it runs you can keep chatting, and **Cancel** in the status line stops it,
leaves no record, and `ccx` and gmsh are gone (`pgrep -af 'ccx|gmsh'`, on a Mac `pgrep -fl 'ccx|gmsh'`, shows
nothing).

## Report back

Send the director a line for each section, pass or fail, with the panel's numbers for the solid and the two printed
solves, how long each took, and the words of any failure. Then update "Not checked yet" in `docs/toolkits.md`.
