# Inventario de demostración

Se cargaron en Azure **56 insumos** con cantidades ilustrativas elegidas para el proyecto:

- 48 ingredientes y bebidas embotelladas.
- 8 consumibles de servicio, empaques y limpieza.
- 14 insumos con cantidad positiva menor o igual a su mínimo: exactamente el 25 %.
- Ningún insumo se dejó agotado.
- 15 productos existentes con sus ingredientes asociados: 12 platos/postres, chicha morada, Coca Cola e Inca Kola.

Estas cantidades no son un conteo físico. La asociación de ingredientes es una propuesta editable para la demostración y no certifica una receta, ingredientes completos o ausencia de alérgenos. Los productos, precios, disponibilidad, fotos, pedidos y pagos existentes se conservaron.

## Alertas preparadas

| Insumo | Existencia | Avisar con esta cantidad o menos |
| --- | ---: | ---: |
| Ají limo | 0.150 kg | 0.300 kg |
| Ají panca | 0.300 kg | 0.500 kg |
| Queso fresco | 0.700 kg | 1.000 kg |
| Lomo de res | 1.200 kg | 2.000 kg |
| Culantro | 0.100 kg | 0.250 kg |
| Pescado | 1.500 kg | 2.000 kg |
| Mariscos | 0.800 kg | 1.500 kg |
| Galleta de soda | 0.300 kg | 0.500 kg |
| Maíz morado | 0.500 kg | 1.000 kg |
| Fécula de camote | 0.200 kg | 0.500 kg |
| Leche condensada | 0.600 L | 1.000 L |
| Huevo | 8 unidades | 12 unidades |
| Envases para llevar | 12 unidades | 20 unidades |
| Bolsas para llevar | 15 unidades | 25 unidades |

## Consulta y edición

Abrir `/personal`, entrar como administrador y seleccionar **Insumos**. En **Existencias** aparecen las cantidades, mínimos y alertas; en **Recetas**, los productos y sus ingredientes. Si el panel ya estaba abierto, pulsar **Actualizar lista**.

El modelo actual enlaza ingredientes por producto, sin cantidades por porción. Esta carga no incorpora descuento automático de materias primas ni modifica el stock de platos preparados que administra Order Service.

## Repetición segura

Los datos están en `infrastructure/pantry-demo-data.json` y el cargador en `infrastructure/pantry-demo.cjs`. La ejecución es explícita: sin argumentos consulta; con `--apply-demo` realiza la carga dentro de una transacción. No forma parte del arranque ni del seed habitual.

El cargador conserva cantidades registradas, mínimos y recetas existentes; solo crea insumos/recetas ausentes o inicializa cantidades sin registrar. Ante una unidad incompatible o error revierte la transacción. Una segunda ejecución sobre Azure agregó cero insumos y cero recetas, sin modificar el catálogo.

Después de copiar ambos archivos a `/workspace/infrastructure/` del contenedor Menu Service, ejecutar dentro de su directorio de trabajo:

```bash
node infrastructure/pantry-demo.cjs              # Solo consulta
node infrastructure/pantry-demo.cjs --apply-demo # Carga autorizada de demostración
```

Se debe proporcionar el entorno privado de Menu Service desde Compose; no pegar claves en la línea de comandos ni cambiar `NODE_ENV` para utilizar el seed de desarrollo en producción.

## Verificación

- 4 pruebas unitarias de datos, decimales, referencias y validaciones.
- 5 pruebas PostgreSQL de simulación, carga completa, idempotencia, conservación de cambios manuales y rollback.
- Las pruebas de integración se ejecutaron en contenedores temporales aislados, con PostgreSQL en memoria y base `pantry_demo_test`, fuera de los datos del restaurante. Docker local estaba apagado y no se inició.
- Se creó un respaldo privado de la base de menú antes de aplicar la carga, conservado en Azure y también en `backups/azure-menu-before-pantry-20261203T042200Z.dump` del equipo local. Su nombre usa UTC; el archivo no se versiona.

No se reconstruyeron ni reiniciaron servicios para cargar las existencias. Los archivos de código están en el proyecto local y en el servidor; los registros cargados se encuentran en PostgreSQL de Azure. La base local no se modificó mientras Docker Desktop estaba apagado.
