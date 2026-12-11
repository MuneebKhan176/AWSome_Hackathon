-- Phase 02 · Core / tenancy (6 tables): businesses, business_branches, app_users,
-- business_memberships, business_settings, audit_logs.
-- Conventions: UUID PKs, TIMESTAMPTZ instants, every tenant-owned table carries business_id
-- and UNIQUE (business_id, id) so children use tenant-aware composite foreign keys.

CREATE OR REPLACE FUNCTION app_set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Transaction-local tenant context set by the API (see backend/src/platform/database).
CREATE OR REPLACE FUNCTION app_current_business_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.business_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE TABLE businesses (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             varchar(80)  NOT NULL,
  display_name     varchar(160) NOT NULL,
  legal_name       varchar(200),
  business_type    varchar(40)  NOT NULL DEFAULT 'RETAIL',
  default_currency char(3)      NOT NULL DEFAULT 'PKR',
  timezone         varchar(64)  NOT NULL DEFAULT 'Asia/Karachi',
  status           varchar(20)  NOT NULL DEFAULT 'ACTIVE',
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT businesses_slug_unique UNIQUE (slug),
  CONSTRAINT businesses_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT businesses_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  CONSTRAINT businesses_type_check CHECK (business_type IN ('RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'))
);

CREATE TABLE business_branches (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    uuid NOT NULL REFERENCES businesses (id),
  branch_code    varchar(32)  NOT NULL,
  name           varchar(120) NOT NULL,
  address_line_1 varchar(200),
  address_line_2 varchar(200),
  city           varchar(100),
  province       varchar(100),
  postal_code    varchar(20),
  phone          varchar(32),
  timezone       varchar(64)  NOT NULL DEFAULT 'Asia/Karachi',
  is_primary     boolean      NOT NULL DEFAULT false,
  status         varchar(20)  NOT NULL DEFAULT 'ACTIVE',
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT business_branches_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT business_branches_code_unique UNIQUE (business_id, branch_code),
  CONSTRAINT business_branches_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))
);
CREATE UNIQUE INDEX business_branches_one_primary ON business_branches (business_id) WHERE is_primary;

-- Local profile for the existing auth system. No passwords or tokens here:
-- auth_subject is the immutable JWT `sub` (users.id from the existing auth tables).
CREATE TABLE app_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_subject  varchar(255) NOT NULL,
  email         varchar(254),
  full_name     varchar(160) NOT NULL,
  phone         varchar(32),
  status        varchar(20)  NOT NULL DEFAULT 'ACTIVE',
  last_login_at timestamptz,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT app_users_auth_subject_unique UNIQUE (auth_subject),
  CONSTRAINT app_users_status_check CHECK (status IN ('ACTIVE', 'DISABLED'))
);

CREATE TABLE business_memberships (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  user_id     uuid NOT NULL REFERENCES app_users (id),
  branch_id   uuid,
  role_code   varchar(24) NOT NULL,
  status      varchar(20) NOT NULL DEFAULT 'ACTIVE',
  invited_by  uuid REFERENCES app_users (id),
  joined_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_memberships_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT business_memberships_user_unique UNIQUE (business_id, user_id),
  CONSTRAINT business_memberships_branch_fk FOREIGN KEY (business_id, branch_id) REFERENCES business_branches (business_id, id),
  CONSTRAINT business_memberships_role_check CHECK (role_code IN ('OWNER', 'MANAGER', 'CASHIER', 'STAFF')),
  CONSTRAINT business_memberships_status_check CHECK (status IN ('ACTIVE', 'INVITED', 'SUSPENDED', 'REMOVED'))
);
CREATE INDEX business_memberships_user_idx ON business_memberships (user_id, status);

CREATE TABLE business_settings (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id                 uuid NOT NULL REFERENCES businesses (id),
  currency                    char(3)       NOT NULL DEFAULT 'PKR',
  timezone                    varchar(64)   NOT NULL DEFAULT 'Asia/Karachi',
  locale                      varchar(12)   NOT NULL DEFAULT 'en-PK',
  daily_close_time            time          NOT NULL DEFAULT '22:00',
  default_credit_days         integer       NOT NULL DEFAULT 0,
  default_low_stock_threshold numeric(18,3) NOT NULL DEFAULT 0,
  allow_negative_stock        boolean       NOT NULL DEFAULT false,
  preferences                 jsonb         NOT NULL DEFAULT '{}'::jsonb,
  created_at                  timestamptz   NOT NULL DEFAULT now(),
  updated_at                  timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT business_settings_business_unique UNIQUE (business_id),
  CONSTRAINT business_settings_credit_days_check CHECK (default_credit_days BETWEEN 0 AND 365),
  CONSTRAINT business_settings_threshold_check CHECK (default_low_stock_threshold >= 0),
  CONSTRAINT business_settings_preferences_check CHECK (jsonb_typeof(preferences) = 'object')
);

-- Append-only for the runtime role (INSERT/SELECT grants only, see 006).
CREATE TABLE audit_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses (id),
  actor_user_id   uuid REFERENCES app_users (id),
  action_key      varchar(80)  NOT NULL,
  entity_type     varchar(80)  NOT NULL,
  entity_id       uuid,
  before_snapshot jsonb,
  after_snapshot  jsonb,
  reason          text,
  request_id      varchar(100),
  correlation_id  varchar(100),
  occurred_at     timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_business_time_idx ON audit_logs (business_id, occurred_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs (business_id, entity_type, entity_id);

CREATE TRIGGER businesses_updated_at BEFORE UPDATE ON businesses FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER business_branches_updated_at BEFORE UPDATE ON business_branches FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER app_users_updated_at BEFORE UPDATE ON app_users FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER business_memberships_updated_at BEFORE UPDATE ON business_memberships FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER business_settings_updated_at BEFORE UPDATE ON business_settings FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
