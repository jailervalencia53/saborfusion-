## Asistente Saborfusión

Se abre manualmente desde el botón flotante de la carta. No necesita QR para explorar recomendaciones. El QR y sus permisos siguen siendo necesarios para pagar o pedir. El chat no crea pedidos ni pagos, y solo agrega una unidad al carrito cuando el cliente pulsa el botón correspondiente; usa la revalidación existente del carrito.

### Ollama en Windows

El equipo tiene Ollama instalado y el modelo `qwen3:4b`. En PowerShell:

```powershell
ollama --version
ollama list
ollama ps
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

Si el servidor no está iniciado, abre Ollama desde el menú Inicio, o ejecuta `ollama serve` en una terminal. Si falta el modelo, ejecuta `ollama pull qwen3:4b`. No ejecutes otro servidor si el puerto 11434 ya está ocupado por Ollama.

Docker Desktop alcanza al servidor Windows mediante `http://host.docker.internal:11434`. Esa conexión fue verificada sin cambiar la configuración de Ollama ni abrir puertos públicos. No se agrega un proxy público hacia Ollama ni un puerto Compose para el modelo. No establezcas OLLAMA_HOST a una interfaz pública para esta implementación.

Para ejecutar el Gateway directamente fuera de Docker, usa `OLLAMA_BASE_URL=http://127.0.0.1:11434` en su entorno. Para Docker se utiliza el valor predeterminado de Compose. Configuración:

| Variable | Valor predeterminado | Uso |
| --- | --- | --- |
| ASSISTANT_PROVIDER | ollama | `catalog` desactiva inferencia y conserva recomendaciones verificadas |
| OLLAMA_BASE_URL | host.docker.internal:11434 en Compose | Solo backend |
| OLLAMA_MODEL | qwen3:4b | Modelo local validado |
| ASSISTANT_TIMEOUT_MS | 25000 | Máximo de inferencia, en milisegundos |
| ASSISTANT_MAX_CONCURRENT | 1 | Sin cola de inferencias; saturación usa catálogo |
| ASSISTANT_RATE_LIMIT | 20 | Consultas por minuto/IP mediante Redis |

### Contrato y controles

`POST /api/assistant/chat` recibe `{ message: string, history?: string[] }`: mensaje de hasta 600 caracteres e historial de hasta cuatro preguntas de la misma longitud. No acepta tokens, IDs de mesa, datos de cliente ni instrucciones administrativas. La limitación de frecuencia usa la IP del socket que observa el Gateway; detrás de Vite/NAT los clientes pueden compartir ese cupo. No se confía en X-Forwarded-For enviado por el cliente. El historial vive en memoria de la pestaña, sin una tabla nueva ni persistencia de conversaciones.

El módulo NestJS está en el Gateway. Consulta por HTTP las páginas públicas de productos y categorías de Menu Service. Solo admite productos disponibles, con categorías activas, precios válidos en PEN e identificadores reales. Envía al modelo un máximo de ocho candidatos, descripciones acotadas y ningún dato de sesión, pagos o identidad. Las preguntas con información personal detectable se atienden localmente sin enviarlas al modelo.

La IA selecciona un identificador real mediante salida estructurada. El backend valida la selección, construye alternativas o una combinación y vuelve a consultar cada producto y las categorías antes de responder. Si cambió el precio, no rebasa el presupuesto; si cambió la disponibilidad, pide repetir la consulta. Los totales se calculan exclusivamente en céntimos enteros. El modelo no escribe texto libre de respuesta ni precios: las respuestas se construyen con frases controladas y datos verificados para impedir afirmaciones inventadas.

Las valoraciones provienen únicamente del endpoint público de promedios aprobados de Order Service. Si faltan, no se inventa un mejor valorado. Los tiempos son los registrados y se presentan como aproximados. No se deducen ingredientes completos, alérgenos, valores nutricionales, tamaño de porciones ni dietas. Las sugerencias para compartir no garantizan que una porción alcance para varias personas.

La petición estructurada de Ollama utiliza `think: false`, `stream: false`, un límite de generación y `keep_alive: 10m`. Referencias oficiales: [salida estructurada](https://docs.ollama.com/capabilities/structured-outputs), [API de chat](https://docs.ollama.com/api/chat), [control de thinking](https://docs.ollama.com/capabilities/thinking).

`source: ollama` indica selección del modelo; `source: catalog` identifica respaldo determinista ante apagado, timeout, saturación, salida inválida o configuración `catalog`. La interfaz distingue estos modos. No presenta una respuesta de respaldo como generada por IA. Un fallo de Menu Service produce un error claro en el chat, sin sustituir el catálogo por datos estáticos.

### Límites y despliegue futuro

En la comprobación final del Gateway en Docker, Ollama real respondió una consulta de postres en aproximadamente 11,5 segundos y una consulta con presupuesto en 23,5 segundos. Una comprobación local anterior tardó 19,6 segundos. Otras consultas alcanzaron el límite de 25 segundos y recurrieron al catálogo. La latencia depende de carga y hardware; no se garantiza una respuesta instantánea. La selección de candidatos es acotada: un catálogo mayor requeriría búsqueda de candidatos adicional. Los presupuestos se reconocen mediante formatos numéricos comunes y algunas cantidades escritas; ante un importe ambiguo se solicita indicarlo como `S/ 30`.

En el catálogo comprobado hay 12 productos y cuatro categorías: Entradas, Fondos criollos, Mar y costa, Postres. No hay bebidas registradas. El asistente lo comunica sin inventarlas ni modificar productos.

Un sitio HTTPS futuro no puede depender del Ollama de una PC apagada. La interfaz `Selector` y el token de inyección `AI_SELECTOR` permiten reemplazar el proveedor desde backend por uno alojado o por un servidor propio siempre encendido. Las credenciales de ese proveedor permanecerían en el servidor. No se despliega ni expone Ollama en esta fase.

### Comprobación

```powershell
npm.cmd run test --workspace @saborfusion/api-gateway
npm.cmd run test:web
npm.cmd run build:web
docker compose config --quiet
node infrastructure/assistant-browser.cjs
```

Prueba «Tengo S/ 30», «Quiero un postre», «Algo rápido», «¿Qué bebidas me recomiendas?» y «¿Qué plato es mejor valorado?». Revisa las tarjetas, abre un plato y agrégalo explícitamente. Para comprobar el respaldo sin apagar servicios ajenos, usa temporalmente `ASSISTANT_PROVIDER=catalog` en el Gateway o el proveedor HTTP simulado de las pruebas. Los tests del proveedor simulan también desconexión y tiempo agotado sin detener el Ollama del usuario.
