"""Builds public/pkt/*.json, the device templates the in-browser .pkt export fills in.

Run by hand when the templates need rebuilding:
    pip install pktlib==0.3.0
    python scripts/gen-pkt-data.py catalog.json public/pkt

pktlib (https://github.com/conor-sometimes/pktlib, MIT) ships XML for a blank Packet Tracer
workspace and for each device model. This script turns those into token templates
(@@NAME@@, @@MAC0@@, ...) that src/exports/pkt/build.ts fills in with plain string work.
catalog.json is the app's CATALOG (id, ptName, ports, serial) dumped as JSON.
"""
import base64, gzip, json, re, sys, xml.etree.ElementTree as ET
import pktlib
from pktlib import _model as pm
from pktlib._ports import CABLE_TYPES

catalog = json.load(open(sys.argv[1]))
out = sys.argv[2]

CAT2KEY = {'819IOX': '819HG-4G-IOX', '1240': 'CGR1240', 'PT-Router': 'Router-PT',
           'PT-Switch': 'Switch-PT', 'PT-Bridge': 'Bridge-PT',
           'AccessPoint-PT': 'AccessPoint-PT', 'AP-PT-A': 'AccessPoint-PT-A', 'AP-PT-AC': 'AccessPoint-PT-AC',
           'AP-PT-N': 'AccessPoint-PT-N'}
STAND_IN = {'IR1101': '2911', 'IR8340': '2911', 'PT8200': '2911', 'IE-3400': '2960-24TT', 'IE-9320': '2960-24TT',
            'ISA3000': '5506-X',
            'PT-Empty-R': '2911', 'PT-Empty-S': '2960-24TT'}
SERIAL_OK = ('2911', '1941', '2901', 'ISR4321', 'ISR4331', '1841', '2811', '2620XM', '2621XM')
keys = {}  # data key -> (pktlib model, serial module or None, power adapter)
mapping = {}
for m in catalog:
    cid = m['id']
    base = CAT2KEY.get(cid, STAND_IN.get(cid, cid))
    if cid == '7960':
        keys['7960+PWR'] = (base, None, True)
        mapping[cid] = {'key': '7960+PWR', 'standIn': False}
        continue
    keys.setdefault(base, (base, None, False))
    entry = {'key': base, 'standIn': cid in STAND_IN}
    if m.get('serial') and cid in SERIAL_OK:
        sk = base + '+serial'
        keys[sk] = (base, m['serial'], False)
        entry['serialKey'] = sk
    mapping[cid] = entry

MAC_RE = re.compile(r'[0-9A-Fa-f]{4}\.[0-9A-Fa-f]{4}\.[0-9A-Fa-f]{4}')


def tokenise(key, spec):
    base, serial, pwr = spec
    net = pktlib.new(seed=7)
    d = net.add_device('ZZNAME', base, at=(7777771, 8888881), unverified=True)
    if pwr:
        d.add_module('IP_PHONE_POWER_ADAPTER')
    if serial:
        for _ in serial['slots']:
            d.add_module(serial['module'])
        names = list(d.ports)
        miss = [p for p in serial['ports'] if p not in names]
        if miss:
            print('WARN', key, 'serial ports missing', miss, 'have', [n for n in names if n.startswith('Serial')])
    eng = d.engine
    ios = d.has_ios
    run = d.running_config if ios else []
    ports = [{'n': n, 't': p.type, 's': bool(pm._switch_like(p)), 'c': p.type in CABLE_TYPES} for n, p in d.ports.items()]
    for tag, tok in (('RUNNINGCONFIG', '@@RUN@@'), ('STARTUPCONFIG', '@@START@@')):
        el = eng.find(tag)
        if el is not None:
            for c in list(el):
                el.remove(c)
            el.text = tok
    for f in eng.iter('FILE'):
        cfg = f.find('FILE_CONTENT/CONFIG')
        if f.findtext('NAME') == 'config.text' and cfg is not None:
            for c in list(cfg):
                cfg.remove(c)
            cfg.text = '@@CFG@@'
    vl = eng.find('VLANS')
    vlans = []
    if vl is not None:
        vlans = [ET.tostring(v, encoding='unicode') for v in vl.findall('VLAN')]
        for c in list(vl):
            vl.remove(c)
        vl.text = '@@VLANS@@'
    has_ip = False
    if not ios and d.kind not in pm.GUI_ONLY_KINDS:
        typed = [p for p in eng.iter('PORT') if p.find('TYPE') is not None]
        p0 = typed[0] if typed else None
        if p0 is not None and p0.find('IP') is not None and p0.find('SUBNET') is not None:
            has_ip = True
            for tag, tok in (('IP', '@@IP@@'), ('SUBNET', '@@MASK@@'), ('PORT_GATEWAY', '@@PGW@@'), ('PORT_DHCP_ENABLE', '@@DHCP@@')):
                e = p0.find(tag)
                if e is not None:
                    e.text = tok
            g = eng.find('GATEWAY')
            if g is not None:
                g.text = '@@GW@@'
    s = ET.tostring(d.el, encoding='unicode')
    uuid = d.uuid
    node = ET.tostring(net._physical_node(uuid), encoding='unicode')
    ref = d.ref
    mem = pm._text(d.el, 'WORKSPACE/LOGICAL/MEM_ADDR')
    dva = d.dev_addr
    ser = pm._text(eng, 'SERIALNUMBER')
    macs = []
    for mm in MAC_RE.findall(s):
        if mm.upper() not in macs:
            macs.append(mm.upper())

    def sub(text):
        return text.replace(uuid, '@@UUID@@').replace('ZZNAME', '@@NAME@@')

    s = sub(s)
    node = sub(node)
    s = s.replace(f'<SAVE_REF_ID>{ref}<', '<SAVE_REF_ID>@@REF@@<')
    assert '@@REF@@' in s, key
    s = s.replace(f'<MEM_ADDR>{mem}<', '<MEM_ADDR>@@MEM@@<').replace(f'<DEV_ADDR>{dva}<', '<DEV_ADDR>@@DEV@@<')
    if ser:
        s = s.replace(f'<SERIALNUMBER>{ser}<', '<SERIALNUMBER>@@SERIAL@@<')
    s = s.replace('<X>7777771<', '<X>@@X@@<').replace('<Y>8888881<', '<Y>@@Y@@<')
    for i, mac in enumerate(macs):
        s = s.replace(pm._link_local(mac), f'@@LL{i}@@')
        s = re.sub(re.escape(mac), f'@@MAC{i}@@', s, flags=re.I)
    assert '7777771' not in s and 'ZZNAME' not in s, key
    parent = pm._text(d.el, 'WORKSPACE/PHYSICAL').split(',')[:-1][-1]
    return {'device': s, 'node': node, 'parent': parent, 'run': run, 'vlans': vlans, 'ports': ports,
            'ios': ios, 'kind': d.kind, 'hasIp': has_ip, 'macs': len(macs)}


models = {}
parents = set()
for k, spec in keys.items():
    models[k] = tokenise(k, spec)
    parents.add(models[k]['parent'])

net = pktlib.new(seed=7)
root = net.root
ET.SubElement(net._devices_el, 'ZZDEV')
marks = {}
for i, pu in enumerate(sorted(parents)):
    node = net._physical_node(pu)
    ch = node.find('CHILDREN')
    if ch is None:
        ch = ET.SubElement(node, 'CHILDREN')
    ET.SubElement(ch, f'ZZN{i}')
    marks[f'<ZZN{i} />'] = f'@@NODES:{pu}@@'
base = ET.tostring(root, encoding='unicode')
base = base.replace('<ZZDEV />', '@@DEVICES@@')
for a, b in marks.items():
    base = base.replace(a, b)
assert '<LINKS />' in base
base = base.replace('<LINKS />', '<LINKS>@@LINKS@@</LINKS>')


def pack(obj):
    raw = obj if isinstance(obj, bytes) else json.dumps(obj, separators=(',', ':')).encode()
    return base64.b64encode(gzip.compress(raw, 9, mtime=0)).decode()


json.dump({'base': pack(base.encode()), 'source': 'pktlib 0.3.0 templates'}, open(f'{out}/base.json', 'w'))
chunks, cur, size = [], {}, 0
for k, v in sorted(models.items()):
    p = pack(v)
    if size + len(p) > 60000 and cur:
        chunks.append(cur)
        cur, size = {}, 0
    cur[k] = p
    size += len(p)
if cur:
    chunks.append(cur)
index = {'models': {}, 'catalog': mapping}
for i, c in enumerate(chunks):
    name = f'models-{i + 1}.json'
    json.dump(c, open(f'{out}/{name}', 'w'))
    for k in c:
        index['models'][k] = name
json.dump(index, open(f'{out}/index.json', 'w'), indent=0)
print(len(models), 'models', len(chunks), 'chunks')
