"""The car's body: a printed shell with an open bottom, and the floor that closes it.

A 1:18 car, about 250 mm long, drawn with its front toward +x and the road at z 0. The shell and the floor are two
solids with a gap between them all round, so that each is closed and the flow study can mesh them.
"""

from dataclasses import dataclass

from build123d import (
    Axis,
    Cylinder,
    GeomType,
    Plane,
    Polyline,
    Pos,
    extrude,
    fillet,
    make_face,
    offset,
)


@dataclass(frozen=True)
class Params:
    length: float = 250.0  # assumed: a 1:18 car, as the brief says
    width: float = 100.0  # assumed: a 1:18 car
    clearance: float = 12.0  # assumed: the road to the underside, as a 1:18 car rides
    nose: float = 24.0  # assumed: the nose's height over the underside
    hood: float = 34.0  # assumed: the hood's height over the underside, at its back
    hood_end: float = 40.0  # assumed: where the windscreen starts, from the middle
    roof: float = 60.0  # assumed: the roof's height over the underside
    roof_front: float = 0.0  # assumed: where the roof starts
    roof_back: float = -55.0  # assumed: where the roof ends
    deck: float = 38.0  # assumed: the rear deck's height over the underside, flat for the wing's feet
    deck_start: float = -85.0  # assumed: where the rear deck starts
    nose_width: float = 70.0  # assumed: the nose is narrower than the body
    taper: float = 35.0  # assumed: how far back the nose widens to the full width
    rounding: float = 8.0  # assumed: a soft edge all round
    wall: float = 2.0  # assumed: five lines of a 0.4 mm nozzle
    floor: float = 2.5  # assumed: the floor plate, stiff enough to carry the board
    gap: float = 0.3  # assumed: room round the floor in the shell's opening
    post: float = 5.0  # assumed: the board stands this high over the floor
    post_x: float = 28.0  # file controller/outline.json: the board's mounts, from its middle
    post_y: float = 16.0  # file controller/outline.json: the board's mounts, from its middle
    board_x: float = -20.0  # molda.json: where the board's middle stands


def side(p):
    """The body's outline seen from the side, in x and z."""
    back, front, low = -p.length / 2, p.length / 2, p.clearance
    points = [
        (back, low),
        (front, low),
        (front, low + p.nose),
        (p.hood_end, low + p.hood),
        (p.roof_front, low + p.roof),
        (p.roof_back, low + p.roof),
        (p.deck_start, low + p.deck),
        (back, low + p.deck),
        (back, low),
    ]
    face = make_face(Polyline(*points))
    return extrude(Plane.XZ * face, amount=p.width / 2 + 1, both=True)


def plan(p):
    """The body's outline seen from above, in x and y, as tall as the whole car."""
    back, front, half = -p.length / 2, p.length / 2, p.width / 2
    points = [
        (back, -half),
        (front - p.taper, -half),
        (front, -p.nose_width / 2),
        (front, p.nose_width / 2),
        (front - p.taper, half),
        (back, half),
        (back, -half),
    ]
    return extrude(make_face(Polyline(*points)), amount=p.clearance + p.roof + 10)


def outer(p):
    block = side(p) & plan(p)
    # The edges round the underside stay square, so that the shell's wall meets the road's side straight.
    upper = [e for e in block.edges() if e.center().Z > p.clearance + 1e-3]
    return fillet(upper, p.rounding)


def make_shell(p):
    whole = outer(p)
    bottom = whole.faces().sort_by(Axis.Z)[0]
    return offset(whole, amount=-p.wall, openings=bottom)


def opening(p):
    """The inside of the shell where it meets the road's side: the floor fills it."""
    whole = outer(p)
    bottom = whole.faces().sort_by(Axis.Z)[0]
    return offset(bottom, amount=-(p.wall + p.gap))


def make_floor(p):
    plate = extrude(opening(p), amount=p.floor, dir=(0, 0, 1))
    for sx in (-1, 1):
        for sy in (-1, 1):
            at = Pos(p.board_x + sx * p.post_x, sy * p.post_y, p.clearance + p.floor + p.post / 2)
            plate += at * Cylinder(3.0, p.post)
            plate -= at * Cylinder(1.25, p.post)
    return plate


def assembly(p):
    return {"shell": make_shell(p), "floor": make_floor(p)}


def tags(p, parts):
    # The floor's top, which the board stands over: the link's check measures from its outline.
    plates = [f for f in parts["floor"].faces().filter_by(GeomType.PLANE) if f.normal_at().Z > 0.99]
    return {"floor": {"top": max(plates, key=lambda f: f.area)}}


def printables(p):
    """As printed: the shell on its roof, the floor flat."""
    return {"shell": make_shell(p).rotate(Axis.X, 180), "floor": make_floor(p)}
