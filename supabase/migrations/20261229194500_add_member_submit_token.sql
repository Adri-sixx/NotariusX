alter table public.members
  add column if not exists submit_token text;

update public.members
  set submit_token = replace(gen_random_uuid()::text, '-', '')
  where submit_token is null;

alter table public.members
  alter column submit_token set default replace(gen_random_uuid()::text, '-', '');

create unique index if not exists members_submit_token_key
  on public.members (submit_token);

notify pgrst, 'reload schema';