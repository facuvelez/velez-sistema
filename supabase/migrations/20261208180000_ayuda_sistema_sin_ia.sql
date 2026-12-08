-- Asistente de ayuda del sistema SIN IA: fichas de ayuda por tema y búsqueda por palabras.
-- El globito de ayuda (HelpAssistantWidget) llama a buscar_ayuda() y muestra la ficha que mejor coincide.

create table if not exists public.ayuda_sistema (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  titulo text not null,
  tags text[] not null default '{}',
  contenido text not null,
  orden int not null default 100,
  actualizado timestamptz not null default now()
);
alter table public.ayuda_sistema enable row level security;
drop policy if exists ayuda_sistema_leer on public.ayuda_sistema;
create policy ayuda_sistema_leer on public.ayuda_sistema for select to authenticated using (true);
drop policy if exists ayuda_sistema_editar on public.ayuda_sistema;
create policy ayuda_sistema_editar on public.ayuda_sistema for all to authenticated
  using (get_current_user_role() = 'Administrator'::user_role) with check (get_current_user_role() = 'Administrator'::user_role);

-- Texto sin tildes y en minúscula
create or replace function public.ayuda_norm(t text) returns text language sql immutable as $f$
  select lower(translate(coalesce(t,''), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN'))
$f$;

-- Busca las fichas que mejor coinciden con la consulta: etiquetas valen 3, título 2, texto 1.
-- Cada palabra se recorta a su raíz (sin las 2 últimas letras, mínimo 4) y se busca como comienzo de palabra:
-- "clientes", "cliente" y "clienta" encuentran "cliente".
create or replace function public.buscar_ayuda(consulta text, max_res int default 3)
returns jsonb language plpgsql stable security invoker set search_path = public as $function$
declare toks text[]; res jsonb;
begin
  select coalesce(array_agg(distinct case when length(t) > 5 then left(t, length(t) - 2) else left(t, 4) end), '{}') into toks
  from regexp_split_to_table(ayuda_norm(consulta), '[^a-z0-9]+') t
  where length(t) >= 3 and t <> all (array['que','como','para','por','con','una','uno','los','las','del','son','donde','esta','este',
    'tiene','tengo','hay','cual','cuando','hago','hacer','puedo','quiero','necesito','sistema','app','aplicacion','pantalla','boton']);
  if coalesce(array_length(toks, 1), 0) = 0 then return '[]'::jsonb; end if;
  with s as (
    select a.slug, a.titulo, a.contenido, a.orden,
      (select sum(case when ayuda_norm(array_to_string(a.tags, ' ')) ~ ('\m' || t) then 3 else 0 end
                + case when ayuda_norm(a.titulo) ~ ('\m' || t) then 2 else 0 end
                + case when ayuda_norm(a.contenido) ~ ('\m' || t) then 1 else 0 end) from unnest(toks) t) puntos
    from ayuda_sistema a
  )
  select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'titulo', titulo, 'contenido', contenido, 'puntos', puntos) order by puntos desc, orden), '[]'::jsonb)
  into res from (select * from s where puntos > 0 order by puntos desc, orden limit greatest(1, least(max_res, 5))) x;
  return res;
end $function$;
grant execute on function public.buscar_ayuda(text, int) to authenticated;

insert into public.ayuda_sistema (slug, titulo, tags, contenido, orden) values
('ingresar', 'Cómo entrar y salir del sistema', array['entrar','ingresar','login','contraseña','usuario','cerrar sesion','salir','operario','operador'],
$c$Al entrar se elige el tipo de acceso:
• Operarios: entran sin contraseña, eligiendo su nombre.
• Administración y Alineador: con usuario y contraseña.
Para salir: arriba a la derecha, tocá tu avatar y después "Cerrar sesión".
Si te olvidaste la contraseña, pedile al administrador que te la resetee (Usuarios).$c$, 10),

('roles', 'Qué ve cada tipo de usuario', array['rol','roles','permiso','acceso','no veo','no aparece','administrador','administracion','alineador','operador'],
$c$Hay 4 tipos de usuario:
• Administrador: ve todo.
• Administración: Turnos, Presupuestador, Proveedores, Comparador, Precios, Taller, Comparador de medidas y Comisionistas.
• Alineador: Taller y Turnos.
• Operador: solo Taller.
Si no ves una sección, puede ser que tu usuario no tenga acceso: consultalo con el administrador.$c$, 20),

('inicio', 'Pantalla de Inicio y cómo moverse', array['inicio','menu','volver','secciones','tarjetas','navegar'],
$c$En Inicio están las tarjetas de cada sección, agrupadas en Ventas y precios, Taller y servicio y Logística. Tocá una tarjeta para entrar.
Arriba hay pestañas: Inicio, Turnos y (Administrador) Clientes y Usuarios.
Casi todas las pantallas tienen arriba a la izquierda el botón "Volver" para regresar al inicio.$c$, 30),

('clientes', 'Clientes: buscar, cargar y editar', array['cliente','clientes','ficha','cargar cliente','nuevo cliente','editar cliente','telefono','buscar cliente'],
$c$(Pestaña "Clientes", solo Administrador)
Cargar un cliente nuevo:
1. Entrá a Clientes.
2. Tocá el botón de agregar cliente.
3. Completá nombre, apellido, teléfono y localidad.
4. Guardá.
Para ver o editar: buscalo en el listado, tocalo para abrir su ficha (datos, servicios, deudas, pagos y turnos) y tocá editar.
Los teléfonos se muestran con +54 (salvo los fijos que empiezan con 4940).$c$, 40),

('servicios-ventas', 'Registrar un servicio o una venta', array['servicio','venta','vender','registrar venta','cheque','firma','forma de pago','entrego'],
$c$Cada servicio o venta se registra a nombre de un cliente:
1. Abrí la ficha del cliente.
2. Agregá el servicio: fecha, vehículo, ítems, importe total, cuánto entregó y forma de pago.
3. Guardá.
• Si no paga todo, la diferencia queda como deuda sola.
• Con cheque, completá banco, número, fechas y titular.
• Se puede pedir la firma del cliente en pantalla.$c$, 50),

('deudas-pagos', 'Deudas y pagos', array['deuda','deudas','pago','pagos','saldo','cobrar','comprobante','pdf','cuenta corriente'],
$c$Registrar un pago:
1. Buscá la deuda del cliente.
2. Tocá agregar pago.
3. Poné el monto y la forma de pago.
4. Guardá. El saldo se actualiza solo.
Se puede generar un comprobante en PDF del pago o de la deuda para mandarle al cliente.$c$, 60),

('turnos', 'Turnos: crear, completar y cancelar', array['turno','turnos','agenda','calendario','reservar','nuevo turno','cancelar turno','completar turno','kilometraje','alineacion'],
$c$Crear un turno:
1. Entrá a Turnos.
2. Tocá "Nuevo turno".
3. Buscá el cliente por nombre (o usá el ingreso rápido si es nuevo).
4. Elegí fecha y hora.
5. Completá vehículo y servicio.
6. Guardá.
• Al terminarlo, marcalo como completado y cargá el kilometraje: el sistema arma el mensaje de WhatsApp para el cliente.
• Cancelar no lo borra: queda marcado como cancelado.
• Administrador y Administración ven además Estadísticas de turnos.$c$, 70),

('vacaciones', 'Vacaciones del alineador', array['vacaciones','ausencia','alineador','licencia','feriado'],
$c$En Turnos se cargan los períodos de ausencia del alineador. Si después querés dar un turno en esas fechas, el sistema avisa.$c$, 75),

('taller', 'Taller: órdenes de trabajo', array['taller','orden','ordenes','orden de trabajo','operario','iniciar trabajo','finalizar','cambiar operador'],
$c$Es el tablero compartido entre la oficina y los operarios; se actualiza solo.
• La oficina crea la orden con "Nueva orden" (cliente, vehículo y trabajo).
• El operario busca su tarjeta, toca "Iniciar trabajo" y, al terminar, la marca como finalizada.
• Con "Cambiar operador" se vuelve a la elección de nombre.$c$, 80),

('proveedores', 'Proveedores: cargar y editar', array['proveedor','proveedores','nuevo proveedor','marca','marcas','categoria','contacto','perfil proveedor','notas'],
$c$Cargar un proveedor:
1. Entrá a Proveedores.
2. Tocá nuevo proveedor.
3. Completá nombre, contacto, categorías y marcas.
4. Abajo tocá "Guardar cambios".
• A cada marca se le marcan los tipos de vehículo (Moto, Auto, Camioneta, Camión, Agrícola, Vial, Industrial, Bici, Otro).
• Tocando el proveedor se entra a su perfil: editar, borrar, Descuentos y Marcas.
• En las notas del proveedor se escriben los descuentos y condiciones como los dice él (ej. "Descuento 20% + 10% en autos"): el Comparador las lee solas.$c$, 90),

('descuentos', 'Descuentos del proveedor', array['descuento','descuentos','recargo','cascada','todos los articulos','porcentaje','bonificacion'],
$c$Dentro del perfil del proveedor, en "Descuentos":
1. Tocá agregar renglón.
2. Elegí la categoría (o "Todos los artículos" para un descuento general).
3. Si es solo para una marca, elegila; si no, dejala vacía.
4. Cargá los porcentajes. Se guarda solo.
• Los 3 descuentos van en cascada: el 2 se aplica sobre el resultado del 1, y así (no se suman).
• El selector "Descuento / Recargo" define si baja o sube; el número va siempre en positivo.
• Se busca primero categoría + marca, después categoría sola, después "Todos los artículos".$c$, 95),

('listas-precios', 'Listas de precios de proveedores', array['lista','listas','lista de precios','cargar lista','mail','correo','actualizar precios','lista vieja','excel','pdf'],
$c$Las listas de los proveedores llegan por mail y se cargan solas en el sistema.
• Para ver si alguna está atrasada: Comparador → pestaña "Listas". Ahí ves qué proveedor hace tiempo no manda, los mails que llegaron sin cargar y botones para pedir la lista por WhatsApp o mail.
• Si una lista llegó y no se cargó, avisale al administrador.$c$, 100),

('comparador-precios', 'Comparador de precios de compra', array['comparador','comparar','precio de compra','mas barato','barata','costo','proveedor conviene','por medida','por proveedor','neto'],
$c$Comparador (tarjeta "Comparador") muestra cuánto nos cuesta cada producto en cada proveedor, ya con su descuento:
• Por medida: escribí una medida (ej. 175/65 R14) y elegí la categoría (Neumáticos, Cámaras, Llantas…). Sale de la más barata a la más cara, con carga, velocidad y características.
• Por proveedor: elegí una marca y compará esa marca entre proveedores.
• Listas: qué proveedores tienen la lista atrasada.
Tocá un precio para ver el detalle: precio de lista, descuento usado y condiciones (contado, volumen).
Los avisos amarillos o rojos indican lista vieja o precio sospechoso: revisalos antes de comprar.$c$, 110),

('comparador-camaras-llantas', 'Buscar cámaras y llantas en el Comparador', array['camara','camaras','llanta','llantas','gr13','gr15','agujeros','rodado','codigo camara'],
$c$En Comparador → Por medida, elegí la categoría:
• Cámaras: podés escribir la medida de la cubierta (ej. 175/70R13), el código de la cámara (GR13) o una medida de moto/agro (90/90-21, 18.4-34). Encuentra también las cámaras que traen rangos.
• Llantas: escribí rodado y ancho (ej. 22.5 x 8.25) y, si querés, los agujeros (17 4x108 o 22.5 x 9 10 ag).$c$, 115),

('precios-flujos', 'Precios: simulador de precio de venta', array['precio','precios','precio de venta','margen','flujo','simulador','ganancia','markup'],
$c$En "Precios" se arma el precio de venta a partir del costo, con márgenes por tramos:
1. Cargá las reglas de margen.
2. Probá con un costo para ver el precio final.$c$, 120),

('comparador-medidas', 'Comparador de medidas (reemplazos de cubiertas)', array['medida','medidas','equivalencia','reemplazo','diametro','otra medida','cambiar medida','sirve'],
$c$Sirve para ver si una medida de cubierta reemplaza a otra: compara diámetro, ancho y alto, con un dibujo.
Funciona para auto, camioneta, camión, moto, agrícola, vial y cuatriciclo, y tiene un asistente con preguntas (huella, construcción, si lleva cámara).
Regla práctica: el diámetro total no debería cambiar más de ±3%.$c$, 130),

('presupuestador', 'Presupuestador: armar y mandar un presupuesto', array['presupuesto','presupuestos','presupuestador','cotizar','cotizacion','whatsapp','imagen','historial presupuestos'],
$c$1. Entrá a Presupuestador.
2. Cargá el cliente y el vehículo.
3. Agregá los ítems con cantidad y precio (los precios YA incluyen IVA).
4. Descargá la imagen del presupuesto.
5. Mandásela al cliente por WhatsApp.
Cada descarga queda en el historial (Administrador y Administración), con filtro por fechas.$c$, 140),

('comisionistas', 'Logística: ¿con quién mando o traigo mercadería?', array['comisionista','comisionistas','logistica','envio','enviar','mandar','traer','retiro','flete','viaja','recorrido','quien conviene','mercaderia'],
$c$Tarjeta "Comisionistas" (grupo Logística):
• Pestaña "¿Quién me conviene?": elegí si es para llevar o traer, el día (o cualquier día) y escribí el destino (ej. Villa del Rosario). Te muestra qué comisionistas pasan por ahí o cerca, el desvío, la próxima salida y su teléfono.
• Pestaña "Comisionistas y recorridos": para cargar comisionistas y sus recorridos (días que sale, horario, costo aproximado, si lleva y/o trae y las paradas en orden; el camino se dibuja solo).$c$, 150),

('competencia', 'Competencia (solo Administrador)', array['competencia','mercadolibre','competidor','nuestros precios'],
$c$Compara nuestros precios con los de la competencia (MercadoLibre): carga de competidores, vinculación de productos y evolución histórica.$c$, 160),

('usuarios', 'Usuarios (solo Administrador)', array['usuario','usuarios','alta usuario','nuevo usuario','resetear contraseña','empleado'],
$c$En la pestaña "Usuarios" el administrador da de alta usuarios con su rol y resetea contraseñas.$c$, 170),

('bot-whatsapp', 'Asistente de WhatsApp', array['bot','whatsapp','asistente whatsapp','numero autorizado','consultas por whatsapp'],
$c$Hay un bot de WhatsApp aparte, para números autorizados, que responde precios de proveedores, comparaciones de costos y dudas técnicas de neumáticos. No se usa desde esta pantalla: si necesitás que autoricen tu número, pedíselo al administrador.$c$, 180)
on conflict (slug) do update set titulo = excluded.titulo, tags = excluded.tags, contenido = excluded.contenido, orden = excluded.orden, actualizado = now();
