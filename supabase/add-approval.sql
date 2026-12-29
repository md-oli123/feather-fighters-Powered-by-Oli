-- Adds player approval and payment editing to an existing project.
-- Run once in Supabase > SQL Editor (after add-misc.sql). Current players stay approved.
alter table public.ff_players add column if not exists approved boolean not null default true;
alter table public.ff_players alter column approved set default false;

create or replace function ff_get_state(p_token uuid, p_pin text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_me uuid := ff_player_id(p_token); v_admin boolean := false; v_ok boolean;
begin
  if p_pin is not null then perform ff_check_pin(p_pin); v_admin := true; end if;
  select approved into v_ok from ff_players where id = v_me;
  if not (v_ok or v_admin) then
    return json_build_object(
      'me', v_me, 'isAdmin', false, 'approved', false,
      'players', (select json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile, 'approved', approved))
                  from ff_players where id = v_me),
      'sessions', '[]'::json, 'votes', '[]'::json, 'payments', '[]'::json);
  end if;
  return json_build_object(
    'me', v_me,
    'isAdmin', v_admin,
    'approved', v_ok,
    'players', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile, 'approved', approved)), '[]')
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

create or replace function ff_approve(p_pin text, p_player uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  update ff_players set approved = true where id = p_player;
end $$;

-- Only a player still waiting can be removed.
create or replace function ff_reject(p_pin text, p_player uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ff_check_pin(p_pin);
  delete from ff_players p where p.id = p_player and not p.approved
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

grant execute on function
  ff_get_state(uuid, text), ff_vote(uuid, date, boolean), ff_approve(text, uuid),
  ff_reject(text, uuid), ff_update_payment(text, bigint, numeric)
  to anon, authenticated;
