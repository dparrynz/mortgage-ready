-- Lets a signed-in person delete their own account from the app
-- (audit finding F8: the privacy policy promises this).
--
-- Run once in the Supabase SQL editor, BEFORE the app change that adds the
-- "Delete my account" button goes live. Safe to run again.
--
-- What it does:
--   Adds one function the app calls. It deletes only the account of whoever
--   is signed in (their id comes from their own sign-in token, never from
--   anything they send), so nobody can delete someone else's account. The
--   account's saved scenarios, journey checklist and key dates go with it,
--   because those tables are set to delete their rows with the account.
--   People who aren't signed in can't call it at all.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Check (read-only): should return one row, granted to authenticated only
--   select grantee, privilege_type from information_schema.routine_privileges
--   where routine_schema = 'public' and routine_name = 'delete_my_account'
--     and grantee in ('anon', 'authenticated', 'PUBLIC');
