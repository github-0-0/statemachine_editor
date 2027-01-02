The 3D fields are from AdvantageScope (BSD 3-Clause, see LICENSE). They are `model.glb` of the files below, which are in the
[releases of AdvantageScopeAssets](https://github.com/Mechanical-Advantage/AdvantageScopeAssets/releases). `shrink-field.mjs` made them smaller
for a browser: the one of 2026 has 79,000 instead of 4.3 million triangles, and 0.8 instead of 18 MB. Parts under 15 cm are left out, and
surfaces are up to 8 mm off.

| File | Made of | Where it is shown | What the script was told after both files |
| --- | --- | --- | --- |
| `field26.glb` | `Field3d_2026FRCFieldV1` | 3D Preview | |
| `field26-without-fuel.glb` | `Field3d_2026FRCFieldV2` | Simulation | `"GE-26900: Fuel"` |
| `field25.glb` | `Field3d_2025FRCFieldWeldedV3` | Simulation | `--turn "CORAL \(GE-25500\)" "ALGAE" "algae"` |
| `field24.glb` | `Field3d_2024FRCFieldV4` | Simulation | `"Note(_\d+)?$" "High Note" "Note Holder"` |
| `field23.glb` | `Field3d_2023FRCFieldV5` | Simulation | `"Traffic Cone" "Cube v3" "Charging Station"` |

In the simulation, everything in the model is solid and stands still. So pieces are left out there, and what the simulation moves by itself.

They are in meters, with Y up and the origin in the middle of the field. The blue alliance is at positive X.
To make one again, or for the field of another season, run the script in a folder outside this repository. It says how.
