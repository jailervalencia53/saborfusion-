# Saborfusión Personal

Entrada única: `http://127.0.0.1:5173/personal`. Una tarjeta selecciona Mozo, Administrador, Cocina o Caja y solo se solicita contraseña. Se reutilizan los paneles, contratos y permisos existentes. No se modifica el flujo de pagos, pedidos, QR ni productos.

Caja utiliza una contraseña propia (opción 5 de `personal:claves`) y abre `/caja`. Su arquitectura y comprobaciones están en [Caja](caja.md).

## Elegir las contraseñas

```powershell
Set-Location D:\saborfusion-restaurant
npm.cmd run personal:claves
```

Seleccionar un rol o Todos. Introducir dos veces una frase propia de 14 a 128 caracteres para cada rol. La entrada permanece oculta. El comando valida todas las entradas antes de escribir, conserva las otras variables de `.env`, guarda hashes scrypt con sal entre comillas simples y recrea únicamente el Gateway sin reconstruir imágenes ni tocar volúmenes. Si Docker está detenido, muestra el comando para aplicar posteriormente las variables. No se imprimen contraseñas, hashes ni claves internas. El comando puede repetirse para cambiar una contraseña sin editar archivos.

La contraseña administrativa previa se conserva hasta que se cambie expresamente. Las variables nuevas son `WAITER_PASSWORD_HASH` y `KITCHEN_PASSWORD_HASH`; administración reutiliza `ADMIN_PASSWORD_HASH`. `STAFF_ACCESS_KEY` y `KITCHEN_STAFF_ACCESS_KEY` siguen siendo secretos técnicos internos y ahora también están disponibles exclusivamente en el Gateway. No son las contraseñas que escribe el personal.

Cambiar el hash administrativo invalida sus sesiones por fingerprint. Las sesiones ya emitidas por los servicios de mozo y cocina mantienen su vencimiento original al cambiar sus contraseñas de entrada; cerrar explícitamente esos accesos si continúan abiertos. La revocación global inmediata de todas las sesiones de personal y las cuentas individuales quedan pendientes de un Auth Service completo.

## Arranque y red local

```powershell
# Con Docker Desktop iniciado; conserva datos y volúmenes:
docker compose up -d --wait --wait-timeout 180
# Solo una instancia de Vite; no hace falta iniciar dev:kitchen ni dev:staff:
npm.cmd run dev:web
```

Para tablet/otra PC: `http://IP_DE_LA_PC:5173/personal`, Vite con `DEV_HOST=0.0.0.0`, mismo acceso privado a la red. Registrar ese origen exacto en `ADMIN_ALLOWED_ORIGINS`, `STAFF_ALLOWED_ORIGINS` y `KITCHEN_ALLOWED_ORIGINS`, y aplicar esas variables solo a los servicios afectados. No se abren túneles ni se modifica el firewall automáticamente. El desarrollo HTTP se limita a la red de confianza; un futuro despliegue requiere HTTPS y cookies Secure.

Los enlaces `/admin`, `/mozo`, `/cocina` y `/admin/tables` abren el selector común; este normaliza la URL a `/personal`. No se incluyen contraseñas ni tokens en URL, localStorage o sessionStorage. La recarga de la entrada solicita de nuevo la contraseña. Usar Cerrar sesión/Salir al terminar el turno. La aplicación antigua de cocina en 5174 permanece compatible, con su acceso técnico anterior; el nuevo acceso no depende de ella.

## Contratos y seguridad

- `POST /api/personal/login`: JSON `{role: "ADMIN" | "WAITER" | "KITCHEN", password}`; requiere origen permitido y cabecera `X-Admin-Request: 1`. Respuesta privada `no-store`. Los campos adicionales y roles desconocidos se rechazan.
- ADMIN: verifica la contraseña de la cuenta configurada en el servidor, sin pedir su usuario; devuelve la sesión pública con nonce CSRF y cookie HttpOnly/SameSite Strict almacenada en Redis. Los endpoints administrativos siguen exigiendo cookie y CSRF.
- WAITER/KITCHEN: verifica el hash propio, canjea la clave técnica en el servicio propietario por una sesión temporal y devuelve exclusivamente esa sesión de rol. No devuelve claves internas ni hashes. Una contraseña de mozo no autoriza cocina ni administración. Un acceso de personal exitoso revoca cualquier cookie administrativa previa del navegador.
- Los endpoints `/api/staff/*`, `/api/kitchen/*` y `/api/admin/*` mantienen sus contratos y permisos. Se reutilizan `/staff/socket.io` y `/kitchen/socket.io` con autorización de sus servicios originales.
- Rate limiting compartido por IP (10 intentos/15 minutos) en Redis, scrypt con concurrencia limitada y rechazo cerrado si falta configurar el hash. No se ofrece registro público ni cambio de contraseña anónimo por HTTP.

## Archivos principales

- `apps/web-client/src/personal/`: portada, tarjetas, formulario, gestión en memoria del acceso y adaptación del tablero existente de cocina.
- `apps/web-client/src/App.tsx`: rutas comunes; paneles admin/mozo aceptan la sesión ya verificada y regresan al selector al salir.
- `apps/web-kitchen/src/App.tsx`: exporta el mismo Board que usa la aplicación independiente; no se duplica la lógica de cocina.
- `apps/api-gateway/src/staff/personal.controller.ts`: validación, verificación, canje por rol y aislamiento de sesiones.
- `infrastructure/personal-passwords.cjs`: configuración interactiva de claves, sin copiar hashes.
- Compose, ejemplos de entorno y proxy Vite: credenciales solo en servidor y conexión de cocina desde 5173.

## Comprobaciones

```powershell
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:web
node --test infrastructure/test/personal-passwords.test.cjs
npm.cmd run build:web
npm.cmd run build:kitchen
npm.cmd run test:personal:browser
docker compose config --quiet
docker compose ps
```

`test:personal:browser` necesita Vite en 5173, servicios Docker reales y Edge. Usa un Gateway temporal con contraseñas de prueba solo en memoria y un prefijo Redis aislado; no cambia las claves del restaurante. Verifica entrada/salida de los tres roles en escritorio y celular, lectura de las diez mesas y sockets activos de mozo/cocina. Solo crea y cierra sesiones temporales de personal; no cambia mesas, pedidos, reseñas, pagos, productos ni QR. Las capturas quedan en `.cache/personal-preview/`.

Verificación realizada el 30/11/2026: 109 pruebas de web-client, 53 de Gateway, 7 de web-kitchen y 2 del configurador de contraseñas aprobadas. Compilaciones de web-client, web-kitchen y Gateway correctas. Dos pruebas de navegador de la carta aprobadas (escritorio/celular); integración real de entrada, lectura y salida de los tres roles aprobada en ambos tamaños, con sockets conectados. Compose válido y los nueve contenedores saludables. `/personal` respondió HTTP 200; los accesos de mozo/cocina en el Gateway habitual responden HTTP 503 hasta que el propietario configure sus contraseñas. No se asignaron contraseñas de prueba al restaurante ni se cambió la contraseña administrativa existente.
