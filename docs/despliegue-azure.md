# Demostración en Azure durante dos semanas

## Configuración

Máquina Ubuntu 24.04 x64, Chile Central, B4as_v2 (4 vCPU, 16 GiB), disco Standard SSD LRS de 64 GiB.
Host configurado: `saborfusion-jaile.chilecentral.cloudapp.azure.com`.
La creación de la VM no publica automáticamente el restaurante.

`compose.yaml` sigue siendo el entorno local. `compose.azure.yaml` es una superposición explícita con nombre de proyecto y volúmenes propios. No ejecutar la superposición en lugar del entorno local ni compartir sus volúmenes.

La imagen de backend compartida compila los siete servicios y ejecuta JavaScript sin watchers. Conserva Prisma CLI y las herramientas de compilación para aplicar las migraciones existentes. No incluye `.env`, respaldos, claves SSH ni datos locales. Caddy sirve el frontend compilado, tramita certificados HTTPS y conserva rutas y upgrades Socket.IO. Solo Caddy publica puertos 80/443. PostgreSQL, RabbitMQ, Redis, Gateway y servicios quedan dentro de Docker.

No se usa el túnel de desarrollo ni se modifica Vercel en esta etapa. Los puertos de la VM deben admitir 80/443; SSH debe limitarse a la IP pública del operador.

## Preparación local (PowerShell)

```powershell
node infrastructure/azure/prepare-env.cjs saborfusion-jaile.chilecentral.cloudapp.azure.com
node --test infrastructure/azure/prepare-env.test.cjs
docker compose --env-file .env.azure -f compose.yaml -f compose.azure.yaml config --quiet
docker compose --env-file .env.azure -f compose.yaml -f compose.azure.yaml build api-gateway web
```

La preparación crea `.env.azure` sin sobrescribirlo si existe. Copia las credenciales y claves criptográficas actuales para poder abrir los QR archivados y credenciales de personal restaurados; cambia orígenes, cookies HTTPS y URL pública solamente en el archivo nuevo. `.env` permanece intacto. Los secretos internos preservados se deberán rotar coordinadamente cuando termine la migración; no rotar claves de cifrado sin migrar los datos cifrados.

## Respaldo y traslado

Durante la exportación final, dejar de usar carta, pagos y paneles en el origen. Los snapshots son consistentes por base, no una transacción distribuida entre todos los servicios. No modificar los datos locales después del corte si se pretende continuar desde Azure.

```powershell
node infrastructure/azure/export-bundle.cjs
```

El directorio mostrado dentro de `backups/azure-...` contiene siete dumps PostgreSQL, imágenes cargadas desde administración, fuentes sin Git/dependencias, `.env.azure` privado y manifiesto con SHA-256. La exportación solo lee las bases; no elimina, reinicia ni restaura nada. Un paquete sin `manifest.json` con `status: ready` está incompleto y no debe importarse.

No subir este directorio a GitHub. El paquete se debe transferir por SCP/SSH a una carpeta privada (modo 700) de la VM. No pegar secretos ni dumps en chats. Redis y RabbitMQ no se copian: las sesiones del personal deberán reabrirse; se conservan pedidos, tickets, notificaciones y outbox en PostgreSQL. Antes del corte comprobar que no quedan mensajes pendientes en RabbitMQ. Los pedidos persistidos se recuperan con la sincronización existente, no volviendo a crear pedidos.

La restauración debe hacerse **antes de iniciar las aplicaciones**, únicamente en las bases vacías de la VM nueva. No usar `--clean`, `DROP DATABASE`, `down -v` ni seeds. Primero provisionar roles/bases con los init existentes, después restaurar los dumps con PostgreSQL 17 y finalmente dejar que cada servicio aplique sus migraciones pendientes. Detenerse si la base destino contiene tablas de negocio. Comparar cantidades de productos, mesas, pedidos, comprobantes, personal y tickets entre origen y destino.

Después de restaurar, verificar que `qrArchive` no conserve el dominio LAN al exportar los QR: algunos archivos archivados contienen la URL completa original. `infrastructure/azure/qr-host.cjs` actualiza estos archivos en una transacción, usando la clave existente y `TABLE_PUBLIC_MENU_URL` del contenedor Table Service. Su ejecución sin argumentos solo consulta; `--apply` aplica el cambio. Crear antes un dump de la base de mesas. Copiar el script al contenedor en `/workspace/infrastructure/azure/qr-host.cjs` y ejecutarlo con `node infrastructure/azure/qr-host.cjs --apply` desde su directorio de trabajo `/workspace`. No necesita reconstruir imágenes ni reiniciar servicios.

El script verifica el hash de cada token y conserva tokens, hashes, capacidades, fechas y estados de activación/revocación. Nunca imprime enlaces privados ni tokens, y una segunda ejecución no vuelve a cifrar archivos ya actualizados. Si un archivo está corrupto o no corresponde al hash vigente, revierte todos los cambios. Las mesas sin token o sin archivo permanecen como estaban. Pruebas: `node --test infrastructure/azure/qr-host.test.cjs`.

Los QR ya impresos con una dirección LAN no pueden cambiar de destino por sí solos y deberán descargarse/reimprimirse desde administración para usar el dominio público. Esto no implica emitir nuevos tokens ni reactivar QR revocados.

## Arranque en la VM después de restaurar

Desde el directorio del proyecto, con `.env.azure` privado y los datos verificados:

```bash
sudo docker compose --env-file .env.azure -f compose.yaml -f compose.azure.yaml build api-gateway web
sudo docker compose --env-file .env.azure -f compose.yaml -f compose.azure.yaml up -d --no-build
sudo docker compose --env-file .env.azure -f compose.yaml -f compose.azure.yaml exec ollama ollama pull qwen3:4b
sudo docker compose --env-file .env.azure -f compose.yaml -f compose.azure.yaml ps
```

No iniciar las aplicaciones antes de restaurar. En la importación inicial las imágenes deben construirse antes de ejecutar los init. Todos los servicios de backend usan la misma etiqueta; compilar `api-gateway` la prepara también para los demás.

El healthcheck de Ollama comprueba el proceso, no que el modelo esté descargado. Verificar `ollama list` después del pull. La serie B reduce CPU si consume sus créditos; Ollama se limita a dos CPU y 6 GiB, con una sola inferencia simultánea. La respuesta de IA se debe medir en la VM y puede usar el fallback de catálogo existente si hay timeout.

Verificar HTTPS, `/api/health`, fotos y videos, inicio de cada rol, sockets y reconexiones; después un pago simulado controlado y su recorrido cocina/entrega/comprobante. Un despliegue no se considera terminado solo porque los contenedores estén ejecutándose.

## Costos y cierre

La tarifa de cómputo confirmada en el portal fue USD 0.211/h: 336 horas equivalen a USD 70.896, sin disco, IP, transacciones, diagnósticos ni tráfico. El costo total no se ha certificado. Supervisar crédito restante y establecer alertas presupuestarias; las alertas no detienen el gasto. Apagar el sistema operativo no garantiza liberar el cómputo: comprobar el estado desasignado desde Azure. El disco y la IP retenidos pueden seguir generando cargos.

Antes de finalizar las dos semanas, exportar los datos nuevos y guardar una copia fuera de Azure. Solo después eliminar los recursos de demostración revisados. El disco se creó con eliminación automática desactivada; hay que incluirlo expresamente en la limpieza final. No cambiar la suscripción a pago por uso para esta demostración.
