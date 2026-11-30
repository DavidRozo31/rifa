-- =====================================================================
--  RIFA 00-99 · Esquema completo para Supabase
--  Cómo usarlo: Supabase → SQL Editor → New query → pega TODO → Run.
--  Se puede volver a ejecutar sin perder datos.
--
--  ⚠️ ANTES DE EJECUTAR: cambia el correo de la última sección
--     (ADMINISTRADORES) por el correo con el que vas a entrar al panel.
-- =====================================================================

-- ---------- Tablas ----------------------------------------------------

create table if not exists public.admins (
  email text primary key
);

create table if not exists public.settings (
  id              int primary key default 1 check (id = 1),
  titulo          text not null default 'Gran Rifa',
  descripcion     text not null default '',
  premio          text not null default '',
  precio_numero   int  not null default 10000 check (precio_numero >= 0),
  nequi_numero    text not null default '',
  llave           text not null default '',
  titular         text not null default '',
  whatsapp_admin  text not null default '',
  fecha_sorteo    date,
  loteria         text not null default '',
  horas_reserva   int  not null default 24 check (horas_reserva >= 0),
  max_por_compra  int  not null default 10 check (max_por_compra between 1 and 100),
  estado          text not null default 'abierta' check (estado in ('abierta','cerrada','sorteada')),
  numero_ganador  int  check (numero_ganador between 0 and 99),
  ganador_nombre  text,
  updated_at      timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.solicitudes (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  telefono    text not null default '',
  numeros     int[] not null,
  total       int  not null default 0,
  estado      text not null default 'pendiente'
              check (estado in ('pendiente','aprobada','rechazada','vencida')),
  origen      text not null default 'web' check (origen in ('web','manual')),
  created_at  timestamptz not null default now(),
  resuelta_en timestamptz
);
create index if not exists solicitudes_estado_idx on public.solicitudes (estado, created_at desc);
create index if not exists solicitudes_tel_idx on public.solicitudes (telefono);

create table if not exists public.tickets (
  numero         int primary key check (numero between 0 and 99),
  estado         text not null default 'libre' check (estado in ('libre','reservado','vendido')),
  solicitud_id   uuid references public.solicitudes(id) on delete set null,
  actualizado_en timestamptz not null default now()
);
insert into public.tickets (numero)
select generate_series(0, 99) on conflict (numero) do nothing;

-- ---------- Funciones auxiliares -------------------------------------

create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create or replace function public.fmt_numeros(p int[])
returns text language sql immutable as $$
  select coalesce(string_agg(lpad(x::text, 2, '0'), ', ' order by x), '')
  from unnest(p) x;
$$;

-- Libera las reservas que llevan más de "horas_reserva" sin confirmarse.
create or replace function public.liberar_vencidas()
returns int language plpgsql security definer set search_path = public as $$
declare
  h int;
  n int := 0;
begin
  select horas_reserva into h from settings where id = 1;
  if h is null or h <= 0 then
    return 0;
  end if;

  with venc as (
    update solicitudes
       set estado = 'vencida', resuelta_en = now()
     where estado = 'pendiente'
       and created_at < now() - make_interval(hours => h)
    returning id
  )
  update tickets t
     set estado = 'libre', solicitud_id = null, actualizado_en = now()
    from venc
   where t.solicitud_id = venc.id
     and t.estado = 'reservado';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Comprador (público) --------------------------------------

create or replace function public.reservar_numeros(p_nombre text, p_telefono text, p_numeros int[])
returns json language plpgsql security definer set search_path = public as $$
declare
  s          settings;
  v_nombre   text := btrim(coalesce(p_nombre, ''));
  v_tel      text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_nums     int[];
  v_ocupados int[];
  v_pend     int;
  v_id       uuid;
  v_total    int;
begin
  perform liberar_vencidas();

  select * into s from settings where id = 1;
  if s.estado <> 'abierta' then
    raise exception 'La rifa no está recibiendo compras en este momento.';
  end if;

  if char_length(v_nombre) < 3 or char_length(v_nombre) > 80 then
    raise exception 'Escribe tu nombre completo.';
  end if;
  if char_length(v_tel) < 7 or char_length(v_tel) > 15 then
    raise exception 'Escribe un número de celular válido.';
  end if;

  select array_agg(distinct x order by x) into v_nums from unnest(p_numeros) x;
  if v_nums is null or cardinality(v_nums) = 0 then
    raise exception 'Elige al menos un número.';
  end if;
  if exists (select 1 from unnest(v_nums) x where x < 0 or x > 99) then
    raise exception 'Hay un número inválido en tu selección.';
  end if;
  if cardinality(v_nums) > s.max_por_compra then
    raise exception 'Puedes apartar máximo % números por compra.', s.max_por_compra;
  end if;

  select count(*) into v_pend from solicitudes where telefono = v_tel and estado = 'pendiente';
  if v_pend >= 3 then
    raise exception 'Ya tienes 3 compras pendientes por confirmar. Espera a que las confirmemos.';
  end if;

  -- Bloquea los números pedidos para que nadie más los tome al mismo tiempo.
  perform 1 from tickets where numero = any (v_nums) order by numero for update;

  select array_agg(numero order by numero) into v_ocupados
    from tickets where numero = any (v_nums) and estado <> 'libre';
  if v_ocupados is not null then
    raise exception 'Uy, alguien acaba de apartar: %. Elige otros números.', fmt_numeros(v_ocupados);
  end if;

  v_total := cardinality(v_nums) * s.precio_numero;

  insert into solicitudes (nombre, telefono, numeros, total)
  values (v_nombre, v_tel, v_nums, v_total)
  returning id into v_id;

  update tickets
     set estado = 'reservado', solicitud_id = v_id, actualizado_en = now()
   where numero = any (v_nums);

  return json_build_object('id', v_id, 'numeros', v_nums, 'total', v_total);
end $$;

-- ---------- Administrador --------------------------------------------

create or replace function public.aprobar_solicitud(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r      solicitudes;
  v_conf int[];
begin
  if not es_admin() then raise exception 'No autorizado.'; end if;

  select * into r from solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if r.estado = 'aprobada' then return; end if;

  perform 1 from tickets where numero = any (r.numeros) order by numero for update;

  select array_agg(numero order by numero) into v_conf
    from tickets
   where numero = any (r.numeros)
     and estado <> 'libre'
     and solicitud_id is distinct from p_id;
  if v_conf is not null then
    raise exception 'Los números % ya están apartados por otra persona.', fmt_numeros(v_conf);
  end if;

  update tickets
     set estado = 'vendido', solicitud_id = p_id, actualizado_en = now()
   where numero = any (r.numeros);

  update solicitudes set estado = 'aprobada', resuelta_en = now() where id = p_id;
end $$;

create or replace function public.rechazar_solicitud(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado.'; end if;

  update tickets
     set estado = 'libre', solicitud_id = null, actualizado_en = now()
   where solicitud_id = p_id;

  update solicitudes set estado = 'rechazada', resuelta_en = now() where id = p_id;
end $$;

-- Venta en efectivo / por fuera de la web: queda vendida de una vez.
create or replace function public.venta_manual(p_nombre text, p_telefono text, p_numeros int[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s          settings;
  v_nums     int[];
  v_ocupados int[];
  v_id       uuid;
begin
  if not es_admin() then raise exception 'No autorizado.'; end if;
  if char_length(btrim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Escribe el nombre del comprador.';
  end if;

  select * into s from settings where id = 1;
  select array_agg(distinct x order by x) into v_nums from unnest(p_numeros) x where x between 0 and 99;
  if v_nums is null then raise exception 'Elige al menos un número.'; end if;

  perform 1 from tickets where numero = any (v_nums) order by numero for update;
  select array_agg(numero order by numero) into v_ocupados
    from tickets where numero = any (v_nums) and estado <> 'libre';
  if v_ocupados is not null then
    raise exception 'Los números % no están libres.', fmt_numeros(v_ocupados);
  end if;

  insert into solicitudes (nombre, telefono, numeros, total, estado, origen, resuelta_en)
  values (btrim(p_nombre), regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'),
          v_nums, cardinality(v_nums) * s.precio_numero, 'aprobada', 'manual', now())
  returning id into v_id;

  update tickets
     set estado = 'vendido', solicitud_id = v_id, actualizado_en = now()
   where numero = any (v_nums);

  return v_id;
end $$;

-- Libera un solo número (lo quita de la solicitud a la que pertenecía).
create or replace function public.liberar_numero(p_numero int)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sol uuid;
  r     solicitudes;
begin
  if not es_admin() then raise exception 'No autorizado.'; end if;

  select solicitud_id into v_sol from tickets where numero = p_numero for update;
  update tickets
     set estado = 'libre', solicitud_id = null, actualizado_en = now()
   where numero = p_numero;

  if v_sol is not null then
    select * into r from solicitudes where id = v_sol for update;
    if found and p_numero = any (r.numeros) then
      update solicitudes
         set total   = case when cardinality(r.numeros) > 0
                            then r.total - r.total / cardinality(r.numeros) else 0 end,
             numeros = array_remove(r.numeros, p_numero),
             estado  = case when cardinality(r.numeros) <= 1 then 'rechazada' else r.estado end,
             resuelta_en = case when cardinality(r.numeros) <= 1 then now() else r.resuelta_en end
       where id = v_sol;
    end if;
  end if;
end $$;

-- Borra todo y deja la rifa como nueva (la configuración se conserva).
create or replace function public.reiniciar_rifa()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado.'; end if;
  update tickets set estado = 'libre', solicitud_id = null, actualizado_en = now() where true;
  delete from solicitudes where true;
  update settings
     set estado = 'abierta', numero_ganador = null, ganador_nombre = null, updated_at = now()
   where id = 1;
end $$;

-- ---------- Seguridad (RLS) ------------------------------------------

alter table public.admins      enable row level security;
alter table public.settings    enable row level security;
alter table public.tickets     enable row level security;
alter table public.solicitudes enable row level security;

drop policy if exists settings_lectura   on public.settings;
drop policy if exists settings_admin     on public.settings;
drop policy if exists tickets_lectura    on public.tickets;
drop policy if exists tickets_admin      on public.tickets;
drop policy if exists solicitudes_admin  on public.solicitudes;

-- Cualquiera ve la configuración pública y el estado de los 100 números
-- (la tabla tickets NO contiene nombres ni teléfonos).
create policy settings_lectura on public.settings for select using (true);
create policy tickets_lectura  on public.tickets  for select using (true);

-- Solo el administrador edita la configuración, los números y ve las solicitudes.
create policy settings_admin on public.settings for update to authenticated
  using (public.es_admin()) with check (public.es_admin());
create policy tickets_admin on public.tickets for all to authenticated
  using (public.es_admin()) with check (public.es_admin());
create policy solicitudes_admin on public.solicitudes for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- Permisos explícitos (los proyectos nuevos de Supabase ya no los dan por defecto).
grant usage on schema public to anon, authenticated;
revoke all on public.admins from anon, authenticated;
grant select on public.settings, public.tickets to anon, authenticated;
grant update on public.settings to authenticated;
grant select, insert, update, delete on public.tickets, public.solicitudes to authenticated;

revoke execute on function public.reservar_numeros(text, text, int[]) from public;
revoke execute on function public.liberar_vencidas()                 from public;
revoke execute on function public.es_admin()                         from public;
revoke execute on function public.aprobar_solicitud(uuid)            from public;
revoke execute on function public.rechazar_solicitud(uuid)           from public;
revoke execute on function public.venta_manual(text, text, int[])    from public;
revoke execute on function public.liberar_numero(int)                from public;
revoke execute on function public.reiniciar_rifa()                   from public;

grant execute on function public.reservar_numeros(text, text, int[]) to anon, authenticated;
grant execute on function public.liberar_vencidas()                 to anon, authenticated;
grant execute on function public.es_admin()                         to authenticated;
grant execute on function public.aprobar_solicitud(uuid)            to authenticated;
grant execute on function public.rechazar_solicitud(uuid)           to authenticated;
grant execute on function public.venta_manual(text, text, int[])    to authenticated;
grant execute on function public.liberar_numero(int)                to authenticated;
grant execute on function public.reiniciar_rifa()                   to authenticated;

-- ---------- Tiempo real ----------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['tickets', 'settings', 'solicitudes'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- ADMINISTRADORES ------------------------------------------
-- Cambia el correo por el tuyo (el mismo que crees en Authentication → Users).
insert into public.admins (email) values ('admin@rifasolidaria.com')
on conflict (email) do nothing;
