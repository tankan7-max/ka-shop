import struct, sys, json, io, os
import numpy as np
from PIL import Image
src, out, TEX = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 512
d = open(src, 'rb').read(); o = 0
def rd(fmt):
    global o
    v = struct.unpack_from('<' + fmt, d, o); o += struct.calcsize('<' + fmt); return v
assert d[:4] == b'PMX '; o = 4
ver, = rd('f'); n, = rd('B'); g = list(rd('B' * n))
enc, addl, vs, ts, ms, bs = g[0], g[1], g[2], g[3], g[4], g[5]
def text():
    global o
    l, = rd('i'); b = d[o:o + l]; o += l
    return b.decode('utf-16le' if enc == 0 else 'utf-8', 'replace')
for _ in range(4): text()
def idx(size, signed=True):
    global o
    f = {1: 'b', 2: 'h', 4: 'i'}[size] if signed else {1: 'B', 2: 'H', 4: 'i'}[size]
    v, = rd(f); return v
nv, = rd('i'); J = np.zeros((nv, 4), '<u2'); W = np.zeros((nv, 4), 'f4'); P = np.zeros((nv, 3), 'f4'); N = np.zeros((nv, 3), 'f4'); UV = np.zeros((nv, 2), 'f4')
for i in range(nv):
    P[i] = rd('fff'); N[i] = rd('fff'); UV[i] = rd('ff'); o += 16 * addl
    w, = rd('B')
    if w == 0: J[i, 0] = idx(bs); W[i, 0] = 1
    elif w in (1, 3):
        a = idx(bs); b = idx(bs); f, = rd('f'); J[i, :2] = [max(a, 0), max(b, 0)]; W[i, :2] = [f, 1 - f]
        if w == 3: o += 36
    else:
        bi = [idx(bs) for _ in range(4)]; bw = rd('ffff'); J[i] = [max(x, 0) for x in bi]; W[i] = bw
    o += 4
nf, = rd('i'); dt = {1: 'u1', 2: '<u2', 4: '<i4'}[vs]
F = np.frombuffer(d, dt, nf, o).astype('u4'); o += nf * vs
nt, = rd('i'); texs = [text().replace('\\', '/') for _ in range(nt)]
nm, = rd('i'); mats = []
for _ in range(nm):
    text(); text(); dif = rd('ffff'); rd('fff'); rd('f'); rd('fff'); flags, = rd('B'); rd('ffff'); rd('f')
    t = idx(ts); idx(ts); rd('B'); sh, = rd('B')
    if sh == 0: idx(ts)
    else: rd('B')
    text(); cnt, = rd('i'); mats.append((dif, flags, t, cnt))
nb, = rd('i'); bones = []
for _ in range(nb):
    nm_ = text(); text(); pos = rd('fff'); par = idx(bs); rd('i'); fl, = rd('H')
    if fl & 1: idx(bs)
    else: rd('fff')
    if fl & 0x300: idx(bs); rd('f')
    if fl & 0x400: rd('fff')
    if fl & 0x800: rd('ffffff')
    if fl & 0x2000: rd('i')
    if fl & 0x20:
        idx(bs); rd('i'); rd('f'); lc, = rd('i')
        for _ in range(lc):
            idx(bs); lim, = rd('B')
            if lim: rd('ffffff')
    bones.append((nm_, np.array(pos, 'f4'), par))
print('bones', nb)
print('verts', nv, 'tris', nf // 3, 'mats', nm, 'tex', nt, 'ver', ver)
# MMD front is -Z; glTF front is +Z -> mirror Z, flip winding
SC = 0.08; P *= SC; P[:, 2] *= -1; N[:, 2] *= -1
base = os.path.dirname(src)
def load_tex(name):
    for cand in (name, name.lower()):
        p = os.path.join(base, cand)
        if os.path.exists(p):
            im = Image.open(p); im.load(); return im
    # case-insensitive fallback
    for f in os.listdir(base):
        if f.lower() == name.lower(): im = Image.open(os.path.join(base, f)); im.load(); return im
    return None
blob = bytearray(); views = []; accs = []; images = []; textures = []; gmats = []; prims = []
def add(data, target=None):
    while len(blob) % 4: blob.append(0)
    s = len(blob); blob.extend(data); v = {'buffer': 0, 'byteOffset': s, 'byteLength': len(data)}
    if target: v['target'] = target
    views.append(v); return len(views) - 1
def acc(arr, ctype, typ, target=None, minmax=False):
    a = {'bufferView': add(arr.tobytes(), target), 'componentType': ctype, 'count': int(len(arr)), 'type': typ}
    if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    accs.append(a); return len(accs) - 1
tex_cache = {}
def tex_index(ti):
    if ti < 0 or ti >= len(texs): return None, False
    if ti in tex_cache: return tex_cache[ti]
    im = load_tex(texs[ti]); r = (None, False)
    if im is not None:
        im = im.convert('RGBA'); k = min(1, TEX / max(im.size)); 
        if k < 1: im = im.resize((max(1, int(im.width * k)), max(1, int(im.height * k))), Image.LANCZOS)
        a = np.array(im)[:, :, 3]; has_alpha = bool((a < 250).any()); b = io.BytesIO()
        if has_alpha: im.save(b, 'PNG', optimize=True); mt = 'image/png'
        else: im.convert('RGB').save(b, 'JPEG', quality=85); mt = 'image/jpeg'
        images.append({'bufferView': add(b.getvalue()), 'mimeType': mt}); textures.append({'source': len(images) - 1, 'sampler': 0}); r = (len(textures) - 1, has_alpha)
    tex_cache[ti] = r; return r
sw = W.sum(1, keepdims=True); sw[sw == 0] = 1; W /= sw
ja = acc(J, 5123, 'VEC4', 34962); wa = acc(W.astype('f4'), 5126, 'VEC4', 34962)
pa = acc(P, 5126, 'VEC3', 34962, True); na = acc(N, 5126, 'VEC3', 34962); ua = acc(UV, 5126, 'VEC2', 34962)
off = 0; kept = 0
for dif, flags, t, cnt in mats:
    tri = F[off:off + cnt].reshape(-1, 3)[:, ::-1].reshape(-1); off += cnt
    if dif[3] <= 0.01 or cnt == 0: continue
    ti, has_alpha = tex_index(t)
    m = {'pbrMetallicRoughness': {'baseColorFactor': [dif[0], dif[1], dif[2], 1.0], 'metallicFactor': 0.0, 'roughnessFactor': 0.9}, 'doubleSided': bool(flags & 1)}
    if ti is not None:
        m['pbrMetallicRoughness']['baseColorTexture'] = {'index': ti}; m['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, 1]
        if has_alpha: m['alphaMode'] = 'MASK'; m['alphaCutoff'] = 0.5
    gmats.append(m)
    prims.append({'attributes': {'POSITION': pa, 'NORMAL': na, 'TEXCOORD_0': ua, 'JOINTS_0': ja, 'WEIGHTS_0': wa}, 'indices': acc(tri.astype('u4'), 5125, 'SCALAR', 34963), 'material': len(gmats) - 1}); kept += 1
print('primitives kept', kept)
bp = np.array([b[1] * SC for b in bones], 'f4'); bp[:, 2] *= -1
nodes = [{'mesh': 0, 'skin': 0, 'name': 'model'}, {'name': 'rig', 'children': []}]
kids = {}
for i, (nm_, _, par) in enumerate(bones):
    nodes.append({'name': nm_, 'translation': (bp[i] - (bp[par] if par >= 0 else 0)).astype(float).tolist()})
for i, (_, _, par) in enumerate(bones):
    if par >= 0: nodes[2 + par].setdefault('children', []).append(2 + i)
    else: nodes[1]['children'].append(2 + i)
ibm = np.zeros((nb, 16), 'f4')
for i in range(nb):
    m_ = np.eye(4, dtype='f4'); m_[:3, 3] = -bp[i]; ibm[i] = m_.T.reshape(-1)   # column-major
ia = acc(ibm.reshape(nb, 16), 5126, 'MAT4')
gl = {'asset': {'version': '2.0', 'generator': 'pmx2glb (static bind pose)'}, 'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': nodes, 'skins': [{'inverseBindMatrices': ia, 'joints': list(range(2, 2 + nb)), 'skeleton': 1}],
      'meshes': [{'primitives': prims}], 'materials': gmats, 'textures': textures, 'images': images, 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
      'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
js = json.dumps(gl, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
while len(blob) % 4: blob.append(0)
glb = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(blob)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(blob)) + b'BIN\0' + bytes(blob)
open(out, 'wb').write(glb); print(out, round(len(glb) / 1048576, 2), 'MB')
