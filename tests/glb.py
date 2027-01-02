"""Makes small .glb files of boxes and cylinders."""
import json
import math
import struct

CYLINDER_SIDES = 24


def box_corners(size, center):
    """Flat-shaded triangles of a box: positions and normals."""
    points, normals = [], []
    for axis in range(3):
        for side in (-1, 1):
            corners = []
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, -1), (1, 1), (-1, 1)):
                corner = [0, 0, 0]
                corner[axis], corner[(axis + 1) % 3], corner[(axis + 2) % 3] = side, u * side, v
                corners.append([center[i] + corner[i] * size[i] / 2 for i in range(3)])
            points += corners
            normals += [[side if i == axis else 0 for i in range(3)]] * 6
    return points, normals


def cylinder_corners(radius, width, center):
    """Triangles of a cylinder along Z: positions and normals."""
    points, normals = [], []
    around = [(math.cos(angle), math.sin(angle)) for angle in (2 * math.pi * i / CYLINDER_SIDES for i in range(CYLINDER_SIDES + 1))]
    at = lambda x, y, side: [center[0] + radius * x, center[1] + radius * y, center[2] + side * width / 2]
    for (x1, y1), (x2, y2) in zip(around, around[1:]):
        points += [at(x1, y1, -1), at(x2, y2, -1), at(x2, y2, 1), at(x1, y1, -1), at(x2, y2, 1), at(x1, y1, 1)]
        normals += [[x1, y1, 0], [x2, y2, 0], [x2, y2, 0], [x1, y1, 0], [x2, y2, 0], [x1, y1, 0]]
        points += [at(0, 0, 1), at(x1, y1, 1), at(x2, y2, 1), at(0, 0, -1), at(x2, y2, -1), at(x1, y1, -1)]
        normals += [[0, 0, 1]] * 3 + [[0, 0, -1]] * 3
    return points, normals


def make_glb(nodes, shapes, **extra):
    """A .glb with one mesh per shape, all with the same material. A shape is a box (size, center) or a cylinder (radius, width, center)."""
    data, views, accessors, meshes = b"", [], [], []
    for shape in shapes:
        points, normals = box_corners(*shape) if len(shape) == 2 else cylinder_corners(*shape)
        for vectors in (points, normals):
            views.append({"buffer": 0, "byteOffset": len(data), "byteLength": 12 * len(vectors)})
            accessors.append({"bufferView": len(views) - 1, "componentType": 5126, "count": len(vectors), "type": "VEC3",
                              "min": [min(v[i] for v in vectors) for i in range(3)], "max": [max(v[i] for v in vectors) for i in range(3)]})
            data += b"".join(struct.pack("<3f", *v) for v in vectors)
        meshes.append({"primitives": [{"attributes": {"POSITION": len(accessors) - 2, "NORMAL": len(accessors) - 1}, "material": 0}]})
    contents = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": nodes, "meshes": meshes,
                "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.1, 0.3, 0.8, 1]}}],
                "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(data)}], **extra}
    text = json.dumps(contents).encode()
    text += b" " * (-len(text) % 4)
    chunks = struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(data), 0x004E4942) + data
    return struct.pack("<III", 0x46546C67, 2, 12 + len(chunks)) + chunks
