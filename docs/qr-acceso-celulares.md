# Acceso real de los diez QR desde celulares

Dirección LAN actual de la PC: **http://192.168.15.121:5173/**. El celular debe poder comunicarse con esa PC en la misma red; una conexión de invitados o con aislamiento entre dispositivos puede impedirlo.

Se corrigieron las exportaciones 01 y 09, que apuntaban a `127.0.0.1`. Se conservaron los tokens de los diez QR, las visitas y los archivos de las otras ocho mesas. El índice exportado, PNG/PDF y el archivo cifrado de Administración están sincronizados con la dirección LAN. Hay respaldo previo en `backups/configuracion-lan-*`. Descarga/imprime las versiones corregidas de 01 y 09 desde Administración → Mesas y QR o `qr-exports/`. Un QR antiguo impreso con localhost no puede redirigir al celular hacia la PC: debe reemplazarse.

Se actualizaron `.env`, `TABLE_PUBLIC_MENU_URL` y los orígenes HTTP/Socket.IO permitidos. La corrección no apagó QR ni emitió tokens nuevos. Los diez QR permanecieron encendidos.

## Arranque desde PowerShell del usuario

El proceso web anterior se ejecutaba con una cuenta aislada de la herramienta y no admitía conexiones entrantes de celulares. Se detuvo únicamente ese Vite y se inició con el usuario normal de Windows mediante ejecución autorizada. No se cambiaron reglas de firewall, perfiles de red ni configuraciones globales.

Para arrancarlo tú después de reiniciar la PC, usa una terminal PowerShell normal:

```powershell
Set-Location D:\saborfusion-restaurant
docker compose up -d --wait --wait-timeout 180
npm.cmd run dev:web -- --host 0.0.0.0
```

Mantén esa terminal abierta. Si el puerto 5173 ya está ocupado y la página abre, el servidor ya está iniciado: no abras un segundo servidor. No es necesario desactivar el firewall.

## Si cambia la IP de la PC

Comprueba la IPv4 de la interfaz Ethernet/Wi-Fi con `ipconfig`, sin usar la dirección virtual de WSL. Después:

```powershell
npm.cmd run lan:configure -- --host IP_LOCAL_DE_LA_PC
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 table-service api-gateway notification-service
```

El comando valida que la IP pertenezca a la PC, comprueba los diez tokens existentes, respalda la configuración y reimprime únicamente los QR cuya dirección cambió. Actualiza también las descargas oficiales de Administración. No modifica Windows, no emite otros tokens y no abre visitas. Si cambia la dirección de un QR impreso, hay que reemplazar su impresión; para mantenerla estable debe planificarse una dirección fija o un nombre local en la red.

## Comprobado el 30/11/2026

Los diez PNG se decodificaron y compararon con sus enlaces oficiales. Las diez páginas y resoluciones por Gateway devolvieron HTTP 200 con el número de mesa correcto y QR encendido. La carta devolvió sus doce productos reales. Vite escucha en `0.0.0.0:5173` bajo el usuario `jaile`. Estas comprobaciones desde la PC no sustituyen la confirmación física desde el celular.

Después del reinicio del servidor con el usuario normal, el propietario confirmó desde su celular: «Sí, ahora carga», al volver a probar el QR 03 o la dirección LAN. El timeout dejó de reproducirse en ese dispositivo. Las direcciones Wi-Fi indicadas para el celular terminan en 119/108; la PC conserva 121.
