# Hoja de ruta · catálogo, inventario, compras y traspasos (2-dic-2026)

Requisitos dictados por el dueño durante la sesión del 2-dic-2026, con su estado. Todo cambio de esquema va primero a QA; producción solo con confirmación explícita.

## Modelo de datos acordado
- **Un solo catálogo de productos** (`productos`) con **precio e historial de precios** (`precios`, nunca se sobrescribe).
- **Inventario por sucursal** (`inventario_sede`: producto × sucursal) relacionado por el ID del producto. La existencia **solo la mueve el kardex** (`movimientos_inventario`): compra (+), venta (−), traspaso salida (−) y entrada (+), merma, conteo, ajuste. **Existencia = compras − ventas ± traspasos.**
- **Línea de producto = la categoría** que traen los productos en sus catálogos (Codo, Rodilla, Ortopedia blanda, Fitness y sport, batas/donas/guantes…).
- **Modelo, color y talla** como columnas de `productos` (decidido). La **variante** (modelo + color + talla) es el producto real: tiene su **ID interno (SKU)**, asociado al QR / código de barras. El **ID del modelo** agrupa las variantes y es lo que se busca.
- Las **compras** no se capturan producto por producto: entran por documento (XML de factura, PDF, imagen, Excel o a mano si no hay factura) y se cruzan con el catálogo; de ahí salen existencia y precios de compra.

## Hecho
| Qué | Dónde | Estado |
|---|---|---|
| Catálogo MEDIPAR (291 modelos con imagen, tallas como texto) | QA y producción | cargado |
| Producción: baja y borrado de productos no Medipar; 159 productos nuevos + fotos a 113 existentes | producción | hecho |
| Fila de inventario en 0 por producto × sucursal (1,552) | producción | hecho |
| Menú PRODUCTOS (Catálogo de productos, Líneas de producto, Códigos, Provisionales) | código | hecho, sin commit |
| Tablero de inventario, Consulta de producto, Movimientos | código | hecho, sin commit |
| Captura de precios (compra y venta, grid) | `/inventario/precios` | hecho, sin probar en pantalla |
| Migración 327 (compras desde documento → kardex) y función `compra_registrar` | QA | aplicada y probada; **no en producción** |
| Lector de CFDI (XML) y cruce con catálogo + pruebas | `src/lib/plataforma` | hecho (6 pruebas) |

## En curso / pendiente (orden propuesto)
1. **Modelo, color y talla** (migración 328: columnas + vista `prp_productos`) y **conversión de MEDIPAR a una variante por talla** (QA primero).
2. **Importar `CODIGOS DE BARRA 2026.xlsx`** (hojas Ortopedia, Deportiva, Life, Medivaric: línea, modelo, talla, descripción con color, código de barras, precio). Cruzar con lo que ya hay (SICAR: «Tynor ortopedia» ≈ 514, «Tynor deportiva» ≈ 100) por código de barras o nombre y **completar**, no duplicar.
3. **Pantalla de carga de compras** (`/compras/cargar`): XML ya leído; faltan PDF, imagen (OCR), Excel y captura manual sin factura; historial de compras cargadas.
4. **Importar la lista de precios del proveedor** (`095199 HERLEY CLEAN.pdf`: clave, descripción, precio, IVA) al grid de precios de compra.
5. **Consulta de producto por QR / ID**: lee el código y muestra el modelo con su **matriz color × talla × sucursal**, existencia total y por sucursal, **y un botón «Solicitar traspaso»**.
6. **Solicitud de traspaso** (nuevo): la sucursal que necesita pide el producto a otra, con **fecha límite («para cuándo lo requiero»)**. La sucursal que surte la ve en su bandeja, **imprime la cédula de traspaso**, empaca y envía (aquí empieza el «en tránsito»); la que pidió recibe y da «Aceptar». Hoy el traspaso nace en el origen; falta el estado `solicitado`, la fecha requerida y la bandeja.
7. **Vale de traspaso** en dos copias: folio, fecha y hora, origen, destino, lista de productos, QR del folio y firma de quien envía y de quien recibe; el destino escanea y acepta; **se guarda el respaldo firmado** (foto/PDF) ligado al traspaso. Mostrar lo **en tránsito** por producto.
8. **Levantamiento inicial** desde el teléfono (el Conteo inicial ya es instalable): **estadísticas por persona** (productos y piezas, hora de inicio y fin, registros por minuto), alta de las **7 sucursales** (hoy hay 2 en producción).
9. **Subir el ticket de venta manual** (foto/PDF) en Caja para reportar la venta y descontar existencia. Otra sesión edita archivos de Caja: hacerlo cuando termine.

## Datos que faltan del cliente
- Nombre y código corto de las 5 sucursales restantes y sus usuarios.
- IVA correcto de los productos (hoy 16 % por defecto en los nuevos).
- Un archivo real de compras (factura XML/PDF) para probar la carga de punta a punta.
- Colores de los modelos MEDIPAR (el catálogo casi no los trae).

## Reglas ya fijadas
- Compras solo en pesos (MXN); el costo del renglón va **sin IVA**; una factura (UUID) no se carga dos veces.
- Costos y compras solo para administración (y supervisión en lectura).
- Producción no lleva datos de prueba.
