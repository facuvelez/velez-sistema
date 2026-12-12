# Comparador de precios de compra

Pantalla: **Comparador** (`/comparador-precios`), roles Administrator y Administracion.
Código: `src/pages/ComparadorPreciosPage.tsx`, `src/components/comparador-precios/`, `src/hooks/useCompararProveedores.ts`.

## Pestañas

- **Por medida**: escribís una medida y muestra todas las marcas y proveedores de la más barata a la más cara, con índice de carga (kg), velocidad (km/h), características (de carga, XL, lonas, A/T, M/T, H/T, runflat, M+S) y si tiene más o menos carga/velocidad que las demás opciones de esa medida.
- **Por proveedor**: misma marca entre proveedores (o todas las marcas en accesorios). Una tarjeta por proveedor con el descuento usado, lo que se suma aparte (pago, contado, volumen) y avisos.
- **Listas**: qué proveedores hace tiempo no mandan lista (`estado_listas_proveedores`). Cada proveedor se compara con lo que suele tardar según los mails que llegaron (`ingesta_listas_log`): atrasada pasado 1,5 × su frecuencia, con un mínimo de 30 días; muy atrasada al doble. Estados: al día, al día salvo algunas marcas, atrasada, muy atrasada, nunca se cargó. Muestra las marcas con lista vieja, los mails con lista que llegaron pero no se cargaron, y botones para pedir la lista por WhatsApp o mail. Arriba del Comparador aparece un aviso con la cantidad de atrasados.

## Cómo calcula (Supabase, sin IA)

1. **Descuentos desde las notas del proveedor** (`suppliers.notes`). `interpretar_notas_proveedor` lee cada línea con reglas fijas y guarda el resultado en `notas_proveedor_interpretadas`. Se vuelve a leer sola al editar las notas (trigger `suppliers_interpretar_notas`).
   Tipos: `descuento`, `ya_aplicado` (incluye "columna PRECIO FINAL"), `iva`, `condicion_pago` y `volumen` (se muestran aparte, no cambian el precio), `dudoso` (no se aplica hasta aclararlo), `info`.
2. **Memoria**: una línea dudosa resuelta se guarda en `notas_reglas_aprendidas` y la próxima vez se usa sin volver a preguntar. Productos que deben agruparse: `productos_equivalencias_aprendidas`.
3. **Mismo producto**: código de fábrica compartido; si no, marca + medida + modelo + índice (neumáticos) o categoría + medida + válvula (accesorios). Ante la duda no agrupa.
4. **Costo neto** = precio de lista → pesos (si el proveedor está en USD) → descuento de la nota → IVA/recargo de la nota.
5. **Decide solo**: el más barato; precio sospechoso (menos del 55–60% de la mediana) va con aviso y no se elige; lista de más de 30 días con aviso; proveedor en USD con precios que ya parecen pesos se toma como pesos.

Funciones que usa la pantalla: `comparar_categorias_disponibles()`, `comparar_marcas_disponibles(p_categoria)`, `comparar_precios_marca(p_marca, p_tipo, p_buscar, p_solo_comparables, p_categoria)`, `comparar_por_medida(p_medida, p_categoria, p_tipo)`.

## Migraciones (aplicadas en Supabase el 27/11/2026)

Están en el historial de migraciones del proyecto; para traerlas como archivos: `supabase db pull`.

`comparador_proveedores_tablas`, `comparador_lector_notas`, `comparador_lector_notas_ajustes`, `comparador_claves_producto`, `comparador_claves_producto_v2`, `comparador_funcion_comparar`, `comparador_descuento_sin_tabla_temporal`, `comparador_ya_aplicado_sin_numeros`, `comparador_precio_final_ya_aplicado`, `comparador_medidas_con_x`, `comparador_categorias`, `comparador_por_medida`, `comparador_atributos_carga`, `comparador_factor_6_decimales`, `estado_listas_proveedores`, `estado_listas_parcial`.

## Pendiente

- IA en momentos críticos: tomar las líneas `dudoso` y los precios sospechosos, proponer la interpretación y guardarla en `notas_reglas_aprendidas`.
- Llantas: leer rodado, ancho y agujereado para poder compararlas.
- Huella agrícola (R-1, R-1W, R-2) como característica cuando las listas la traigan.

## Velocidad (12/12/2026)

La categoría, medida, índice, modelo, código y válvula que salen del texto del producto se guardan en `supplier_price_list_items`
(columnas `cmp_*`) al cargar cada lista. **Si se corrige una función `cmp_*`, hay que correr `select reclasificar_items();`**;
si no, los productos ya cargados quedan con la clasificación anterior.
