-- Run once in Supabase > SQL Editor. Then set your organiser PIN (last lines).
-- Sign-in is by SMS one-time code: enable Authentication > Sign In / Providers > Phone
-- and connect an SMS provider. Players are identified by the verified number in their login.
-- Tables have row level security with no policies: the app can only use the functions below.

create extension if not exists pgcrypto with schema extensions;

create table if not exists ff_players (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 80),
  mobile text not null unique check (mobile ~ '^[1-9][0-9]{7,14}$')
);
create table if not exists ff_sessions (
  date date primary key check (extract(isodow from date) in (5, 6)),
  hours numeric(4,2) not null check (hours between 0 and 24)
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

-- The caller's mobile number, only if this login was made with a one-time code.
create or replace function ff_phone() returns text language plpgsql stable as $$
declare v_phone text := regexp_replace(coalesce(auth.jwt() ->> 'phone', ''), '[^0-9]', '', 'g');
begin
  if v_phone = '' or not coalesce(auth.jwt() -> 'amr' @> '[{"method":"otp"}]', false) then
    raise exception 'Please sign in again.';
  end if;
  return v_phone;
end $$;

create or replace function ff_player_id() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from ff_players where mobile = ff_phone();
  if v_id is null then raise exception 'Please sign in again.'; end if;
  return v_id;
end $$;

create or replace function ff_sign_in(p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare v_phone text := ff_phone(); v_name text;
begin
  insert into ff_players (name, mobile) values (trim(p_name), v_phone)
  on conflict (mobile) do nothing;
  select name into v_name from ff_players where mobile = v_phone;
  if lower(v_name) <> lower(trim(p_name)) then
    raise exception 'This number is registered under a different name.';
  end if;
end $$;

create or replace function ff_get_state(p_pin text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_me uuid := ff_player_id(); v_admin boolean := false;
begin
  if p_pin is not null then perform ff_check_pin(p_pin); v_admin := true; end if;
  return json_build_object(
    'me', v_me,
    'isAdmin', v_admin,
    'players', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile)), '[]') from ff_players),
    'sessions', (select coalesce(json_agg(json_build_object('date', date, 'hours', hours)), '[]') from ff_sessions),
    'votes', (select coalesce(json_agg(json_build_object('playerId', player_id, 'date', date, 'playing', playing)), '[]') from ff_votes),
    'payments', (select coalesce(json_agg(json_build_object('playerId', player_id, 'amount', amount, 'date', date)), '[]')
                 from ff_payments where v_admin or player_id = v_me)
  );
end $$;

create or replace function ff_vote(p_date date, p_playing boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := ff_player_id();
begin
  if p_date < ff_today() or p_date > ff_today() + 13 or extract(isodow from p_date) not in (5, 6) then
    raise exception 'Voting is closed for that day.';
  end if;
  insert into ff_votes (player_id, date, playing) values (v_me, p_date, p_playing)
  on conflict (player_id, date) do update set playing = excluded.playing;
end $$;

create or replace function ff_set_hours(p_pin text, p_date date, p_hours numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_player_id();
  perform ff_check_pin(p_pin);
  insert into ff_sessions (date, hours) values (p_date, p_hours)
  on conflict (date) do update set hours = excluded.hours;
end $$;

create or replace function ff_add_payment(p_pin text, p_player uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_player_id();
  perform ff_check_pin(p_pin);
  insert into ff_payments (player_id, amount, date) values (p_player, p_amount, ff_today());
end $$;

-- Only OTP-signed-in users may call the app functions; helpers are internal.
revoke execute on function
  ff_check_pin(text), ff_phone(), ff_player_id(), ff_sign_in(text), ff_get_state(text),
  ff_vote(date, boolean), ff_set_hours(text, date, numeric), ff_add_payment(text, uuid, numeric)
  from public, anon, authenticated;
grant execute on function
  ff_sign_in(text), ff_get_state(text), ff_vote(date, boolean),
  ff_set_hours(text, date, numeric), ff_add_payment(text, uuid, numeric)
  to authenticated;

-- Set the organiser PIN: replace the text below (use 8+ characters), then run.
-- insert into ff_settings (pin_hash)
-- values (extensions.crypt('CHANGE-ME-LONG-PIN', extensions.gen_salt('bf')))
-- on conflict (id) do update set pin_hash = excluded.pin_hash;
