#!/bin/sh
# Arranca el planificador (cron de Alpine) con las tareas de Nodus.
# La hora es la de México (TZ=America/Mexico_City en docker-compose.yml).
set -e

apk add --no-cache curl tzdata >/dev/null

# El planificador arranca las tareas con un entorno limpio: el secreto se deja en un archivo
# que solo este contenedor puede leer.
printf '%s' "$CRON_SECRET" > /run/cron-secret
chmod 600 /run/cron-secret

# minuto hora día mes día-de-semana  comando
cat > /etc/crontabs/root <<'EOF'
# Cobro diario: facturas del mes, cobro automático con tarjeta, SPEI, recordatorios y recargos.
0 7 * * * /bin/sh /llamar.sh facturacion-diaria
# Recordatorio por correo de los tours del día siguiente.
0 18 * * * /bin/sh /llamar.sh recordatorio-tours
# Recordatorio por correo una hora antes de cada tour (revisa cada 10 min).
*/10 * * * * /bin/sh /llamar.sh recordatorio-tours-hora
# Resumen por correo del seguimiento de prospectos: actividades de hoy y atrasadas.
0 9 * * * /bin/sh /llamar.sh recordatorio-seguimiento
# Correo a Atención al Cliente con los cumpleaños y eventos de los próximos 7 días.
5 9 * * * /bin/sh /llamar.sh proximos-eventos
# Avisos al celular (notificaciones push): manda los avisos nuevos de la campana (cada 2 min).
*/2 * * * * /bin/sh /llamar.sh push-avisos
EOF

echo "[cron] listo: $(date)"
exec crond -f -l 8
