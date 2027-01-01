"""Makes small .glb files of boxes."""
import json
import struct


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


def make_glb(nodes, boxes, **extra):
    """A .glb with one mesh per (size, center) box, all with the same material."""
    data, views, accessors, meshes = b"", [], [], []
    for size, center in boxes:
        points, normals = box_corners(size, center)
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
