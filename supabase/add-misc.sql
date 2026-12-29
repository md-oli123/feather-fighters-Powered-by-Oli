-- Adds miscellaneous expenses to an existing project. Run once in Supabase > SQL Editor.
alter table public.ff_sessions
  add column if not exists misc numeric(10,2) not null default 0 check (misc >= 0);

create or replace function ff_get_state(p_token uuid, p_pin text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_me uuid := ff_player_id(p_token); v_admin boolean := false;
begin
  if p_pin is not null then perform ff_check_pin(p_pin); v_admin := true; end if;
  return json_build_object(
    'me', v_me,
    'isAdmin', v_admin,
    'players', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile)), '[]') from ff_players),
    'sessions', (select coalesce(json_agg(json_build_object('date', date, 'hours', hours, 'misc', misc)), '[]') from ff_sessions),
    'votes', (select coalesce(json_agg(json_build_object('playerId', player_id, 'date', date, 'playing', playing)), '[]') from ff_votes),
    'payments', (select coalesce(json_agg(json_build_object('playerId', player_id, 'amount', amount, 'date', date)), '[]')
                 from ff_payments where v_admin or player_id = v_me)
  );
end $$;

drop function if exists ff_set_hours(text, date, numeric);
create or replace function ff_set_hours(p_pin text, p_date date, p_hours numeric, p_misc numeric default 0) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  insert into ff_sessions (date, hours, misc) values (p_date, p_hours, p_misc)
  on conflict (date) do update set hours = excluded.hours, misc = excluded.misc;
end $$;

grant execute on function
  ff_get_state(uuid, text), ff_set_hours(text, date, numeric, numeric)
  to anon, authenticated;
