-- KokoHub — private media bucket (activity photos, logos, student photos).
-- Object path convention: {school_id}/{kind}/{yyyy}/{uuid}.jpg
-- Access is decided from the first path segment, so a school can never read
-- another school's files. The bucket is private: the app uses signed URLs.

create function app.try_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when invalid_text_representation then
  return null;
end $$;
grant execute on function app.try_uuid(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-media', 'school-media', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy media_read on storage.objects for select to authenticated
  using (bucket_id = 'school-media'
         and app.is_member(app.try_uuid((storage.foldername(name))[1])));

create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'school-media'
              and app.is_member(app.try_uuid((storage.foldername(name))[1])));

create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'school-media'
         and (owner_id = (select auth.uid())::text
              or app.is_staff(app.try_uuid((storage.foldername(name))[1]))));
