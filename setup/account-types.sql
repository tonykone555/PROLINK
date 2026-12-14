alter table public.prolink_promoter_profiles
 add column account_type text not null default 'promoter' check (account_type in ('club','promoter','waiter')),
 add column experience text not null default '' check (char_length(experience)<=120),
 add column skills text not null default '' check (char_length(skills)<=250),
 add column business_name text not null default '' check (char_length(business_name)<=120),
 add column business_address text not null default '' check (char_length(business_address)<=220),
 add column business_position text not null default '' check (char_length(business_position)<=60),
 add column business_email text not null default '' check (char_length(business_email)<=254),
 add column website text not null default '' check (char_length(website)<=300);
alter table public.prolink_promoter_profiles alter column languages drop not null, alter column availability drop not null;
alter table public.prolink_promoter_profiles add constraint prolink_account_fields check (
 (account_type in ('promoter','waiter') and languages is not null and availability is not null and business_name='' and business_address='' and business_position='' and business_email='' and website='')
 or (account_type='club' and languages is null and availability is null and char_length(btrim(business_name))>0 and char_length(btrim(business_address))>0 and char_length(btrim(business_position))>0 and char_length(btrim(business_email))>0 and experience='' and skills='')
);
revoke update on public.prolink_promoter_profiles from authenticated;
grant update(display_name,city,languages,bio,availability,experience,skills,business_name,business_address,business_position,business_email,website,updated_at) on public.prolink_promoter_profiles to authenticated;