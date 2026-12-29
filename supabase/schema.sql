-- Run once in Supabase > SQL Editor. Then set your organiser PIN (last lines).
-- Tables have row level security with no policies: the app can only use the functions below.

create extension if not exists pgcrypto with schema extensions;

create table if not exists ff_players (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  approved boolean not null default false,
  removed boolean not null default false,
  name text not null check (char_length(name) between 3 and 80),
  mobile text not null unique check (mobile ~ '^[1-9][0-9]{7,14}$')
);
create table if not exists ff_sessions (
  date date primary key check (extract(isodow from date) in (5, 6)),
  hours numeric(4,2) not null check (hours between 0 and 24),
  misc numeric(10,2) not null default 0 check (misc >= 0)
);
create table if not exists ff_votes (
  player_id uuid not null references ff_players(id),
  date date not null check (extract(isodow from date) in (5, 6)),
  playing boolean not null,
  primary key (player_id, date)
);
create table if not exists ff_payments (
  id bigint generated always as identity primary key,
  player_id uuid not null references ff_players(id),
  amount numeric(10,2) not null check (amount <> 0),
  date date not null
);
create table if not exists ff_settings (
  id boolean primary key default true check (id),
  pin_hash text not null
);

-- Upgrade from the earlier one-time-code version of this script (does nothing on a new project).
alter table ff_players add column if not exists token uuid not null unique default gen_random_uuid();
alter table ff_players add column if not exists removed boolean not null default false;
drop function if exists ff_sign_in(text), ff_get_state(text), ff_vote(date, boolean), ff_player_id(), ff_phone();

alter table ff_players  enable row level security;
alter table ff_sessions enable row level security;
alter table ff_votes    enable row level security;
alter table ff_payments enable row level security;
alter table ff_settings enable row level security;

create or replace function ff_today() returns date language sql stable as
$$ select (now() at time zone 'Asia/Riyadh')::date $$;

create or replace function ff_check_pin(p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from ff_settings where pin_hash = crypt(p_pin, pin_hash)) then
    perform pg_sleep(1);
    raise exception 'Wrong organiser PIN.';
  end if;
end $$;

create or replace function ff_player_id(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from ff_players where token = p_token;
  if v_id is null then raise exception 'Please sign in again.'; end if;
  return v_id;
end $$;

create or replace function ff_sign_in(p_name text, p_mobile text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v ff_players;
begin
  insert into ff_players (name, mobile) values (trim(p_name), p_mobile)
  on conflict (mobile) do nothing;
  select * into v from ff_players where mobile = p_mobile;
  if lower(v.name) <> lower(trim(p_name)) then
    raise exception 'This number is registered under a different name.';
  end if;
  -- A removed player who signs up again waits for approval.
  update ff_players set removed = false where id = v.id and removed;
  return v.token;
end $$;

create or replace function ff_get_state(p_token uuid, p_pin text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_me uuid := ff_player_id(p_token); v_admin boolean := false; v_ok boolean;
begin
  if p_pin is not null then perform ff_check_pin(p_pin); v_admin := true; end if;
  select approved into v_ok from ff_players where id = v_me;
  if not (v_ok or v_admin) then
    return json_build_object(
      'me', v_me, 'isAdmin', false, 'approved', false,
      'players', (select json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile, 'approved', approved, 'removed', removed))
                  from ff_players where id = v_me),
      'sessions', '[]'::json, 'votes', '[]'::json, 'payments', '[]'::json);
  end if;
  return json_build_object(
    'me', v_me,
    'isAdmin', v_admin,
    'approved', v_ok,
    'players', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile, 'approved', approved, 'removed', removed)), '[]')
                from ff_players where v_admin or approved),
    'sessions', (select coalesce(json_agg(json_build_object('date', date, 'hours', hours, 'misc', misc)), '[]') from ff_sessions),
    'votes', (select coalesce(json_agg(json_build_object('playerId', player_id, 'date', date, 'playing', playing)), '[]') from ff_votes),
    'payments', (select coalesce(json_agg(json_build_object('id', id, 'playerId', player_id, 'amount', amount, 'date', date)), '[]')
                 from ff_payments where v_admin or player_id = v_me)
  );
end $$;

create or replace function ff_vote(p_token uuid, p_date date, p_playing boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := ff_player_id(p_token);
begin
  if not (select approved from ff_players where id = v_me) then
    raise exception 'Waiting for organiser approval.';
  end if;
  if p_date < ff_today() or p_date > ff_today() + 13 or extract(isodow from p_date) not in (5, 6) then
    raise exception 'Voting is closed for that day.';
  end if;
  insert into ff_votes (player_id, date, playing) values (v_me, p_date, p_playing)
  on conflict (player_id, date) do update set playing = excluded.playing;
end $$;

create or replace function ff_set_hours(p_pin text, p_date date, p_hours numeric, p_misc numeric default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  insert into ff_sessions (date, hours, misc) values (p_date, p_hours, p_misc)
  on conflict (date) do update set hours = excluded.hours, misc = excluded.misc;
end $$;

create or replace function ff_add_payment(p_pin text, p_player uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  insert into ff_payments (player_id, amount, date) values (p_player, p_amount, ff_today());
end $$;

create or replace function ff_approve(p_pin text, p_player uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  update ff_players set approved = true where id = p_player and not removed;
end $$;

-- Past games and payments are kept, so other players' dues do not change.
-- A player with neither is deleted. A new token signs the player out.
drop function if exists ff_reject(text, uuid);
create or replace function ff_remove_player(p_pin text, p_player uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  delete from ff_votes where player_id = p_player and (date >= ff_today() or not playing);
  update ff_players set approved = false, removed = true, token = gen_random_uuid() where id = p_player;
  delete from ff_players p where p.id = p_player
    and not exists (select 1 from ff_votes where player_id = p.id)
    and not exists (select 1 from ff_payments where player_id = p.id);
end $$;

-- An amount of 0 removes the payment.
create or replace function ff_update_payment(p_pin text, p_id bigint, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  if p_amount = 0 then
    delete from ff_payments where id = p_id;
  else
    update ff_payments set amount = p_amount where id = p_id;
  end if;
  if not found then raise exception 'Payment not found.'; end if;
end $$;

-- The app signs in without a Supabase login, so it calls these as "anon".
grant execute on function
  ff_sign_in(text, text), ff_get_state(uuid, text), ff_vote(uuid, date, boolean),
  ff_set_hours(text, date, numeric, numeric), ff_add_payment(text, uuid, numeric),
  ff_approve(text, uuid), ff_remove_player(text, uuid), ff_update_payment(text, bigint, numeric)
  to anon, authenticated;

-- Internal helpers must not be callable from the app.
revoke execute on function ff_check_pin(text), ff_player_id(uuid) from public, anon, authenticated;

-- Set the organiser PIN: replace the text below (use 8+ characters), then run.
-- insert into ff_settings (pin_hash)
-- values (extensions.crypt('CHANGE-ME-LONG-PIN', extensions.gen_salt('bf')))
-- on conflict (id) do update set pin_hash = excluded.pin_hash;
