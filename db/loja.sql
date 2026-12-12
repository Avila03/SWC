-- Loja Swamp Chill · tabelas de pedidos no MySQL/MariaDB do Hostinger (aplicado pelo app ao iniciar; idempotente).
-- Valores em centavos (BRL). Datas e horas em UTC. As funções transacionais estão em lib/db-server.js.

CREATE TABLE IF NOT EXISTS swc_orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_reference VARCHAR(40) NOT NULL,
  checkout_idempotency_key VARCHAR(80) NOT NULL,
  environment VARCHAR(12) NOT NULL DEFAULT 'test',
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  customer_name VARCHAR(200) NULL,
  customer_email VARCHAR(255) NULL,
  customer_phone VARCHAR(40) NULL,
  customer_document VARCHAR(20) NULL,
  shipping_address LONGTEXT NULL,
  shipping_postal_code VARCHAR(12) NULL,
  shipping_service_code VARCHAR(60) NULL,
  shipping_service_name VARCHAR(120) NULL,
  shipping_quote_expires_at DATETIME(3) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'BRL',
  subtotal_cents BIGINT NOT NULL DEFAULT 0,
  shipping_cents BIGINT NOT NULL DEFAULT 0,
  discount_cents BIGINT NOT NULL DEFAULT 0,
  total_cents BIGINT NOT NULL DEFAULT 0,
  paid_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY swc_orders_order_reference_key (order_reference),
  UNIQUE KEY swc_orders_checkout_idempotency_key_key (checkout_idempotency_key),
  KEY swc_orders_status_created_idx (status, created_at),
  KEY swc_orders_email_created_idx (customer_email, created_at),
  CONSTRAINT swc_orders_env_chk CHECK (environment IN ('test','production')),
  CONSTRAINT swc_orders_status_chk CHECK (status IN ('draft','awaiting_payment','paid','production_pending','in_production','shipped','delivered','cancelled','refunded','failed')),
  CONSTRAINT swc_orders_total_chk CHECK (total_cents >= 0 AND total_cents = subtotal_cents + shipping_cents - discount_cents)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_order_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  gubo_product_code VARCHAR(80) NOT NULL,
  gubo_variant_sku VARCHAR(120) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  color_name VARCHAR(100) NULL,
  size_label VARCHAR(40) NULL,
  quantity INT NOT NULL,
  unit_price_cents BIGINT NOT NULL,
  line_total_cents BIGINT AS (quantity * unit_price_cents) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY swc_order_items_order_sku_key (order_id, gubo_variant_sku),
  CONSTRAINT swc_order_items_qty_chk CHECK (quantity >= 1 AND quantity <= 20),
  CONSTRAINT swc_order_items_price_chk CHECK (unit_price_cents > 0),
  CONSTRAINT swc_order_items_order_fk FOREIGN KEY (order_id) REFERENCES swc_orders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_payments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  provider VARCHAR(20) NOT NULL DEFAULT 'mercado_pago',
  method VARCHAR(10) NOT NULL DEFAULT 'pix',
  environment VARCHAR(12) NOT NULL DEFAULT 'test',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  amount_cents BIGINT NOT NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  provider_payment_id VARCHAR(80) NULL,
  provider_order_id VARCHAR(80) NULL,
  expires_at DATETIME(3) NULL,
  approved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY swc_payments_idempotency_key_key (idempotency_key),
  UNIQUE KEY swc_payments_provider_payment_id_key (provider_payment_id),
  KEY swc_payments_provider_order_idx (provider_order_id),
  KEY swc_payments_order_idx (order_id, created_at),
  KEY swc_payments_status_created_idx (status, created_at),
  CONSTRAINT swc_payments_amount_chk CHECK (amount_cents > 0),
  CONSTRAINT swc_payments_status_chk CHECK (status IN ('pending','in_process','approved','rejected','cancelled','refunded','charged_back','failed')),
  CONSTRAINT swc_payments_order_fk FOREIGN KEY (order_id) REFERENCES swc_orders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_fulfillments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  provider VARCHAR(10) NOT NULL DEFAULT 'gubo',
  environment VARCHAR(12) NOT NULL DEFAULT 'test',
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  gubo_reference VARCHAR(40) NOT NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  gubo_order_id VARCHAR(80) NULL,
  tracking_code VARCHAR(80) NULL,
  tracking_url VARCHAR(500) NULL,
  carrier VARCHAR(80) NULL,
  last_synced_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY swc_fulfillments_order_id_key (order_id),
  UNIQUE KEY swc_fulfillments_gubo_reference_key (gubo_reference),
  UNIQUE KEY swc_fulfillments_idempotency_key_key (idempotency_key),
  UNIQUE KEY swc_fulfillments_gubo_order_id_key (gubo_order_id),
  KEY swc_fulfillments_status_idx (status, updated_at),
  CONSTRAINT swc_fulfillments_status_chk CHECK (status IN ('pending','submitted','awaiting_production_payment','confirmed','in_production','shipped','delivered','cancelled','failed')),
  CONSTRAINT swc_fulfillments_order_fk FOREIGN KEY (order_id) REFERENCES swc_orders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_webhook_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  provider VARCHAR(20) NOT NULL,
  external_event_key VARCHAR(200) NOT NULL,
  event_type VARCHAR(60) NULL,
  processing_status VARCHAR(12) NOT NULL DEFAULT 'received',
  order_id CHAR(36) NULL,
  payload_sha256 CHAR(64) NULL,
  failure_code VARCHAR(60) NULL,
  received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  processed_at DATETIME(3) NULL,
  UNIQUE KEY swc_webhook_events_provider_key (provider, external_event_key),
  KEY swc_webhook_events_status_idx (processing_status, received_at),
  CONSTRAINT swc_webhook_events_status_chk CHECK (processing_status IN ('received','processing','processed','failed','ignored')),
  CONSTRAINT swc_webhook_events_order_fk FOREIGN KEY (order_id) REFERENCES swc_orders(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_order_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  source VARCHAR(20) NOT NULL,
  event_type VARCHAR(60) NOT NULL,
  event_data LONGTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY swc_order_events_order_created_idx (order_id, created_at),
  CONSTRAINT swc_order_events_source_chk CHECK (source IN ('swc','mercado_pago','gubo','system')),
  CONSTRAINT swc_order_events_order_fk FOREIGN KEY (order_id) REFERENCES swc_orders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Contas de cliente (e-mail e senha; código por e-mail só para confirmar o e-mail e redefinir a senha) ----------
-- Os pedidos de uma conta são os feitos com o mesmo e-mail (o código prova que a pessoa é dona dele).
-- Cartão nunca é guardado aqui.

CREATE TABLE IF NOT EXISTS swc_customers (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  name VARCHAR(200) NULL,
  phone VARCHAR(40) NULL,
  document VARCHAR(20) NULL,
  preferred_payment VARCHAR(10) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_login_at DATETIME(3) NULL,
  UNIQUE KEY swc_customers_email_key (email),
  CONSTRAINT swc_customers_pay_chk CHECK (preferred_payment IS NULL OR preferred_payment IN ('pix','card'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_customer_addresses (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  label VARCHAR(40) NULL,
  postal_code VARCHAR(12) NOT NULL,
  street VARCHAR(160) NOT NULL,
  number VARCHAR(20) NOT NULL,
  complement VARCHAR(80) NULL,
  district VARCHAR(100) NOT NULL,
  city VARCHAR(100) NOT NULL,
  state CHAR(2) NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY swc_customer_addresses_customer_idx (customer_id),
  CONSTRAINT swc_customer_addresses_customer_fk FOREIGN KEY (customer_id) REFERENCES swc_customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_login_codes (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY swc_login_codes_email_created_idx (email, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swc_sessions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NULL,
  UNIQUE KEY swc_sessions_token_key (token_hash),
  KEY swc_sessions_customer_idx (customer_id),
  CONSTRAINT swc_sessions_customer_fk FOREIGN KEY (customer_id) REFERENCES swc_customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Senha da conta (scrypt com sal próprio); travas contra tentativas repetidas.
CREATE TABLE IF NOT EXISTS swc_customer_credentials (
  customer_id CHAR(36) NOT NULL PRIMARY KEY,
  password_hash VARCHAR(255) NOT NULL,
  failed_logins INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT swc_customer_credentials_customer_fk FOREIGN KEY (customer_id) REFERENCES swc_customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cupom usado em cada pedido (os cupons são cadastrados no SWC Central, tabela central_cupons).
CREATE TABLE IF NOT EXISTS swc_order_coupons (
  order_id CHAR(36) NOT NULL PRIMARY KEY,
  coupon_id CHAR(36) NOT NULL,
  coupon_code VARCHAR(30) NOT NULL,
  discount_cents INT NOT NULL DEFAULT 0,
  shipping_discount_cents INT NOT NULL DEFAULT 0,
  customer_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY swc_order_coupons_coupon_idx (coupon_id),
  CONSTRAINT swc_order_coupons_order_fk FOREIGN KEY (order_id) REFERENCES swc_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
