"""MA-17: copia os arquivos do Supabase Storage do Premium Machines para o R2 do BOR.

Cada objeto vira machines/storage/<bucket>/<caminho original> no R2, então a referência gravada
no banco (caminho no bucket ou URL pública do Supabase) continua servindo de chave. Idempotente:
objeto que já está no R2 com o mesmo tamanho é pulado.

Uso: py -I BOR2/scripts/machines-storage-to-r2.py "<.env.local do Machines>" "<BOR2/.env>"
"""
import datetime
import hashlib
import hmac
import json
import sys
import urllib.error
import urllib.parse
import urllib.request


def read_env(path):
    env = {}
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env


machines, bor = read_env(sys.argv[1]), read_env(sys.argv[2])
SB_URL = machines["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
SB_KEY = machines["SUPABASE_SERVICE_ROLE_KEY"]
SB_H = {"Authorization": "Bearer " + SB_KEY, "apikey": SB_KEY}
R2_ENDPOINT = bor["R2_ENDPOINT"].rstrip("/")
R2_BUCKET = bor["R2_BUCKET_NAME"]
R2_ID, R2_SECRET = bor["R2_ACCESS_KEY_ID"], bor["R2_SECRET_ACCESS_KEY"]


def sb(method, path, body=None):
    headers = dict(SB_H, **({"Content-Type": "application/json"} if body is not None else {}))
    data = json.dumps(body).encode() if body is not None else None
    return urllib.request.urlopen(urllib.request.Request(SB_URL + path, data=data, method=method, headers=headers), timeout=120)


def walk(bucket, prefix=""):
    out, offset = [], 0
    while True:
        items = json.load(sb("POST", "/storage/v1/object/list/" + urllib.parse.quote(bucket),
                             {"prefix": prefix, "limit": 1000, "offset": offset, "sortBy": {"column": "name", "order": "asc"}}))
        for it in items:
            path = prefix + "/" + it["name"] if prefix else it["name"]
            if it.get("id") is None:
                out += walk(bucket, path)
            else:
                out.append((path, (it.get("metadata") or {}).get("size", 0)))
        if len(items) < 1000:
            return out
        offset += 1000


def r2(method, key, body=None, content_type=None):
    """Requisição S3 SigV4 (região auto) ao R2, mesma assinatura do handler Go."""
    url = R2_ENDPOINT + "/" + R2_BUCKET + "/" + urllib.parse.quote(key, safe="/-_.~")
    parsed = urllib.parse.urlsplit(url)
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    signed = "host;x-amz-content-sha256;x-amz-date"
    canonical = "\n".join([method, parsed.path, "",
                           f"host:{parsed.netloc}\nx-amz-content-sha256:UNSIGNED-PAYLOAD\nx-amz-date:{amz_date}\n",
                           signed, "UNSIGNED-PAYLOAD"])
    scope = f"{day}/auto/s3/aws4_request"
    to_sign = f"AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n" + hashlib.sha256(canonical.encode()).hexdigest()
    k = b"AWS4" + R2_SECRET.encode()
    for part in (day, "auto", "s3", "aws4_request"):
        k = hmac.new(k, part.encode(), hashlib.sha256).digest()
    headers = {"x-amz-date": amz_date, "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
               "Authorization": f"AWS4-HMAC-SHA256 Credential={R2_ID}/{scope}, SignedHeaders={signed}, "
                                f"Signature={hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()}"}
    if content_type:
        headers["Content-Type"] = content_type
    return urllib.request.urlopen(urllib.request.Request(url, data=body, method=method, headers=headers), timeout=120)


def r2_size(key):
    try:
        return int(r2("HEAD", key).headers.get("Content-Length", -1))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


buckets = [b["name"] for b in json.load(sb("GET", "/storage/v1/bucket"))]
copied = skipped = 0
for bucket in buckets:
    for path, size in walk(bucket):
        key = f"machines/storage/{bucket}/{path}"
        if r2_size(key) == size:
            skipped += 1
            continue
        resp = sb("GET", "/storage/v1/object/" + urllib.parse.quote(bucket) + "/" + urllib.parse.quote(path))
        body = resp.read()
        r2("PUT", key, body, resp.headers.get("Content-Type") or "application/octet-stream").read()
        copied += 1
        print("copied", key, len(body))
print(f"buckets={buckets} copied={copied} skipped={skipped}")
