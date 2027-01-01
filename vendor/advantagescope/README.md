`field26.glb` is the 3D field of the 2026 season from AdvantageScope (BSD 3-Clause, see LICENSE). It is `model.glb` of `Field3d_2026FRCFieldV1.zip`
in the [releases of AdvantageScopeAssets](https://github.com/Mechanical-Advantage/AdvantageScopeAssets/releases), made smaller for a browser with
`shrink-field.mjs`: 79,000 instead of 4.3 million triangles, and 0.8 instead of 18 MB. Parts under 15 cm are left out, and surfaces are up to 8 mm off.

It is in meters, with Y up and the origin in the middle of the field. The blue alliance is at positive X.
To make it again, or for the field of another season, run the script in a folder outside this repository. It says how.

`field23.glb` is the 2023 field, for the Simulation tab. It is the model of `Field3d_2023FRCFieldV5` from the same releases. The script left out
the parts that the simulation moves by itself: `node shrink-field.mjs model.glb field23.glb "Traffic Cone" "Cube v3" "Charging Station"`.
