-- Run once in Supabase > SQL Editor to add player removal to an existing project.

alter table ff_players add column if not exists removed boolean not null default false;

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

grant execute on function ff_remove_player(text, uuid) to anon, authenticated;
