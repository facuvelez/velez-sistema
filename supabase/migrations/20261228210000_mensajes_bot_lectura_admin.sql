-- Pantalla "Mensajes del bot" (/mensajes-bot): el Administrador puede LEER las conversaciones de
-- clientes con el bot y las derivaciones a una persona. Hoy las dos tablas tienen RLS sin
-- políticas, así que solo las ve el bot (service role). Esto no da permiso de escribir ni borrar.
-- whatsapp_messages (mensajes del equipo) ya tiene lectura para Administrator y Administracion.

drop policy if exists "Administrador lee conversaciones del bot" on public.conversaciones_clientes;
create policy "Administrador lee conversaciones del bot" on public.conversaciones_clientes
  for select to authenticated
  using (public.get_current_user_role() = 'Administrator'::public.user_role);

drop policy if exists "Administrador lee derivaciones del bot" on public.derivaciones_clientes;
create policy "Administrador lee derivaciones del bot" on public.derivaciones_clientes
  for select to authenticated
  using (public.get_current_user_role() = 'Administrator'::public.user_role);

-- Para volver atrás:
-- drop policy if exists "Administrador lee conversaciones del bot" on public.conversaciones_clientes;
-- drop policy if exists "Administrador lee derivaciones del bot" on public.derivaciones_clientes;
