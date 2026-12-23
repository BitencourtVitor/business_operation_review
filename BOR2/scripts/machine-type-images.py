"""Imagem de produto de cada tipo de máquina (MA-10).

  py -I scripts/machine-type-images.py            gera os PNGs em scripts/tmp/machine-type-images/
  py -I scripts/machine-type-images.py --upload   gera e sobe para o R2 em machines/types/<type_id>.png

O mapa tipo -> foto do catálogo da ETS fica em machine-type-images.json, ao lado. Tipo fora do mapa
não tem imagem. Rodar de novo sobrescreve tudo (PNG local e objeto no R2). Foto com
"origem": "machines-bucket" é o ícone antigo do Premium Machines, lido do R2 em
machines/storage/Machine Types/<img> (copiado pelo machines-storage-to-r2.py).

Fundo: a cor da borda da foto. Sai tudo que é parecido com o fundo e está ligado à borda (inclui
sombra e reflexo claros) e os bolsões fechados da cor do fundo (vão entre braços de tesoura, miolo de
treliça). A transparência cresce com a distância da cor ao fundo, com a cor do fundo descontada para
não deixar halo. Produto claro que encosta no fundo (gerador branco) leva "fundo": "duro" no mapa.
Sombra cinza no chão (fotos da Cat) leva "fundo": "sombra": o cinza claro sem cor, ligado ao fundo, sai inteiro.
Foto achada na web leva "origem": "url" e o endereço em "url"; baixa uma vez para scripts/tmp.
  py -I scripts/machine-type-images.py --tipos=<id>,<id> [--upload]   só esses tipos
Tela de arame com fundo levemente sombreado atrás (man basket) leva "fundo": "grade": os bolsões
fechados saem mesmo sem pixel de fundo puro.
"""
import json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "..", "..", "ETS - Upsell Finder", "data", "site", "img")
OUT = os.path.join(HERE, "tmp", "machine-type-images")
MAX = 800
T1, T2 = 24, 70  # até T1: fundo puro; de T1 a T2: borda serrilhada


def grow(seed, allowed):
    """Região de `allowed` ligada a `seed` (vizinhança de 4), por dilatação até estabilizar."""
    reach = seed & allowed
    while True:
        n = reach.copy()
        n[1:] |= reach[:-1]; n[:-1] |= reach[1:]; n[:, 1:] |= reach[:, :-1]; n[:, :-1] |= reach[:, 1:]
        n &= allowed
        if (n == reach).all():
            return reach
        reach = n


def cut(path, duro=False, grade=False, sombra=False):
    im = Image.open(path).convert("RGB")
    im.thumbnail((MAX * 2, MAX * 2))
    px = np.asarray(im).astype(np.float32)
    h, w, _ = px.shape
    border = np.concatenate([px[0], px[-1], px[:, 0], px[:, -1]])
    bg = np.median(border, axis=0)
    d = np.linalg.norm(px - bg, axis=2)

    edge = np.zeros((h, w), bool); edge[0] = edge[-1] = edge[:, 0] = edge[:, -1] = True
    if duro:  # produto claro (gerador branco): só avança a partir de fundo puro, senão come a carcaça
        pure = grow(edge, d < T1)
        out = pure.copy()
        out[1:] |= pure[:-1]; out[:-1] |= pure[1:]; out[:, 1:] |= pure[:, :-1]; out[:, :-1] |= pure[:, 1:]
        out &= d < T2
    else:
        out = grow(edge, d < T2)
    if grade:
        out |= grow(d < T1, d < T2)
    else:
        out |= grow(d < 4, d < (8 if duro else T1))  # bolsões fechados da cor do fundo

    a = np.where(out, np.clip((d - T1) / (T2 - T1), 0, 1), 1.0)
    if sombra:  # cinza claro sem cor encostado no fundo é a sombra do chão: transparente, sem meio-termo
        neutro = (px.max(2) - px.min(2) < 16) & (px.mean(2) > 110)
        a[grow(out, neutro | out)] = 0
    safe = np.maximum(a, 1e-3)[..., None]
    rgb = np.clip((px - bg * (1 - a[..., None])) / safe, 0, 255)
    rgba = np.dstack([rgb, a * 255]).astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    solid = a > 0.5  # recorte pelo que tem corpo: pixel solto de ruído não alarga a caixa
    rows = np.flatnonzero(solid.sum(1) > max(3, w // 200)); cols = np.flatnonzero(solid.sum(0) > max(3, h // 200))
    img = img.crop((cols[0], rows[0], cols[-1] + 1, rows[-1] + 1))
    img.thumbnail((MAX, MAX), Image.LANCZOS)
    return img


def r2():
    import boto3
    env = dict(l.split("=", 1) for l in open(os.path.join(HERE, "..", ".env"), encoding="utf-8").read().splitlines()
               if "=" in l and not l.lstrip().startswith("#"))
    g = lambda k: env[k].strip().strip('"')
    s3 = boto3.client("s3", endpoint_url=g("R2_ENDPOINT"), region_name="auto",
                      aws_access_key_id=g("R2_ACCESS_KEY_ID"), aws_secret_access_key=g("R2_SECRET_ACCESS_KEY"))
    return s3, g("R2_BUCKET_NAME")


def source(m):
    if m.get("origem") == "url":  # foto achada na web: baixada uma vez para scripts/tmp, guardada em "url"
        f = os.path.join(OUT, "src-" + m["img"])
        if not os.path.exists(f):
            import urllib.request
            from urllib.parse import urlsplit
            u = urlsplit(m["url"])
            req = urllib.request.Request(m["url"], headers={  # site de fabricante recusa pedido sem cara de navegador
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
                "Accept": "image/webp,image/png,image/jpeg;q=0.9,*/*;q=0.5", "Referer": f"{u.scheme}://{u.netloc.split('.', 1)[-1]}/"})
            open(f, "wb").write(urllib.request.urlopen(req, timeout=60).read())
        return f
    if m.get("origem") != "machines-bucket":
        return os.path.join(SRC, m["img"])
    f = os.path.join(OUT, "src-" + m["img"])
    if not os.path.exists(f):
        s3, bucket = r2()
        s3.download_file(bucket, f"machines/storage/Machine Types/{m['img']}", f)
    return f


def upload(files):
    s3, bucket = r2()
    for tid, f in files:
        s3.upload_file(f, bucket, f"machines/types/{tid}.png",
                       ExtraArgs={"ContentType": "image/png", "CacheControl": "public, max-age=86400"})
        print("r2", tid)


def main():
    mapa = json.load(open(os.path.join(HERE, "machine-type-images.json"), encoding="utf-8"))
    os.makedirs(OUT, exist_ok=True)
    cache, files = {}, []
    # --tipos id1,id2: só esses (para acrescentar tipo novo sem reprocessar e reenviar os outros)
    so = next((a.split("=", 1)[1].split(",") for a in sys.argv if a.startswith("--tipos=")), None)
    for tid, m in mapa.items():
        if so and tid not in so:
            continue
        if m["img"] not in cache:
            cache[m["img"]] = cut(source(m), m.get("fundo") == "duro", m.get("fundo") == "grade", m.get("fundo") == "sombra")
        f = os.path.join(OUT, f"{tid}.png")
        cache[m["img"]].save(f, optimize=True)
        files.append((tid, f))
        print("ok", tid, m["nome"])
    if "--upload" in sys.argv:
        upload(files)


main()
