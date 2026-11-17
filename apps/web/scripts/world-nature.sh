#!/usr/bin/env bash
# Builds public/world/models/nature.glb, World's trees, bushes, rocks and
# grass, from Quaternius' Stylized Nature MegaKit (CC0, free Standard
# edition): the chosen models merged into one file, textures shared, resized
# to 512 px and stored as WebP, geometry compressed with meshopt.
#
# Usage: scripts/world-nature.sh [work directory]
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="${1:-$(mktemp -d)}"
OUT="$PWD/public/world/models/nature.glb"
T=(npx --yes @gltf-transform/cli@4)
MODELS=(
  CommonTree_1 CommonTree_2 CommonTree_3 CommonTree_4 CommonTree_5
  Pine_1 Pine_2 Pine_3 Pine_4 Pine_5 TwistedTree_1 TwistedTree_3
  Bush_Common Bush_Common_Flowers Rock_Medium_1 Rock_Medium_2 Rock_Medium_3
  Grass_Common_Short Grass_Common_Tall Grass_Wispy_Short
  Flower_3_Group Flower_4_Group Fern_1 Plant_1 Clover_1 Pebble_Round_1
)

if [ ! -d "$WORK/pack/glTF" ]; then
  curl -sL -A "Mozilla/5.0" -o "$WORK/pack.zip" \
    https://opengameart.org/sites/default/files/stylized_nature_megakitstandard.zip
  unzip -q -o "$WORK/pack.zip" -d "$WORK/pack"
fi

mkdir -p "$WORK/glb"
for model in "${MODELS[@]}"; do
  "${T[@]}" copy "$WORK/pack/glTF/$model.gltf" "$WORK/glb/$model.glb" >/dev/null
done
"${T[@]}" merge "$WORK"/glb/*.glb "$WORK/merged.glb" --merge-scenes >/dev/null
"${T[@]}" dedup "$WORK/merged.glb" "$WORK/dedup.glb" >/dev/null
"${T[@]}" prune "$WORK/dedup.glb" "$WORK/pruned.glb" >/dev/null
"${T[@]}" resize "$WORK/pruned.glb" "$WORK/sized.glb" --width 512 --height 512 >/dev/null
"${T[@]}" webp "$WORK/sized.glb" "$WORK/webp.glb" --quality 80 >/dev/null
"${T[@]}" meshopt "$WORK/webp.glb" "$OUT" >/dev/null
ls -la "$OUT"
