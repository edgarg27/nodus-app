#!/usr/bin/env bash
# =====================================================================
# Sincroniza los respaldos locales a Google Drive (off-site) con rclone.
#
# Por que: respaldo-storage.py deja los .tar.gz en el MISMO VPS. Si el
# servidor se cae, se corrompe o lo cifra un ransomware, esa copia se
# pierde con el. Este script sube los respaldos a un lugar fuera del VPS.
#
# A prueba de borrado: usa "rclone copy" (NUNCA "sync"). copy solo sube;
# jamas borra en el remoto lo que falte en local. Asi, si algo borra o
# cifra los archivos locales, el borrado NO se propaga a Drive. La poda
# del remoto la hace este script por antiguedad (OFFSITE_RETENER_DIAS,
# 30 dias por defecto, mas que los 14 que guarda respaldo-storage.py).
#
# Requiere un remoto de rclone ya configurado (por defecto "gdrive").
# La autorizacion OAuth con la cuenta de Google la hace una persona a mano
# (ver README / pasos). Este script no guarda ni maneja tokens.
#
# Copia desplegada (la que corre el cron):  /opt/scripts/sync-offsite.sh
# Correr a mano:  bash /opt/scripts/sync-offsite.sh
# Cron diario:    30 3 * * * /usr/bin/env bash /opt/scripts/sync-offsite.sh >> /var/log/sync-offsite.log 2>&1
#   (3:30am, despues de respaldo-storage.py de las 3:00am)
# =====================================================================
set -euo pipefail

REMOTE="${RCLONE_REMOTE:-gdrive}"
REMOTE_PATH="${RCLONE_REMOTE_PATH:-nodus-respaldos/storage}"
LOCAL_DIR="${RESPALDO_DIR:-/opt/nodus-respaldos/storage}"
RETENER_DIAS="${OFFSITE_RETENER_DIAS:-30}"

log() { echo "[sync-offsite] $(date '+%Y-%m-%d %H:%M:%S') $*"; }

if ! command -v rclone >/dev/null 2>&1; then
  log "ERROR: rclone no esta instalado (apt-get install -y rclone)."
  exit 1
fi

if ! rclone listremotes 2>/dev/null | grep -q "^${REMOTE}:"; then
  log "ERROR: el remoto '${REMOTE}:' no existe en rclone."
  log "       Configuralo (OAuth con Google) antes de usar este script."
  exit 1
fi

if [ ! -d "$LOCAL_DIR" ]; then
  log "ERROR: no existe el directorio local $LOCAL_DIR"
  exit 1
fi

log "Subiendo respaldos nuevos de $LOCAL_DIR -> ${REMOTE}:${REMOTE_PATH}"
# copy (no sync): solo sube, nunca borra en el remoto -> a prueba de borrado local.
rclone copy "$LOCAL_DIR" "${REMOTE}:${REMOTE_PATH}" \
  --transfers 4 --checkers 8 --fast-list --log-level INFO

log "Podando en el remoto lo que tenga mas de ${RETENER_DIAS} dias"
rclone delete "${REMOTE}:${REMOTE_PATH}" --min-age "${RETENER_DIAS}d" --log-level INFO || true
rclone rmdirs "${REMOTE}:${REMOTE_PATH}" --leave-root --log-level INFO || true

# Verificacion: que hay ahora en el remoto.
RESUMEN="$(rclone size "${REMOTE}:${REMOTE_PATH}" 2>/dev/null | tr '\n' ' ' || echo 'sin datos')"
log "Remoto ahora: ${RESUMEN}"
log "OK terminado."
