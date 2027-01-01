#!/bin/sh
# Rebuilds the realistic skater in src/render/human (local only; about 3 minutes on a Mac).
#   sh scripts/skater/build.sh <folder with MakeHuman's data> [texture size, 1024]
# Needs Blender 5.3, and python3 with numpy, Pillow and scipy. The body and face come from MakeHuman's core assets, which are CC0:
# https://github.com/makehumancommunity/mpfb2, folder src/mpfb/data at v2.0.18 (licence: LICENSE.ASSETS.md there).
set -e
data=$1; size=${2:-1024}; here=$(cd "$(dirname "$0")" && pwd)
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
run() { script=$1; shift; "$blender" -b --factory-startup --python-exit-code 1 --python "$here/$script" -- "$@" "$data"; }
run cloth.py tag cA .05 1.5   # cuts and drapes the clothes
run gear.py                   # helmet, gloves, skates, hair
run lowpoly.py                # game-size meshes, one texture layout
run bake.py size "$size"      # folds, seams and shade
run export.py
python3 "$here/finish.py" "$size" "$here/../../src/render/human"
run goalie.py size 768         # the goalie's jersey and pants
python3 "$here/goalie_finish.py" "$here/../../src/render/human"
