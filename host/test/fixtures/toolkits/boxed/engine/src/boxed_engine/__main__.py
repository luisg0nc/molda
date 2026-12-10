# The fixture's engine: writes what its box says into the build's folder, with the home it was given, or, for a box that
# says "slow", waits until it is ended.
import os
import sys
import time

out, words = sys.argv[1], sys.argv[2]
if words == "slow":
    print("waiting", flush=True)
    while True:
        time.sleep(1)
with open(os.path.join(out, "made.txt"), "w") as made:
    made.write(f"{words} at {os.environ.get('HOME', '')}")
print("made", flush=True)
