"""The car's body: a printed shell, open underneath, that sits over the chassis between the wheels.

A 1:18 buggy's shell, drawn with its front toward +x and the road at z 0. It is two lofts fused: the tub, low and wide
over the side pods, and the cab over it, narrower and taller. A scoop on the roof feeds the motor, vents let the air out
behind the side pods, and a hole on the left of the nose lets the antenna's mast through.
"""

from dataclasses import dataclass

from build123d import (
    Axis,
    Box,
    Cylinder,
    GeomType,
    Plane,
    Pos,
    RectangleRounded,
    Rot,
    loft,
)


@dataclass(frozen=True)
class Params:
    rim: float = 11.0  # file chassis/chassis.py: the plate's top, which the shell's rim rests on
    wall: float = 1.6  # assumed: four lines of a 0.4 mm nozzle
    # The tub, each station as (x, half-width, top over the road, corner radius). Assumed: a 1:18 buggy's shell.
    tub: tuple = (
        (88.0, 10.0, 30.0, 5.0),
        (78.0, 20.0, 34.0, 8.0),
        (62.0, 32.0, 37.0, 10.0),
        (44.0, 41.0, 39.0, 12.0),
        (10.0, 46.0, 41.0, 13.0),
        (-30.0, 46.0, 41.0, 13.0),
        (-58.0, 38.0, 44.0, 12.0),
        (-82.0, 28.0, 44.0, 9.0),
    )
    # The cab over it, the same way. Assumed.
    cab: tuple = (
        (52.0, 16.0, 38.0, 8.0),
        (30.0, 27.0, 56.0, 12.0),
        (4.0, 30.0, 66.0, 14.0),
        (-26.0, 29.0, 64.0, 14.0),
        (-50.0, 24.0, 54.0, 11.0),
        (-62.0, 20.0, 46.0, 9.0),
    )
    arches: float = 21.5  # file chassis/chassis.py: over the arms, which swing under the shell at each end
    front_arch: float = 56.0  # file chassis/chassis.py: ahead of this, the shell clears the front arms
    rear_arch: float = -52.0  # file chassis/chassis.py: behind this, the rear ones
    deck_at: float = -74.0  # file molda.json: the wing's feet, along the car
    deck: float = 46.5  # derived: the top of the two flats for the wing's feet, 0.9 mm over the highest of the tail under them
    feet: float = 16.0  # file wing/wing.py: the feet, from the middle
    scoop_at: float = -8.0  # assumed: the scoop's mouth, on the roof
    scoop_length: float = 30.0  # assumed
    scoop_width: float = 24.0  # assumed
    scoop_height: float = 7.0  # assumed: the mouth, over the roof
    vents: int = 3  # assumed: slots on each side behind the cab
    vent_at: float = -30.0  # assumed: the first slot
    vent_pitch: float = 7.0  # assumed
    vent_width: float = 3.0  # assumed
    vent_height: float = 12.0  # assumed
    mast_x: float = 70.0  # file chassis/chassis.py: where the antenna's mast stands
    mast_y: float = 14.0  # file chassis/chassis.py
    mast_hole: float = 3.0  # derived: a 4 mm mast tube with 1 mm all round


def station(x, half, top, radius, low):
    """A rounded section across the car at x, from below the rim to its top."""
    height = top - low
    return Plane.YZ.offset(x) * Pos(0, low + height / 2) * RectangleRounded(2 * half, height, min(radius, half - 0.1, height / 2 - 0.1))


def lofted(stations, low, inset=0.0):
    return loft([station(x, half - inset, top - inset, max(radius - inset, 1.0), low) for x, half, top, radius in stations])


def roof_at(p, x):
    """The cab's top at x, between its stations."""
    for (x1, _, z1, _), (x2, _, z2, _) in zip(p.cab, p.cab[1:]):
        if x2 <= x <= x1:
            return z1 + (z2 - z1) * (x - x1) / (x2 - x1)
    raise ValueError(f"no cab at {x}")


def make_shell(p):
    low = p.rim - 12
    outer = lofted(p.tub, low) + lofted(p.cab, low)
    # The inside, one wall in from the outside, a little longer at each end so that the ends keep a wall too.
    tub = [(x - p.wall if i == 0 else x + p.wall if i == len(p.tub) - 1 else x, *rest) for i, (x, *rest) in enumerate(p.tub)]
    cab = [(x - p.wall if i == 0 else x + p.wall if i == len(p.cab) - 1 else x, *rest) for i, (x, *rest) in enumerate(p.cab)]
    inner = lofted(tub, low - 1, p.wall) + lofted(cab, low - 1, p.wall)
    shell = outer - inner
    shell -= Pos(0, 0, p.rim - 50) * Box(400, 200, 100)
    # Over the arms at each end the rim is higher, so that they swing under it.
    shell -= Pos(p.front_arch + 100, 0, p.arches - 50) * Box(200, 200, 100)
    shell -= Pos(p.rear_arch - 100, 0, p.arches - 50) * Box(200, 200, 100)
    # Two flats on the tail for the wing's feet.
    for side in (-1, 1):
        shell += Pos(p.deck_at, side * p.feet, p.deck - 1.5) * Box(20, 12, 3)
    # The scoop: a ramp on the roof, its mouth at the front, sinking into the roof behind.
    roof = roof_at(p, p.scoop_at)
    back = p.scoop_at - p.scoop_length
    scoop = loft([
        station(p.scoop_at, p.scoop_width / 2, roof + p.scoop_height, 4, roof - 6),
        station(back, p.scoop_width / 2 - 3, roof_at(p, back) + 0.5, 3, roof_at(p, back) - 8),
    ])
    mouth = Pos(p.scoop_at, 0, roof + p.scoop_height / 2 - 0.5) * Box(2 * 9, p.scoop_width - 2 * p.wall, p.scoop_height - p.wall)
    shell = shell + scoop - mouth
    for side in (-1, 1):
        for i in range(p.vents):
            x = p.vent_at - i * p.vent_pitch
            shell -= Pos(x, side * 46, p.rim + 6 + p.vent_height / 2) * Box(p.vent_width, 40, p.vent_height)
    shell -= Pos(p.mast_x, p.mast_y, 40) * Cylinder(p.mast_hole, 80)
    return shell


def assembly(p):
    return {"shell": make_shell(p)}


def tags(p, parts):
    shell = parts["shell"]
    hole = [f for f in shell.faces().filter_by(GeomType.CYLINDER) if abs(f.center().X - p.mast_x) < p.mast_hole + 1 and abs(f.center().Y - p.mast_y) < p.mast_hole + 1]
    return {"shell": {"mast": hole}}
