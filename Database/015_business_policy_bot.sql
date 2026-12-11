-- Phase 09: Optional per-organization policy bot and isolated policy corpus.
ALTER TABLE support_conversations
  ADD COLUMN IF NOT EXISTS support_mode varchar(12) NOT NULL DEFAULT 'POLICY',
  ADD COLUMN IF NOT EXISTS resolution_score numeric(5,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS escalation_score numeric(5,4) NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_conversations_mode_check') THEN
    ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_mode_check
      CHECK (support_mode IN ('POLICY', 'GENERAL'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_conversations_scores_check') THEN
    ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_scores_check
      CHECK (resolution_score BETWEEN 0 AND 1 AND escalation_score BETWEEN 0 AND 1);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS business_support_settings (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  bot_enabled boolean NOT NULL DEFAULT false,
  policy_source_type varchar(8) NOT NULL DEFAULT 'NONE',
  policy_text text,
  policy_document_name varchar(180),
  policy_document_key varchar(512),
  updated_by uuid REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_support_policy_source_check CHECK (policy_source_type IN ('NONE', 'TEXT', 'PDF')),
  CONSTRAINT business_support_policy_content_check CHECK (
    (policy_source_type = 'NONE' AND COALESCE(policy_text, '') = '' AND policy_document_key IS NULL)
    OR (policy_source_type = 'TEXT' AND length(trim(COALESCE(policy_text, ''))) > 0 AND policy_document_key IS NULL)
    OR (policy_source_type = 'PDF' AND length(trim(COALESCE(policy_text, ''))) > 0 AND policy_document_key IS NOT NULL)
  ),
  CONSTRAINT business_support_bot_requires_policy CHECK (bot_enabled = false OR policy_source_type IN ('TEXT', 'PDF'))
);
CREATE TRIGGER business_support_settings_updated_at
  BEFORE UPDATE ON business_support_settings FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

CREATE TABLE IF NOT EXISTS business_support_policy_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_support_policy_chunk_unique UNIQUE (business_id, chunk_index),
  CONSTRAINT business_support_policy_chunk_length CHECK (length(trim(content)) BETWEEN 1 AND 2000)
);
CREATE INDEX IF NOT EXISTS business_support_policy_chunks_business_idx
  ON business_support_policy_chunks (business_id, chunk_index);

ALTER TABLE business_support_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_support_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE business_support_policy_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_support_policy_chunks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS business_support_settings_tenant_read ON business_support_settings;
CREATE POLICY business_support_settings_tenant_read ON business_support_settings
  FOR SELECT USING (business_id = app_current_business_id());
DROP POLICY IF EXISTS business_support_settings_tenant_insert ON business_support_settings;
CREATE POLICY business_support_settings_tenant_insert ON business_support_settings
  FOR INSERT WITH CHECK (business_id = app_current_business_id());
DROP POLICY IF EXISTS business_support_settings_tenant_update ON business_support_settings;
CREATE POLICY business_support_settings_tenant_update ON business_support_settings
  FOR UPDATE USING (business_id = app_current_business_id())
  WITH CHECK (business_id = app_current_business_id());
DROP POLICY IF EXISTS business_support_policy_chunks_tenant ON business_support_policy_chunks;
CREATE POLICY business_support_policy_chunks_tenant ON business_support_policy_chunks
  FOR SELECT USING (business_id = app_current_business_id());
DROP POLICY IF EXISTS business_support_policy_chunks_insert ON business_support_policy_chunks;
CREATE POLICY business_support_policy_chunks_insert ON business_support_policy_chunks
  FOR INSERT WITH CHECK (business_id = app_current_business_id());
DROP POLICY IF EXISTS business_support_policy_chunks_delete ON business_support_policy_chunks;
CREATE POLICY business_support_policy_chunks_delete ON business_support_policy_chunks
  FOR DELETE USING (business_id = app_current_business_id());

GRANT SELECT ON TABLE business_support_policy_chunks TO karobar_support_reader;
GRANT SELECT (business_id, bot_enabled, updated_at) ON TABLE business_support_settings TO karobar_support_reader;

DROP POLICY IF EXISTS support_customer_business_history_read ON businesses;
CREATE POLICY support_customer_business_history_read ON businesses
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM support_conversations c
     WHERE c.business_id = businesses.id
       AND c.customer_user_id = app_current_user_id()
  ));
