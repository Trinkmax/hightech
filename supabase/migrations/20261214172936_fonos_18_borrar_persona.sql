-- fonOS 18 — Borrar los datos de una persona
--
-- Cuando alguien pide que borren sus datos (ver /privacidad), el dueño o un
-- administrador borra su ficha. La base ya dejaba borrar la ficha con sus
-- charlas; faltaban los archivos: el depósito sólo tenía permiso para verlos y
-- subirlos. Alcanza únicamente a los archivos de fonOS y de su organización.

create policy "fonos media: admins borran" on storage.objects for delete to authenticated
  using (
    bucket_id = 'fonos-media'
    and (storage.foldername(name))[1] in (select o::text from fonos_private.my_admin_orgs() o)
  );
