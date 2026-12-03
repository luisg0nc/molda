"""The panel's box: a printed tub and its lid, with six button holes and a cutout for J1."""

from dataclasses import dataclass

from build123d import Axis, Box, Cylinder, Location, Pos, fillet


@dataclass(frozen=True)
class Params:
    board_width: float = 100.0  # the board's outline, buttons/outline.json
    board_depth: float = 66.0  # the board's outline, buttons/outline.json
    gap: float = 1.5  # assumed: room round the board, per side
    wall: float = 2.5  # assumed: three lines of a 0.4 mm nozzle, and some
    floor: float = 2.5  # assumed: as the walls
    height: float = 14.8  # the buttons: their caps stand just over the lid
    lid: float = 2.5  # assumed: stiff under a thumb
    corner: float = 5.0  # the link's check: a tighter corner clears the board's
    boss: float = 5.5  # assumed: the board stands this high over the floor
    hole: float = 13.0  # assumed: a finger on each button
    column: float = 24.0  # the board's button columns
    first_column: float = -34.0  # the board's first column
    row: float = 13.0  # the board's two rows, above and below the middle
    usb_x: float = 26.0  # where J1 sits on the board's near edge
    usb_width: float = 10.6  # assumed: a USB-C plug's shell and some
    usb_height: float = 4.4  # assumed: as the width


def inner(p):
    return p.board_width + 2 * p.gap, p.board_depth + 2 * p.gap


def rounded(width, depth, height, radius):
    block = Box(width, depth, height)
    return fillet(block.edges().filter_by(Axis.Z), radius)


def mounts(p):
    x, y = p.board_width / 2 - 4, p.board_depth / 2 - 4
    return [(sx * x, sy * y) for sx in (-1, 1) for sy in (-1, 1)]


def make_tub(p):
    width, depth = inner(p)
    shell = Pos(0, 0, p.height / 2) * rounded(width + 2 * p.wall, depth + 2 * p.wall, p.height, p.corner)
    pocket = Pos(0, 0, p.floor + p.height / 2) * rounded(width, depth, p.height, p.corner - p.wall)
    tub = shell - pocket
    for x, y in mounts(p):
        post = Pos(x, y, p.floor + p.boss / 2) * Cylinder(3.6, p.boss)
        pilot = Pos(x, y, p.floor + p.boss / 2) * Cylinder(1.25, p.boss)
        tub = (tub + post) - pilot
    # J1's cutout, through the near wall. Its floor is level with the top of the board.
    sill = p.floor + p.boss + 1.6
    cut = Pos(p.usb_x, -(depth / 2 + p.wall / 2), sill + p.usb_height / 2) * Box(p.usb_width, p.wall * 3, p.usb_height)
    return tub - cut


def make_lid(p):
    width, depth = inner(p)
    lid = rounded(width + 2 * p.wall, depth + 2 * p.wall, p.lid, p.corner)
    for column in range(3):
        for sy in (-1, 1):
            lid -= Pos(p.first_column + column * p.column, sy * p.row, 0) * Cylinder(p.hole / 2, p.lid)
    return lid


def assembly(p):
    """As put together: the lid on the tub."""
    return {"tub": make_tub(p), "lid": make_lid(p).moved(Location((0, 0, p.height + p.lid / 2)))}


def printables(p):
    """As printed: each flat on the bed."""
    return {"tub": make_tub(p), "lid": make_lid(p)}
