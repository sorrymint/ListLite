alter table public.profiles add column avatar_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
	('profile-picture-staging', 'profile-picture-staging', false, 26214400,
		array['image/jpeg', 'image/png', 'image/webp']),
	('profile-pictures', 'profile-pictures', false, 1048576, array['image/webp']);

create policy "Users can upload their own profile picture staging objects"
on storage.objects for insert to authenticated
with check (
	bucket_id = 'profile-picture-staging'
	and (storage.foldername(name))[1] = (select auth.uid())::text
	and array_length(storage.foldername(name), 1) = 1
	and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
);

create policy "Users can read their own profile picture staging objects"
on storage.objects for select to authenticated
using (
	bucket_id = 'profile-picture-staging'
	and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can delete their own profile picture staging objects"
on storage.objects for delete to authenticated
using (
	bucket_id = 'profile-picture-staging'
	and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users can read visible profile pictures"
on storage.objects for select to authenticated
using (
	bucket_id = 'profile-pictures'
	and exists (select 1 from public.profiles where profiles.avatar_path = objects.name)
);
