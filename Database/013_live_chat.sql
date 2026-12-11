-- Phase 07 · Private owner-to-owner B2B messaging.
-- Media bytes live only in the configured private S3 bucket; PostgreSQL stores keys/metadata.
CREATE TABLE live_chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_a_id uuid NOT NULL REFERENCES businesses(id),
  business_b_id uuid NOT NULL REFERENCES businesses(id),
  owner_a_user_id uuid NOT NULL REFERENCES app_users(id),
  owner_b_user_id uuid NOT NULL REFERENCES app_users(id),
  a_last_read_at timestamptz NOT NULL DEFAULT now(),
  b_last_read_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_chat_different_businesses CHECK (business_a_id <> business_b_id),
  CONSTRAINT live_chat_different_people CHECK (owner_a_user_id <> owner_b_user_id),
  CONSTRAINT live_chat_pair_unique UNIQUE (business_a_id, business_b_id, owner_a_user_id, owner_b_user_id),
  CONSTRAINT live_chat_pair_business_unique UNIQUE (business_a_id, business_b_id, id)
);
CREATE INDEX live_chat_conversations_a_idx ON live_chat_conversations(owner_a_user_id, business_a_id, updated_at DESC);
CREATE INDEX live_chat_conversations_b_idx ON live_chat_conversations(owner_b_user_id, business_b_id, updated_at DESC);

CREATE TABLE live_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES live_chat_conversations(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES app_users(id),
  body varchar(5000),
  media_key varchar(512),
  media_name varchar(180),
  media_type varchar(100),
  media_kind varchar(10),
  media_size bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_chat_message_content CHECK (NULLIF(btrim(body), '') IS NOT NULL OR media_key IS NOT NULL),
  CONSTRAINT live_chat_message_media_kind CHECK (media_kind IS NULL OR media_kind IN ('IMAGE', 'VIDEO')),
  CONSTRAINT live_chat_message_media_metadata CHECK (
    (media_key IS NULL AND media_name IS NULL AND media_type IS NULL AND media_kind IS NULL AND media_size IS NULL)
    OR
    (media_key IS NOT NULL AND media_name IS NOT NULL AND media_type IS NOT NULL AND media_kind IS NOT NULL AND media_size BETWEEN 1 AND 26214400)
  )
);
CREATE INDEX live_chat_messages_timeline_idx ON live_chat_messages(conversation_id, created_at, id);

ALTER TABLE live_chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_chat_conversations FORCE ROW LEVEL SECURITY;
ALTER TABLE live_chat_messages FORCE ROW LEVEL SECURITY;

CREATE POLICY live_chat_conversation_participants ON live_chat_conversations
  USING (
    (owner_a_user_id = app_current_user_id() AND business_a_id = app_current_business_id())
    OR (owner_b_user_id = app_current_user_id() AND business_b_id = app_current_business_id())
  )
  WITH CHECK (
    (owner_a_user_id = app_current_user_id() AND business_a_id = app_current_business_id())
    OR (owner_b_user_id = app_current_user_id() AND business_b_id = app_current_business_id())
  );

CREATE POLICY live_chat_message_participants ON live_chat_messages
  USING (EXISTS (
    SELECT 1 FROM live_chat_conversations c WHERE c.id = conversation_id AND (
      (c.owner_a_user_id = app_current_user_id() AND c.business_a_id = app_current_business_id())
      OR (c.owner_b_user_id = app_current_user_id() AND c.business_b_id = app_current_business_id())
    )
  ))
  WITH CHECK (
    sender_user_id = app_current_user_id()
    AND EXISTS (
      SELECT 1 FROM live_chat_conversations c WHERE c.id = conversation_id AND (
        (c.owner_a_user_id = app_current_user_id() AND c.business_a_id = app_current_business_id())
        OR (c.owner_b_user_id = app_current_user_id() AND c.business_b_id = app_current_business_id())
      )
    )
  );
