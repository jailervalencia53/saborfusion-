# Identidad visual Saborfusión Restaurant

La carta digital establece la base para futuras interfaces. Los tokens viven en `apps/web-client/src/styles.css`; no se han creado interfaces adicionales.

| Token | Valor | Uso |
| --- | --- | --- |
| `--latte-cream` | `#EFE2CF` | Fondo principal y texto sobre Coffee Brown |
| `--coffee-brown` | `#4A2C1D` | Títulos, navegación, texto y superficies oscuras |
| `--mustard` | `#E0A526` | Acciones principales y acentos sobre Coffee Brown |
| `--font-heading` | Playfair Display | Marca y títulos |
| `--font-interface` | DM Sans | Controles, precios y texto de lectura |
| `--font-editorial` | Cormorant Garamond | Frases editoriales en cursiva |

Las superficies auxiliares y los bordes son mezclas suaves de los mismos tonos con transparencia o blanco. Evitar colores saturados nuevos y gradientes decorativos. En botones Mustard, utilizar texto Coffee Brown. No usar Mustard como texto de lectura sobre Latte Cream. Los estados se expresan con texto e iconos, sin depender únicamente del color.

Composición: tipografía editorial amplia, fotografía ambiental grande, espacio entre secciones y tarjetas con bordes finos y esquinas suaves. Las imágenes de producto solo pueden proceder del `imageUrl` del backend; no asociar fotografías genéricas a platos reales. El placeholder local es una ilustración y está etiquetado como tal.

Accesibilidad: etiquetas de controles, foco visible, enlace para saltar al contenido, botones con área táctil suficiente, diálogos Radix con cierre por Escape y retorno de foco, texto de estados anunciado y cancelación de animaciones con `prefers-reduced-motion`. Las categorías usan botones nativos desplazables horizontalmente en móviles; no requieren gestos para recibir foco mediante teclado.

Aplicación futura, cuando se autorice su implementación:

- Carrito: misma tipografía y superficies, con Mustard reservado para la acción principal; no mostrar confirmaciones antes de una operación real.
- Asistente: burbujas y controles con los mismos tokens; distinguir respuestas reales, carga y errores.
- Cocina y mozos: priorizar legibilidad, objetivos táctiles grandes y estados escritos, conservando la paleta.
- Administración: tablas y formularios densos con Coffee Brown como texto, Latte Cream como fondo y Mustard para acciones pertinentes.

El carrito local ya permite gestionar una selección con un drawer accesible, adaptado a pantalla completa en móviles y basado en los mismos tokens. El envío de pedidos y la IA siguen comunicándose como funciones futuras. La confirmación no representa una compra ni un pedido enviado.
