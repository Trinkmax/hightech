-- Los datos de ejemplo usan los colores que existen de cada modelo (el 17 Pro no
-- viene en negro ni en natural): se corrige el texto de la función ya creada.
do $$
declare d text;
begin
  select pg_get_functiondef('fonos.seed_demo(uuid)'::regprocedure) into d;
  d := replace(d, $a$'iPhone 17 Pro Max 256GB Natural', 'iPhone 17 Pro Max', '256GB', 'Natural'$a$, $b$'iPhone 17 Pro Max 256GB Plata', 'iPhone 17 Pro Max', '256GB', 'Plata'$b$);
  d := replace(d, $a$'iPhone 17 Pro 256GB Negro', 'iPhone 17 Pro', '256GB', 'Negro'$a$, $b$'iPhone 17 Pro 256GB Azul', 'iPhone 17 Pro', '256GB', 'Azul'$b$);
  d := replace(d, 'iPhone 17 Pro 256GB Negro', 'iPhone 17 Pro 256GB Azul');
  d := replace(d, 'Me guardás el 17 Pro Max natural hasta el sábado?', 'Me guardás el 17 Pro Max plata hasta el sábado?');
  d := replace(d, 'Reservó el 17 Pro Max natural con seña', 'Reservó el 17 Pro Max plata con seña');
  execute d;
end $$;
revoke execute on function fonos.seed_demo(uuid) from public, anon;
grant execute on function fonos.seed_demo(uuid) to authenticated, service_role;
