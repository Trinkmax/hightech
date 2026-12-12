-- Índices para las claves foráneas del negocio (avisos del asesor de rendimiento).
-- Sirven al borrar en cascada y a las búsquedas por proveedor, venta o conversación.
-- Parciales donde la columna casi siempre es nula. No se indexan las referencias a
-- auth.users (quién creó cada fila): sólo se usarían al borrar un usuario.

create index if not exists account_movements_sale_idx        on fonos.account_movements (sale_id) where sale_id is not null;
create index if not exists account_movements_settlement_idx  on fonos.account_movements (settlement_id) where settlement_id is not null;
create index if not exists ai_drafts_org_idx                 on fonos.ai_drafts (org_id);
create index if not exists conversation_tags_tag_idx         on fonos.conversation_tags (tag_id);
create index if not exists conversations_channel_idx         on fonos.conversations (channel_id);
create index if not exists conversations_contact_idx         on fonos.conversations (contact_id);
create index if not exists conversations_supplier_idx        on fonos.conversations (supplier_id) where supplier_id is not null;
create index if not exists payment_plans_account_idx         on fonos.payment_plans (account_id) where account_id is not null;
create index if not exists price_list_items_supplier_idx     on fonos.price_list_items (supplier_id);
create index if not exists price_lists_supplier_idx          on fonos.price_lists (supplier_id, received_at desc);
create index if not exists price_lists_source_idx            on fonos.price_lists (source_id) where source_id is not null;
create index if not exists price_lists_message_idx           on fonos.price_lists (message_id) where message_id is not null;
create index if not exists purchase_order_items_offer_idx    on fonos.purchase_order_items (offer_id) where offer_id is not null;
create index if not exists purchase_order_items_org_idx      on fonos.purchase_order_items (org_id);
create index if not exists purchase_orders_supplier_idx      on fonos.purchase_orders (supplier_id);
create index if not exists sale_items_stock_idx              on fonos.sale_items (stock_item_id) where stock_item_id is not null;
create index if not exists sale_items_supplier_idx           on fonos.sale_items (supplier_id) where supplier_id is not null;
create index if not exists sale_payments_account_idx         on fonos.sale_payments (account_id) where account_id is not null;
create index if not exists sale_payments_org_idx             on fonos.sale_payments (org_id);
create index if not exists sale_payments_plan_idx            on fonos.sale_payments (plan_id) where plan_id is not null;
create index if not exists sale_payments_trade_in_idx        on fonos.sale_payments (trade_in_item_id) where trade_in_item_id is not null;
create index if not exists sales_conversation_idx            on fonos.sales (conversation_id) where conversation_id is not null;
create index if not exists sales_promo_idx                   on fonos.sales (promo_id) where promo_id is not null;
create index if not exists stock_items_reserved_idx          on fonos.stock_items (reserved_for) where reserved_for is not null;
create index if not exists stock_items_sale_idx              on fonos.stock_items (sale_id) where sale_id is not null;
create index if not exists stock_items_supplier_idx          on fonos.stock_items (supplier_id) where supplier_id is not null;
create index if not exists supplier_ledger_supplier_idx      on fonos.supplier_ledger (supplier_id, created_at desc);
create index if not exists supplier_ledger_sale_idx          on fonos.supplier_ledger (sale_id) where sale_id is not null;
create index if not exists supplier_ledger_sale_item_idx     on fonos.supplier_ledger (sale_item_id) where sale_item_id is not null;
create index if not exists supplier_ledger_settlement_idx    on fonos.supplier_ledger (settlement_id) where settlement_id is not null;
create index if not exists supplier_ledger_stock_idx         on fonos.supplier_ledger (stock_item_id) where stock_item_id is not null;
create index if not exists supplier_settlements_account_idx  on fonos.supplier_settlements (account_id) where account_id is not null;
create index if not exists supplier_settlements_supplier_idx on fonos.supplier_settlements (supplier_id, created_at desc);
create index if not exists supplier_sources_conversation_idx on fonos.supplier_sources (conversation_id) where conversation_id is not null;
create index if not exists supplier_sources_supplier_idx     on fonos.supplier_sources (supplier_id);
create index if not exists suppliers_contact_idx             on fonos.suppliers (contact_id) where contact_id is not null;
