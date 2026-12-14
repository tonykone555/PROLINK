alter table public.prolink_promoter_profiles
 add column contact_phone text not null default '' check (contact_phone='' or contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
 add column expected_pay_cents integer check (expected_pay_cents between 0 and 1000000),
 add column expected_pay_basis text check (expected_pay_basis in ('hour','shift','guest')),
 add column preferred_payment text not null default '' check (preferred_payment in ('','Bank transfer','Other / agree with employer')),
 add constraint prolink_pay_pair check ((expected_pay_cents is null)=(expected_pay_basis is null)),
 add constraint prolink_pay_role check (expected_pay_basis is distinct from 'guest' or account_type='promoter');
grant update(contact_phone,expected_pay_cents,expected_pay_basis,preferred_payment) on public.prolink_promoter_profiles to authenticated;