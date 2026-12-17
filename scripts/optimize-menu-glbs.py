#!/usr/bin/env python3
"""
Offline visibility-culling + texture/geometry optimization for New Yokosuka's
fixed-camera 3D main menu GLB assets.

Leaves all original .glb files untouched and writes *-opt.glb siblings so
reverting is always a 1-line import swap.
"""
import io
import json
import math
import os
import struct
import subprocess
import tempfile
from PIL import Image

ASSETS_DIR = os.path.normpath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "play", "assets", "account")
)

# Menu camera: pos=(0,0,0), target=(0.525, -0.096, 0.846), fov=0.85 rad
def norm(v):
    l = math.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2])
    return (v[0]/l, v[1]/l, v[2]/l) if l > 1e-12 else (0.0, 0.0, 1.0)

def cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])

def dot(a, b):
    return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]

CAM_FWD = norm((0.525, -0.096, 0.846))
CAM_RIGHT = norm(cross((0.0, 1.0, 0.0), CAM_FWD))
CAM_UP = cross(CAM_FWD, CAM_RIGHT)
CAM_FOV = 0.85
# Generous padded frustum envelope covering ultrawide (21:9 -> aspect 2.45)
# and tall/portrait (4:3) with extra ~12% margin on all sides so no monitor
# ever sees a clipped edge.
PAD_TAN_Y = math.tan(CAM_FOV * 0.5) * 1.15
PAD_TAN_X = math.tan(CAM_FOV * 0.5) * 2.45 * 1.12

def build_frustum_planes():
    return [
        (CAM_FWD, -0.5),
        (norm(tuple(CAM_RIGHT[k] + CAM_FWD[k]*PAD_TAN_X for k in range(3))), 0.0),
        (norm(tuple(-CAM_RIGHT[k] + CAM_FWD[k]*PAD_TAN_X for k in range(3))), 0.0),
        (norm(tuple(CAM_UP[k] + CAM_FWD[k]*PAD_TAN_Y for k in range(3))), 0.0),
        (norm(tuple(-CAM_UP[k] + CAM_FWD[k]*PAD_TAN_Y for k in range(3))), 0.0),
    ]

FRUSTUM_PLANES = build_frustum_planes()

def tri_intersects_frustum(p0, p1, p2):
    for n, d in FRUSTUM_PLANES:
        if (dot(p0, n) + d < 0.0 and
            dot(p1, n) + d < 0.0 and
            dot(p2, n) + d < 0.0):
            return False
    return True

def mat_mul(A, B):
    return [[sum(A[i][k]*B[k][j] for k in range(4)) for j in range(4)] for i in range(4)]

def mat_vec(M, v):
    x, y, z = v
    return (
        M[0][0]*x + M[0][1]*y + M[0][2]*z + M[0][3],
        M[1][0]*x + M[1][1]*y + M[1][2]*z + M[1][3],
        M[2][0]*x + M[2][1]*y + M[2][2]*z + M[2][3],
    )

def node_matrix(node):
    if 'matrix' in node:
        m = node['matrix']
        return [[m[j*4+i] for j in range(4)] for i in range(4)]
    t = node.get('translation', [0, 0, 0])
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    R = [
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w), 0],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w), 0],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y), 0],
        [0, 0, 0, 1],
    ]
    S = [[s[0],0,0,0],[0,s[1],0,0],[0,0,s[2],0],[0,0,0,1]]
    T = [[1,0,0,t[0]],[0,1,0,t[1]],[0,0,1,t[2]],[0,0,0,1]]
    return mat_mul(T, mat_mul(R, S))

def babylon_node_col(scale, yaw, pitch, roll, ox, oy, oz):
    hr, hp, hy = roll*0.5, pitch*0.5, yaw*0.5
    sr, cr = math.sin(hr), math.cos(hr)
    sp, cp = math.sin(hp), math.cos(hp)
    sy, cy = math.sin(hy), math.cos(hy)
    qx = cy*sp*cr + sy*cp*sr
    qy = sy*cp*cr - cy*sp*sr
    qz = cy*cp*sr - sy*sp*cr
    qw = cy*cp*cr + sy*sp*sr
    xx, yy, zz = qx*qx, qy*qy, qz*qz
    xy, zw, xz, yw, yz, xw = qx*qy, qz*qw, qx*qz, qy*qw, qy*qz, qx*qw
    M_row = [
        [1-2*(yy+zz), 2*(xy+zw), 2*(xz-yw), 0],
        [2*(xy-zw), 1-2*(xx+zz), 2*(yz+xw), 0],
        [2*(xz+yw), 2*(yz-xw), 1-2*(xx+yy), 0],
        [0, 0, 0, 1],
    ]
    R = [[M_row[j][i] for j in range(4)] for i in range(4)]
    S = [[scale,0,0,0],[0,scale,0,0],[0,0,scale,0],[0,0,0,1]]
    T = [[1,0,0,ox],[0,1,0,oy],[0,0,1,oz],[0,0,0,1]]
    return mat_mul(T, mat_mul(R, S))

GLTF_TO_BABYLON = [[-1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]

FMT_MAP = {
    5120: ('b', 1),
    5121: ('B', 1),
    5122: ('h', 2),
    5123: ('H', 2),
    5125: ('I', 4),
    5126: ('f', 4),
}
NCOMP_MAP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}

def load_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    jlen, _ = struct.unpack_from('<II', data, 12)
    gltf = json.loads(data[20:20+jlen].decode('utf-8'))
    blen, _ = struct.unpack_from('<II', data, 20+jlen)
    buf = data[28+jlen:28+jlen+blen]
    return gltf, buf

def read_accessor(gltf, buf, acc_idx):
    acc = gltf['accessors'][acc_idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    offset = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    fch, sz = FMT_MAP[acc['componentType']]
    ncomp = NCOMP_MAP[acc['type']]
    stride = bv.get('byteStride', sz * ncomp)
    out = []
    for i in range(acc['count']):
        vals = struct.unpack_from(f'<{ncomp}{fch}', buf, offset + i*stride)
        out.append(vals[0] if ncomp == 1 else vals)
    return out

def write_glb(path, gltf, bin_bytes):
    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '
    bin_buf = bytearray(bin_bytes)
    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack('<III', 0x46546C67, 2, total_len)
    j_hdr = struct.pack('<II', len(json_bytes), 0x4E4F534A)
    b_hdr = struct.pack('<II', len(bin_buf), 0x004E4942)
    with open(path, 'wb') as f:
        f.write(header)
        f.write(j_hdr)
        f.write(json_bytes)
        f.write(b_hdr)
        f.write(bin_buf)

def decimate_with_blender(in_path, out_path, ratio):
    script = f"""
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath={in_path!r})
for obj in bpy.context.scene.objects:
    if obj.type == 'MESH' and len(obj.data.polygons) > 200:
        mod = obj.modifiers.new(name='Decimate', type='DECIMATE')
        mod.ratio = {ratio}
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.export_scene.gltf(filepath={out_path!r}, export_format='GLB', export_materials='EXPORT')
"""
    with tempfile.NamedTemporaryFile('w', suffix='.py', delete=False) as tf:
        tf.write(script)
        script_path = tf.name
    try:
        subprocess.run(
            ['blender', '--background', '--python', script_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    finally:
        os.unlink(script_path)

DIORAMA_OCCLUDED_MATS = {'branshes', 'bricks', 'mossbricks', 'decals', 'roadtrim', 'garage', 'konker'}

def optimize_glb(
    in_path,
    out_path,
    *,
    root_mats=None,
    frustum_cull=True,
    diorama_strips=False,
    max_color_tex=1024,
    max_data_tex=512,
    webp_quality=82,
    blender_decimate_ratio=None,
):
    orig_size_mb = os.path.getsize(in_path) / (1024*1024)
    orig_gltf, _ = load_glb(in_path)
    orig_tris_total = sum(
        orig_gltf['accessors'][p['indices']]['count'] // 3
        for m in orig_gltf.get('meshes', [])
        for p in m.get('primitives', [])
        if 'indices' in p
    )
    orig_img_count = len(orig_gltf.get('images', []))

    work_in = in_path
    temp_decimated = None
    if blender_decimate_ratio is not None:
        temp_decimated = out_path + ".dec.glb"
        decimate_with_blender(in_path, temp_decimated, blender_decimate_ratio)
        work_in = temp_decimated

    try:
        gltf, buf = load_glb(work_in)
        nodes = gltf.get('nodes', [])
        parents = {}
        for i, n in enumerate(nodes):
            for c in n.get('children', []):
                parents[c] = i
        def node_world_gltf(i):
            m = node_matrix(nodes[i])
            while i in parents:
                i = parents[i]
                m = mat_mul(node_matrix(nodes[i]), m)
            return m

        mesh_node_mats = {}
        for i, n in enumerate(nodes):
            if 'mesh' in n:
                mesh_node_mats.setdefault(n['mesh'], []).append(node_world_gltf(i))

        materials = gltf.get('materials', [])
        kept_tris = 0

        new_bin = bytearray()
        new_bvs = []
        new_accs = []

        def append_bv(raw_bytes, target=None):
            while len(new_bin) % 4 != 0:
                new_bin.append(0)
            off = len(new_bin)
            new_bin.extend(raw_bytes)
            bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(raw_bytes)}
            if target is not None:
                bv['target'] = target
            idx = len(new_bvs)
            new_bvs.append(bv)
            return idx

        def append_accessor(values, comp_type, acc_type, target=None, compute_minmax=False, normalized=False):
            fch, sz = FMT_MAP[comp_type]
            ncomp = NCOMP_MAP[acc_type]
            raw = bytearray(len(values) * ncomp * sz)
            if ncomp == 1:
                for i, v in enumerate(values):
                    struct.pack_into(f'<{fch}', raw, i * sz, v)
            else:
                for i, v in enumerate(values):
                    struct.pack_into(f'<{ncomp}{fch}', raw, i * ncomp * sz, *v)
            bv_idx = append_bv(raw, target=target)
            acc = {
                'bufferView': bv_idx,
                'componentType': comp_type,
                'count': len(values),
                'type': acc_type,
            }
            if normalized:
                acc['normalized'] = True
            if compute_minmax and values:
                if ncomp == 1:
                    acc['min'] = [min(values)]
                    acc['max'] = [max(values)]
                else:
                    acc['min'] = [min(v[k] for v in values) for k in range(ncomp)]
                    acc['max'] = [max(v[k] for v in values) for k in range(ncomp)]
            idx = len(new_accs)
            new_accs.append(acc)
            return idx

        used_mat_indices = set()
        new_meshes = []

        for m_idx, mesh in enumerate(gltf.get('meshes', [])):
            nm_list = mesh_node_mats.get(m_idx, [node_matrix({})])
            new_prims = []
            for prim in mesh.get('primitives', []):
                if prim.get('mode', 4) != 4 or 'indices' not in prim:
                    continue
                mat_idx = prim.get('material')
                mat = materials[mat_idx] if mat_idx is not None else {}
                mat_name = mat.get('name', '')

                if diorama_strips and mat_name.lower() in DIORAMA_OCCLUDED_MATS:
                    continue

                positions = read_accessor(gltf, buf, prim['attributes']['POSITION'])
                indices = read_accessor(gltf, buf, prim['indices'])

                world_pos_sets = []
                if root_mats:
                    for rm in root_mats:
                        for nm in nm_list:
                            M = mat_mul(rm, mat_mul(GLTF_TO_BABYLON, nm))
                            world_pos_sets.append([mat_vec(M, p) for p in positions])

                gpos_diorama = None
                if diorama_strips and mat_name.lower() == 'pasted__trunk':
                    gpos_diorama = [mat_vec(nm_list[0], p) for p in positions]

                surviving_idx = []
                for t in range(0, len(indices), 3):
                    a, b, c = indices[t], indices[t+1], indices[t+2]

                    if gpos_diorama is not None:
                        gx = (gpos_diorama[a][0] + gpos_diorama[b][0] + gpos_diorama[c][0]) / 3.0
                        gy = (gpos_diorama[a][1] + gpos_diorama[b][1] + gpos_diorama[c][1]) / 3.0
                        gz = (gpos_diorama[a][2] + gpos_diorama[b][2] + gpos_diorama[c][2]) / 3.0
                        is_pine = gx > 7.8 or math.hypot(gx - 6.0, gz - 8.1) < 1.6 or gy > 10.8
                        is_shrine_fence = 2.1 <= gx <= 4.5 and gz <= -7.38 and gy >= 8.85
                        if is_pine or is_shrine_fence:
                            continue

                    if frustum_cull and world_pos_sets:
                        in_any = False
                        for wp in world_pos_sets:
                            if tri_intersects_frustum(wp[a], wp[b], wp[c]):
                                in_any = True
                                break
                        if not in_any:
                            continue

                    surviving_idx.extend((a, b, c))

                if not surviving_idx:
                    continue

                kept_tris += len(surviving_idx) // 3
                if mat_idx is not None:
                    used_mat_indices.add(mat_idx)

                remap = {}
                used_old_verts = []
                remapped_idx = []
                for v in surviving_idx:
                    nv = remap.get(v)
                    if nv is None:
                        nv = len(used_old_verts)
                        remap[v] = nv
                        used_old_verts.append(v)
                    remapped_idx.append(nv)

                new_attrs = {}
                for attr_name, old_acc_idx in prim['attributes'].items():
                    old_acc = gltf['accessors'][old_acc_idx]
                    old_vals = read_accessor(gltf, buf, old_acc_idx)
                    compact_vals = [old_vals[v] for v in used_old_verts]
                    new_attrs[attr_name] = append_accessor(
                        compact_vals,
                        old_acc['componentType'],
                        old_acc['type'],
                        target=34962,
                        compute_minmax=(attr_name == 'POSITION'),
                        normalized=bool(old_acc.get('normalized', False)),
                    )

                idx_comp = 5123 if len(used_old_verts) < 65536 else 5125
                new_idx_acc = append_accessor(remapped_idx, idx_comp, 'SCALAR', target=34963)
                new_prim = {'attributes': new_attrs, 'indices': new_idx_acc}
                if mat_idx is not None:
                    new_prim['material'] = mat_idx
                new_prims.append(new_prim)

            new_meshes.append({'name': mesh.get('name', f'mesh_{m_idx}'), 'primitives': new_prims})

        mat_remap = {}
        new_materials = []
        used_tex_indices = set()
        color_tex_indices = set()

        COLOR_TEX_KEYS = {'baseColorTexture', 'emissiveTexture', 'specularColorTexture'}
        DATA_TEX_KEYS = {'metallicRoughnessTexture', 'normalTexture', 'occlusionTexture', 'specularTexture'}
        ALL_TEX_KEYS = COLOR_TEX_KEYS | DATA_TEX_KEYS

        def rewrite_tex_refs(obj, tex_remap=None):
            if isinstance(obj, dict):
                for k, v in obj.items():
                    if k in ALL_TEX_KEYS and isinstance(v, dict) and 'index' in v:
                        if tex_remap is None:
                            used_tex_indices.add(v['index'])
                            if k in COLOR_TEX_KEYS:
                                color_tex_indices.add(v['index'])
                        else:
                            v['index'] = tex_remap[v['index']]
                    else:
                        rewrite_tex_refs(v, tex_remap)
            elif isinstance(obj, list):
                for x in obj:
                    rewrite_tex_refs(x, tex_remap)

        for old_mi in sorted(used_mat_indices):
            mat_remap[old_mi] = len(new_materials)
            m_copy = json.loads(json.dumps(materials[old_mi]))
            rewrite_tex_refs(m_copy, None)
            new_materials.append(m_copy)

        for m in new_meshes:
            for p in m['primitives']:
                if 'material' in p:
                    p['material'] = mat_remap[p['material']]

        old_textures = gltf.get('textures', [])
        old_images = gltf.get('images', [])
        old_bvs = gltf.get('bufferViews', [])

        used_img_indices = set()
        color_img_indices = set()
        for ti in used_tex_indices:
            src = old_textures[ti].get('source')
            if src is not None:
                used_img_indices.add(src)
                if ti in color_tex_indices:
                    color_img_indices.add(src)

        img_remap = {}
        new_images = []
        new_img_bytes = 0
        for old_ii in sorted(used_img_indices):
            im = old_images[old_ii]
            bv = old_bvs[im['bufferView']]
            off = bv.get('byteOffset', 0)
            raw_img = buf[off:off+bv['byteLength']]

            pil_im = Image.open(io.BytesIO(raw_img))
            has_alpha = pil_im.mode in ('RGBA', 'LA') or (pil_im.mode == 'P' and 'transparency' in pil_im.info)
            pil_im = pil_im.convert('RGBA' if has_alpha else 'RGB')
            w, h = pil_im.size
            cap = max_color_tex if old_ii in color_img_indices else max_data_tex
            if max(w, h) > cap:
                scale = cap / float(max(w, h))
                nw = max(1, int(round(w * scale)))
                nh = max(1, int(round(h * scale)))
                pil_im = pil_im.resize((nw, nh), Image.Resampling.LANCZOS)

            out_bio = io.BytesIO()
            pil_im.save(out_bio, format='WEBP', quality=webp_quality, method=6)
            webp_bytes = out_bio.getvalue()
            new_img_bytes += len(webp_bytes)

            bv_idx = append_bv(webp_bytes)
            img_remap[old_ii] = len(new_images)
            new_img_entry = {'bufferView': bv_idx, 'mimeType': 'image/webp'}
            if 'name' in im:
                new_img_entry['name'] = im['name']
            new_images.append(new_img_entry)

        tex_remap = {}
        new_textures = []
        for old_ti in sorted(used_tex_indices):
            tex = json.loads(json.dumps(old_textures[old_ti]))
            src = tex.pop('source', None)
            if src is not None:
                mapped_img = img_remap[src]
                tex.setdefault('extensions', {})['EXT_texture_webp'] = {'source': mapped_img}
            tex_remap[old_ti] = len(new_textures)
            new_textures.append(tex)

        for m in new_materials:
            rewrite_tex_refs(m, tex_remap)

        new_nodes = json.loads(json.dumps(nodes))
        for n in new_nodes:
            if 'mesh' in n and not new_meshes[n['mesh']]['primitives']:
                del n['mesh']

        out_gltf = {
            'asset': gltf.get('asset', {'version': '2.0'}),
            'scene': gltf.get('scene', 0),
            'scenes': gltf.get('scenes', [{'nodes': [0]}]),
            'nodes': new_nodes,
            'meshes': new_meshes,
            'materials': new_materials,
            'accessors': new_accs,
            'bufferViews': new_bvs,
            'buffers': [{'byteLength': len(new_bin)}],
        }
        if gltf.get('samplers'):
            out_gltf['samplers'] = gltf['samplers']
        if new_textures:
            out_gltf['textures'] = new_textures
        if new_images:
            out_gltf['images'] = new_images

        exts_used = set(gltf.get('extensionsUsed', []))
        exts_req = set(gltf.get('extensionsRequired', []))
        if new_images:
            exts_used.add('EXT_texture_webp')
            exts_req.add('EXT_texture_webp')
        if exts_used:
            out_gltf['extensionsUsed'] = sorted(exts_used)
        if exts_req:
            out_gltf['extensionsRequired'] = sorted(exts_req)

        write_glb(out_path, out_gltf, new_bin)

        out_mb = os.path.getsize(out_path) / (1024*1024)
        pct = (1.0 - out_mb / orig_size_mb) * 100.0
        print(f"{os.path.basename(in_path):30s}: {orig_size_mb:5.2f} MB -> {out_mb:5.2f} MB (-{pct:4.1f}%) | tris {orig_tris_total:5d} -> {kept_tris:5d} | imgs {orig_img_count:2d} -> {len(new_images):2d} ({new_img_bytes/1024:.0f} KB)")
    finally:
        if temp_decimated and os.path.exists(temp_decimated):
            os.unlink(temp_decimated)

if __name__ == '__main__':
    diorama_M = babylon_node_col(6, -4.6028, 0.0323, 0, 55.48, -74, 10.46)
    shrine_M = babylon_node_col(20, 2.9758, -0.0262, 0.0349, -4.87, -19.2, 40.08)
    ship_M = babylon_node_col(1.45, -1.8417, 0, 0, 400.97, -165, 261.74)
    mtn1_M = babylon_node_col(0.52, -3.2805, 0, 0, 1184.61, -189.5, 466.34)
    mtn2_M = babylon_node_col(0.60, -5.7805, 0, 0, -138.71, -189.5, 494.21)

    optimize_glb(
        os.path.join(ASSETS_DIR, 'diorama-forest-overlook.glb'),
        os.path.join(ASSETS_DIR, 'diorama-forest-overlook-opt.glb'),
        root_mats=[diorama_M],
        frustum_cull=True,
        diorama_strips=True,
        max_color_tex=1024,
        max_data_tex=512,
        webp_quality=80,
    )
    optimize_glb(
        os.path.join(ASSETS_DIR, 'asian-small-shrine.glb'),
        os.path.join(ASSETS_DIR, 'asian-small-shrine-opt.glb'),
        root_mats=[shrine_M],
        frustum_cull=True,
        diorama_strips=False,
        max_color_tex=1024,
        max_data_tex=512,
        webp_quality=80,
    )
    optimize_glb(
        os.path.join(ASSETS_DIR, 'uss-obrien-dd975.glb'),
        os.path.join(ASSETS_DIR, 'uss-obrien-dd975-opt.glb'),
        root_mats=[ship_M],
        frustum_cull=True,
        diorama_strips=False,
        max_color_tex=512,
        max_data_tex=512,
        webp_quality=80,
        blender_decimate_ratio=0.28,
    )
    optimize_glb(
        os.path.join(ASSETS_DIR, 'menu-distant-mountain.glb'),
        os.path.join(ASSETS_DIR, 'menu-distant-mountain-opt.glb'),
        root_mats=[mtn1_M, mtn2_M],
        frustum_cull=False,
        diorama_strips=False,
        max_color_tex=512,
        max_data_tex=512,
        webp_quality=80,
    )
