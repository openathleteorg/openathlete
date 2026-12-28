# The riders' people

Two bodies in their kit, six heads and their hair, read by `../people.ts`.
Made ahead of time in Blender, never by hand: do not edit these files.

- `*.bin`: a JSON header, then quantised vertices and one index per level of
  detail, coded with meshoptimizer.
- `*-relief.webp`: normal (red, green) and shade (blue).
- `*-skin.webp`: how far each point of a skin is from its mean, halved.
- `head-growth.webp`: where hair (red) and beard (green) grow, and the scalp's
  grain, drawn hair by hair (blue).
- `head-*-hairs.webp`: brows (red), moustache (green) and beard (blue), drawn
  hair by hair.
- `hair-strands.webp`, `hair-curls.webp`: the locks every hairstyle is cut from.

## Sources

All in the public domain (CC0):

- [Human Base Meshes](https://www.blender.org/download/demo-files/) by
  Blender Studio: the shapes of the bodies and the heads.
- [MakeHuman](https://github.com/makehumancommunity/makehuman)'s base mesh,
  targets and system assets: topology, joints, what sets the six faces apart,
  skins, where the brows and the lashes grow.

The hair, the beards and the lashes are groomed, the kit cut out of the bodies,
drawn taut over their hollows, and its seams drawn, for this project.
