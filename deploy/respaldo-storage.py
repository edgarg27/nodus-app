#!/usr/bin/env python3
# =====================================================================
# Respaldo del Storage de Supabase (archivos) a un .tar.gz diario.
#
# Por que: los backups automaticos de Supabase (plan Pro, diarios) SI cubren
# la base de datos, pero NO los objetos de Storage (contratos, comprobantes,
# PDFs/XML de facturas, fotos de tickets y paqueteria...). Este script los
# baja aparte para no perderlos ante un borrado, una corrupcion o ransomware.
#
# Lee la URL y la service_role key del .env del proyecto (no guarda secretos
# en el script ni en el repo). Baja todos los buckets, los empaqueta en un
# .tar.gz por dia, y borra los mas viejos que RESPALDO_RETENER_DIAS.
#
# Copia desplegada (la que corre el cron):  /opt/scripts/respaldo-storage.py
# Salida por defecto:                        /opt/nodus-respaldos/storage/
# (fuera de /opt/nodus a proposito: un redeploy o un rm del proyecto no las toca)
#
# Correr a mano:  /usr/bin/python3 /opt/scripts/respaldo-storage.py
# Cron diario:    0 3 * * * /usr/bin/python3 /opt/scripts/respaldo-storage.py >> /var/log/respaldo-storage.log 2>&1
#
# IMPORTANTE: esto deja la copia en el MISMO VPS. El off-site lo hace
# deploy/sync-offsite.sh (sube /opt/nodus-respaldos a Google Drive con
# rclone, 30min despues), para proteger ante un ransomware del servidor.
# =====================================================================
import os, sys, json, time, tarfile, shutil, urllib.request, urllib.parse
from datetime import datetime, timezone

ENV_PATH = os.environ.get("ENV_PATH", "/opt/nodus/.env")
OUT_BASE = os.environ.get("RESPALDO_DIR", "/opt/nodus-respaldos/storage")
RETENER_DIAS = int(os.environ.get("RESPALDO_RETENER_DIAS", "14"))


def leer_env(path):
    vals = {}
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for linea in f:
            linea = linea.strip()
            if not linea or linea.startswith("#") or "=" not in linea:
                continue
            k, v = linea.split("=", 1)
            vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


env = leer_env(ENV_PATH)
URL = env.get("NEXT_PUBLIC_SUPABASE_URL", "").rstrip("/")
KEY = env.get("SUPABASE_SERVICE_ROLE_KEY", "")
if not URL or not KEY:
    print("ERROR: falta NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en " + ENV_PATH)
    sys.exit(1)

H = {"apikey": KEY, "Authorization": "Bearer " + KEY}


def api(metodo, ruta, cuerpo=None, binario=False):
    headers = dict(H)
    datos = None
    if cuerpo is not None:
        datos = json.dumps(cuerpo).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(URL + ruta, data=datos, headers=headers, method=metodo)
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read() if binario else json.loads(r.read().decode())


def listar_buckets():
    return [b["name"] for b in api("GET", "/storage/v1/bucket")]


def listar_objetos(bucket, prefijo=""):
    # Recorre recursivamente. En la lista, un "folder" viene con id = None.
    rutas = []
    offset = 0
    while True:
        lote = api("POST", "/storage/v1/object/list/" + bucket, {
            "prefix": prefijo,
            "limit": 1000,
            "offset": offset,
            "sortBy": {"column": "name", "order": "asc"},
        })
        if not lote:
            break
        for item in lote:
            nombre = item.get("name")
            if not nombre:
                continue
            full = prefijo + nombre
            if item.get("id") is None:
                rutas.extend(listar_objetos(bucket, full + "/"))
            else:
                rutas.append(full)
        if len(lote) < 1000:
            break
        offset += 1000
    return rutas


def main():
    fecha = datetime.now(timezone.utc).strftime("%Y%m%d")
    tmp = os.path.join(OUT_BASE, "tmp-" + fecha)
    if os.path.exists(tmp):
        shutil.rmtree(tmp)
    os.makedirs(tmp, exist_ok=True)

    total = fallos = bytes_tot = 0
    for bucket in listar_buckets():
        try:
            rutas = listar_objetos(bucket)
        except Exception as e:
            fallos += 1
            print("  FALLO al listar bucket " + bucket + ": " + str(e))
            continue
        for ruta in rutas:
            destino = os.path.join(tmp, bucket, ruta)
            try:
                datos = api("GET", "/storage/v1/object/" + bucket + "/" + urllib.parse.quote(ruta, safe="/"), binario=True)
                os.makedirs(os.path.dirname(destino), exist_ok=True)
                with open(destino, "wb") as f:
                    f.write(datos)
                total += 1
                bytes_tot += len(datos)
            except Exception as e:
                fallos += 1
                print("  FALLO " + bucket + "/" + ruta + ": " + str(e))

    os.makedirs(OUT_BASE, exist_ok=True)
    tar_path = os.path.join(OUT_BASE, "storage-" + fecha + ".tar.gz")
    with tarfile.open(tar_path, "w:gz") as tar:
        tar.add(tmp, arcname="storage-" + fecha)
    shutil.rmtree(tmp)

    # Rotacion: borra los .tar.gz mas viejos que RETENER_DIAS.
    corte = time.time() - RETENER_DIAS * 86400
    for n in os.listdir(OUT_BASE):
        if n.startswith("storage-") and n.endswith(".tar.gz"):
            p = os.path.join(OUT_BASE, n)
            if os.path.getmtime(p) < corte:
                os.remove(p)
                print("  rotado (viejo, borrado): " + n)

    print("[" + datetime.now().isoformat(timespec="seconds") + "] OK  objetos=" + str(total) +
          " fallos=" + str(fallos) + " tamano=" + ("%.1f" % (bytes_tot / 1048576)) + "MB -> " + tar_path)
    sys.exit(2 if fallos else 0)


if __name__ == "__main__":
    main()
