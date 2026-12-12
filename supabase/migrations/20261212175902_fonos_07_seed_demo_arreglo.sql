-- seed_demo fallaba al crear los proveedores: en PL/pgSQL «returning … into» no acepta
-- un elemento de arreglo (s[1]). Se guarda en una variable simple y después se asigna.
do $$
declare
  def text;
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'fonos' and p.proname = 'seed_demo';
  for i in 1..4 loop
    def := replace(def, format('returning id into s[%s];', i), format('returning id into c; s[%s] := c;', i));
  end loop;
  if position('into s[' in def) > 0 then
    raise exception 'seed_demo: quedó un «into s[…]» sin arreglar';
  end if;
  execute def;
end $$;
