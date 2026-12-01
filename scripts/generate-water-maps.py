#!/usr/bin/env python3
"""Gera config/water-maps.v1.json: as versões de água do mapa (6 modelos, 3 versões cada).

Os mapas do jogo vêm do arquivo gerado; este script só precisa rodar quando um desenho mudar.
Requer numpy e scipy. Uso: python3 scripts/generate-water-maps.py
"""
import json, math
from pathlib import Path
import numpy as np
from scipy import ndimage
W=200
ROOT=Path(__file__).resolve().parent.parent
base=json.loads((ROOT/'config/map-test-01.json').read_text(encoding='utf-8'))
yy,xx=np.mgrid[0:W,0:W].astype(float)

def noise(seed,scale):
    rng=np.random.default_rng(seed); g=rng.uniform(-1,1,(W//scale+3,W//scale+3))
    return ndimage.map_coordinates(g,[yy/scale,xx/scale],order=3,mode='reflect')

def body(seed, ellipses=(), lines=(), amp=4.0):
    X=xx+amp*noise(seed,16)+1.2*noise(seed+1,6); Y=yy+amp*noise(seed+2,16)+1.2*noise(seed+3,6)
    m=np.zeros((W,W),bool)
    for cx,cy,rx,ry,ang in ellipses:
        a=math.radians(ang); dx,dy=X-cx,Y-cy
        u=dx*math.cos(a)+dy*math.sin(a); v=-dx*math.sin(a)+dy*math.cos(a)
        m|=(u/rx)**2+(v/ry)**2<=1
    for pts in lines:   # (x, y, raio)
        for (x1,y1,r1),(x2,y2,r2) in zip(pts,pts[1:]):
            dx,dy=x2-x1,y2-y1; t=np.clip(((X-x1)*dx+(Y-y1)*dy)/(dx*dx+dy*dy),0,1)
            m|=np.hypot(X-x1-t*dx,Y-y1-t*dy)<=r1+(r2-r1)*t
    return m

def river(seed, pts, gaps):
    """pts: (x,y,raio); gaps: (fração do comprimento, largura da passagem)."""
    full=body(seed, lines=[pts], amp=3.0)
    seg=[math.dist(a[:2],b[:2]) for a,b in zip(pts,pts[1:])]; L=sum(seg)
    best=np.full((W,W),1e9); arc=np.zeros((W,W)); nx_=np.zeros((W,W)); done=0
    for (a,b),l in zip(zip(pts,pts[1:]),seg):
        dx,dy=b[0]-a[0],b[1]-a[1]; t=np.clip(((xx-a[0])*dx+(yy-a[1])*dy)/(l*l),0,1)
        d=np.hypot(xx-a[0]-t*dx,yy-a[1]-t*dy); k=d<best
        best[k]=d[k]; arc[k]=(done+t*l)[k]; done+=l
    cuts=[(f*L,w) for f,w in gaps]
    water=full.copy()
    for s,w in cuts: water&=~(np.abs(arc-s)<w/2)
    parts=[]; prev=-1
    for s,w in cuts+[(L+99,0)]:
        parts.append(water&(arc>prev)&(arc<s)); prev=s
    return parts

def gap(a,b):
    """menor distância (em células de terra) entre dois corpos d'água, ou entre água e borda."""
    if isinstance(b,str):
        ys,xs=np.nonzero(a)
        d={'N':ys,'S':W-1-ys,'W':xs,'E':W-1-xs}[b]; i=int(np.argmin(d)); x,y=xs[i],ys[i]
        end={'N':(x,0),'S':(x,W-1),'W':(0,y),'E':(W-1,y)}[b]
        return int(d[i]),((x,y),end)
    dist,ind=ndimage.distance_transform_edt(~a,return_indices=True)
    ys,xs=np.nonzero(b); i=int(np.argmin(dist[ys,xs])); y,x=ys[i],xs[i]
    return int(round(dist[y,x]))-1,((x,y),(ind[1][y,x],ind[0][y,x]))

def relocate(mask, marks):
    patches=[dict(p) for p in base['terrainPatches'] if p['terrain'] not in ('water','mine')]
    keep=np.zeros((W,W),bool)
    for (x1,y1),(x2,y2) in marks:
        w=math.dist((x1,y1),(x2,y2)); cx,cy=(x1+x2)/2,(y1+y2)/2
        keep|=np.hypot(xx-cx,yy-cy)<=w/2+5
    rects=lambda p:(slice(p['y'],p['y']+p['height']),slice(p['x'],p['x']+p['width']))
    wetp=[p for p in patches if mask[rects(p)].mean()>0.12 or (p['terrain']=='mountain' and keep[rects(p)].mean()>0.25)]
    used=np.zeros((W,W),bool)
    for p in patches:
        if p not in wetp: used[rects(p)]=True
    near=ndimage.binary_dilation(mask,iterations=3)
    moved=lost=0
    def spot(p,gap_,wd,hd):
        best=None
        for y in range(2,W-hd-2,2):
            for x in range(2,W-wd-2,2):
                r=(slice(y,y+hd),slice(x,x+wd))
                if near[r].any() or keep[r].any() or used[slice(max(0,y-gap_),y+hd+gap_),slice(max(0,x-gap_),x+wd+gap_)].any(): continue
                d=(x-p['x'])**2+(y-p['y'])**2
                if best is None or d<best[0]: best=(d,x,y,wd,hd)
        return best
    def coarse(p):
        best=None
        for y in range(2,W-p['height']-2,3):
            for x in range(12,W-p['width']-12,3):
                r=(slice(y,y+p['height']),slice(x,x+p['width']))
                if near[r].any() or keep[r].any() or used[slice(max(0,y-3),y+p['height']+3),slice(max(0,x-3),x+p['width']+3)].any(): continue
                d=(x-p['x'])**2+(y-p['y'])**2
                if best is None or d<best[0]: best=(d,x,y,p['width'],p['height'])
        return best
    waiting=[]
    # primeiro a posição normal de cada mancha; só depois as que não couberam
    for p in sorted(wetp,key=lambda p:p['terrain']!='mountain'):
        best=coarse(p)
        if best is None: waiting.append(p); continue
        p['x'],p['y']=best[1],best[2]; used[rects(p)]=True; moved+=1
    for p in waiting:
        for gap_,scale_ in ((3,1),(1,1),(1,0.85),(1,0.7),(0,0.7),(0,0.55)):
            best=spot(p,gap_,round(p['width']*scale_),round(p['height']*scale_))
            if best: break
        if best is None: patches.remove(p); lost+=1; continue
        _,p['x'],p['y'],p['width'],p['height']=best; used[rects(p)]=True; moved+=1
    return patches,moved,lost

def disk(r):
    y,x=np.mgrid[-r:r+1,-r:r+1]; return x*x+y*y<=r*r+r*0.5
def smooth(m,r=3):
    """arredonda cantos e remove pontas soltas, sem encolher o mar nas bordas do mapa."""
    p=np.pad(m,16,mode='edge'); p=ndimage.binary_closing(ndimage.binary_opening(p,disk(r)),disk(r))
    return p[16:-16,16:-16]
def coast(seed,m,amp=1.6,scale=9):
    """baías e cabos pequenos, para a margem não parecer um desenho geométrico."""
    inside=ndimage.distance_transform_edt(np.pad(m,16,mode='edge'))[16:-16,16:-16]
    out=ndimage.distance_transform_edt(~np.pad(m,16,mode='edge'))[16:-16,16:-16]
    return smooth((inside-out+amp*noise(seed,scale))>0,2)

models=[]
def add(key,title,bodies,passages):
    mask=np.zeros((W,W),bool)
    for b in bodies: mask|=b
    marks=[]
    for a,b in passages:
        w,ends=gap(bodies[a], b if isinstance(b,str) else bodies[b]); marks.append((w,[[int(v) for v in e] for e in ends]))
    patches,moved,lost=relocate(mask,[m[1] for m in marks])
    models.append(dict(key=key,title=title,mask=''.join('1' if v else '0' for v in mask.ravel()),patches=patches,
        marks=marks,moved=moved,lost=lost))

LR=np.fliplr; UD=np.flipud
# 1 e 2: golfos. As versões leste são o espelho das versões oeste.
def gulf(seed, ellipses, line): return coast(seed+900, body(seed, ellipses=ellipses, lines=[line]))
s1=gulf(5,[(101,196,50,40,0),(99,150,34,52,0)],[(100,150,28),(104,74,20)])
s2=gulf(6,[(86,200,38,34,0),(83,152,24,46,0)],[(83,150,22),(88,104,18),(78,66,15)])
n1=UD(gulf(31,[(101,196,50,40,0),(99,150,34,52,0)],[(100,150,28),(104,80,20)]))
n2=UD(gulf(33,[(86,196,38,26,0),(84,152,17,48,0)],[(84,160,17),(86,112,15),(83,90,29)]))
add('1A','1A  Golfo Sul · central',[s1],[(0,'N')])
add('1B','1B  Golfo Sul · oeste',[s2],[(0,'N')])
add('1C','1C  Golfo Sul · leste',[LR(s2)],[(0,'N')])
add('2A','2A  Golfo Norte · central',[n1],[(0,'S')])
add('2B','2B  Golfo Norte · oeste',[n2],[(0,'S')])
add('2C','2C  Golfo Norte · leste',[LR(n2)],[(0,'S')])
# 3: golfo diagonal
d1=coast(941,body(41,ellipses=[(112,200,40,30,0)],lines=[[(116,196,28),(108,150,26),(88,108,21),(68,74,15)]]))
d3=UD(coast(951,body(43,ellipses=[(120,200,34,28,0)],lines=[[(124,196,24),(126,160,20),(108,128,24),(80,108,19),(64,80,13)]])))
add('3A','3A  Diagonal · do sudeste',[d1],[(0,'W'),(0,'N')])
add('3B','3B  Diagonal · do sudoeste',[LR(d1)],[(0,'E'),(0,'N')])
add('3C','3C  Diagonal · do nordeste',[d3],[(0,'W'),(0,'S')])
# 4: dois mares, com larguras acertadas por ajuste
def seas(seed, nx_, sx_, rxn, rxs, ang, want):
    top,bn,ts,bot=want[0],88,112,199-want[2]
    for _ in range(40):
        a=coast(seed+900,body(seed,ellipses=[(nx_,(top+bn)/2,rxn,(bn-top)/2,ang)]))
        b=coast(seed+910,body(seed+10,ellipses=[(sx_,(ts+bot)/2,rxs,(bot-ts)/2,ang)]))
        got=[gap(a,'N')[0],gap(a,b)[0],gap(b,'S')[0]]; e=[g-w for g,w in zip(got,want)]
        if all(abs(v)<=1 for v in e): break
        s=lambda v:(v>0)-(v<0)
        if abs(e[0])>1: top-=s(e[0])
        if abs(e[2])>1: bot+=s(e[2])
        if abs(e[1])>1: bn+=s(e[1]); ts-=s(e[1])
    return [a,b]
add('4A','4A  Dois Mares · alinhados',seas(81,99,101,49,43,0,[23,17,15]),[(0,'N'),(0,1),(1,'S')])
add('4B','4B  Dois Mares · norte a oeste',seas(83,85,115,45,45,18,[15,25,15]),[(0,'N'),(0,1),(1,'S')])
add('4C','4C  Dois Mares · norte a leste',seas(85,115,85,45,45,-18,[14,19,24]),[(0,'N'),(0,1),(1,'S')])
# 5: mares nos cantos
def corners(lake):
    a=coast(1001,body(101,ellipses=[(62,2,52,50,25)])); b=coast(1011,body(111,ellipses=[(138,197,52,50,25)]))
    return [a,b,coast(1021,body(121,ellipses=[lake]))]
c1=corners((101,100,17,36,38))
add('5A','5A  Cantos · noroeste e sudeste',c1,[(0,2),(1,2)])
add('5B','5B  Cantos · nordeste e sudoeste',[LR(x) for x in c1],[(0,2),(1,2)])
add('5C','5C  Cantos · lago maior',corners((100,100,23,43,38)),[(0,2),(1,2)])
# 6: rios
pts=[(52,205,12),(72,166,10),(92,128,11),(98,100,10),(112,70,11),(132,36,10),(148,-5,12)]
def crossings(seed,pts,fr,want):
    cut=list(want)
    for _ in range(40):
        parts=[smooth(p,7) for p in river(seed,pts,list(zip(fr,cut)))]
        got=[gap(parts[i],parts[i+1])[0] for i in range(len(want))]
        if all(abs(g-w)<=1 for g,w in zip(got,want)): break
        cut=[max(2,c+(1 if g<w-1 else -1 if g>w+1 else 0)) for c,g,w in zip(cut,got,want)]
    return [coast(1100+seed+i,p,1.0,7) for i,p in enumerate(parts)]
chain=lambda n:[(i,i+1) for i in range(n)]
add('6A','6A  Rio · sudoeste a nordeste',crossings(131,pts,[0.18,0.50,0.81],[12,27,16]),chain(3))
add('6B','6B  Rio · sudeste a noroeste',[LR(p) for p in crossings(151,pts,[0.20,0.47,0.80],[27,17,12])],chain(3))
add('6C','6C  Rio · quatro passagens',crossings(161,pts,[0.14,0.38,0.63,0.86],[12,18,26,12]),chain(4))
for m in models:
    if m['key'][0]=='3': m['marks']=[min(m['marks'],key=lambda x:x[0])]
def runs(row):
    out,x=[],0
    while x<W:
        if row[x]=='1':
            start=x
            while x<W and row[x]=='1': x+=1
            out.append(f'{start}-{x-1}')
        else: x+=1
    return ','.join(out)
variants=[]
for m in models:
    assert m['lost']==0, (m['key'],'perdeu terreno')
    variants.append({'id':m['key'],'name':' '.join(m['title'].split()[1:]),
        'passages':[{'width':w,'from':a,'to':b} for w,(a,b) in m['marks']],
        'water':[runs(m['mask'][y*W:(y+1)*W]) for y in range(W)],
        'terrain':m['patches']})
lines=['{','  "version": 1,','  "variants": [']
lines.append(',\n'.join('    '+json.dumps(v,ensure_ascii=False,separators=(',',':'),default=int) for v in variants))
lines+=['  ]','}','']
(ROOT/'config/water-maps.v1.json').write_text('\n'.join(lines),encoding='utf-8')
for v,m in zip(variants,models):
    print(v['id'],v['name'],[p['width'] for p in v['passages']],'movidas',m['moved'])
if '--dump' in __import__('sys').argv: json.dump(models,open('/tmp/models.json','w'),default=int)
