-- Phase 08 · Customer support, AI knowledge sources and human inbox.
-- The AI service reads only explicitly granted tables; all conversation writes stay in the API.
CREATE TABLE IF NOT EXISTS support_faqs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug varchar(100) NOT NULL UNIQUE,
 question varchar(240) NOT NULL, answer text NOT NULL, keywords text[] NOT NULL DEFAULT '{}',
 is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS support_knowledge_chunks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug varchar(120) NOT NULL UNIQUE,
 title varchar(240) NOT NULL, category varchar(80) NOT NULL, content text NOT NULL,
 tags text[] NOT NULL DEFAULT '{}', embedding jsonb, is_active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT support_knowledge_embedding_array CHECK (embedding IS NULL OR jsonb_typeof(embedding) = 'array')
);
CREATE TABLE IF NOT EXISTS support_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id),
 customer_user_id uuid NOT NULL REFERENCES app_users(id), order_id uuid, subject varchar(200) NOT NULL,
 category varchar(80) NOT NULL DEFAULT 'GENERAL', priority varchar(16) NOT NULL DEFAULT 'NORMAL',
 status varchar(20) NOT NULL DEFAULT 'AI_HANDLED', escalation_recommended boolean NOT NULL DEFAULT false,
 human_requested_at timestamptz, assigned_user_id uuid REFERENCES app_users(id), resolved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT support_conversations_business_id_unique UNIQUE (business_id, id),
 CONSTRAINT support_conversations_priority_check CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
 CONSTRAINT support_conversations_status_check CHECK (status IN ('AI_HANDLED', 'WAITING_HUMAN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'))
);
CREATE INDEX IF NOT EXISTS support_conversations_business_queue_idx ON support_conversations (business_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_customer_idx ON support_conversations (customer_user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_conversations_order_idx ON support_conversations (business_id, order_id) WHERE order_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS support_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
 sender_type varchar(12) NOT NULL, sender_user_id uuid REFERENCES app_users(id), body varchar(5000) NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT support_messages_sender_check CHECK (sender_type IN ('CUSTOMER', 'AI', 'BUSINESS', 'SYSTEM')),
 CONSTRAINT support_messages_body_check CHECK (length(trim(body)) BETWEEN 1 AND 5000),
 CONSTRAINT support_messages_metadata_check CHECK (jsonb_typeof(metadata) = 'object')
);
CREATE INDEX IF NOT EXISTS support_messages_timeline_idx ON support_messages (conversation_id, created_at, id);
CREATE TRIGGER support_faqs_updated_at BEFORE UPDATE ON support_faqs FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER support_conversations_updated_at BEFORE UPDATE ON support_conversations FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

ALTER TABLE support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_conversations FORCE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_conversations_customer_read ON support_conversations;
CREATE POLICY support_conversations_customer_read ON support_conversations FOR SELECT USING (customer_user_id = app_current_user_id());
DROP POLICY IF EXISTS support_conversations_customer_insert ON support_conversations;
CREATE POLICY support_conversations_customer_insert ON support_conversations FOR INSERT WITH CHECK (
 customer_user_id = app_current_user_id() AND EXISTS (
  SELECT 1 FROM businesses b JOIN business_settings s ON s.business_id = b.id
  WHERE b.id = support_conversations.business_id AND b.status = 'ACTIVE'
    AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'
 )
);
DROP POLICY IF EXISTS support_conversations_customer_update ON support_conversations;
CREATE POLICY support_conversations_customer_update ON support_conversations FOR UPDATE
 USING (customer_user_id = app_current_user_id()) WITH CHECK (customer_user_id = app_current_user_id());
DROP POLICY IF EXISTS support_conversations_business_read ON support_conversations;
CREATE POLICY support_conversations_business_read ON support_conversations FOR SELECT USING (business_id = app_current_business_id());
DROP POLICY IF EXISTS support_conversations_business_insert ON support_conversations;
CREATE POLICY support_conversations_business_insert ON support_conversations FOR INSERT WITH CHECK (business_id = app_current_business_id());
DROP POLICY IF EXISTS support_conversations_business_update ON support_conversations;
CREATE POLICY support_conversations_business_update ON support_conversations FOR UPDATE
 USING (business_id = app_current_business_id()) WITH CHECK (business_id = app_current_business_id());

DROP POLICY IF EXISTS support_messages_customer_read ON support_messages;
CREATE POLICY support_messages_customer_read ON support_messages FOR SELECT USING (EXISTS (
 SELECT 1 FROM support_conversations c WHERE c.id = support_messages.conversation_id AND c.customer_user_id = app_current_user_id()
));
DROP POLICY IF EXISTS support_messages_customer_insert ON support_messages;
CREATE POLICY support_messages_customer_insert ON support_messages FOR INSERT WITH CHECK (
 sender_type = 'CUSTOMER' AND sender_user_id = app_current_user_id() AND EXISTS (
  SELECT 1 FROM support_conversations c WHERE c.id = support_messages.conversation_id AND c.customer_user_id = app_current_user_id()
 )
);
DROP POLICY IF EXISTS support_messages_business_read ON support_messages;
CREATE POLICY support_messages_business_read ON support_messages FOR SELECT USING (EXISTS (
 SELECT 1 FROM support_conversations c WHERE c.id = support_messages.conversation_id AND c.business_id = app_current_business_id()
));
DROP POLICY IF EXISTS support_messages_business_insert ON support_messages;
CREATE POLICY support_messages_business_insert ON support_messages FOR INSERT WITH CHECK (
 sender_type = 'BUSINESS' AND sender_user_id = app_current_user_id() AND EXISTS (
  SELECT 1 FROM support_conversations c WHERE c.id = support_messages.conversation_id AND c.business_id = app_current_business_id()
 )
);

-- The deployment bootstrap sets LOGIN and a secret password after migrations.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'karobar_support_reader') THEN
  CREATE ROLE karobar_support_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
 END IF;
END $$;
GRANT CONNECT ON DATABASE postgres TO karobar_support_reader;
GRANT USAGE ON SCHEMA public TO karobar_support_reader;
GRANT SELECT ON TABLE business_transactions, support_faqs, support_knowledge_chunks TO karobar_support_reader;

INSERT INTO support_faqs (slug, question, answer, keywords) VALUES
('create-workspace', 'How do I create a business workspace?', 'Sign in with a Business account. When no workspace exists, Karobar shows the Create your business form. Enter the business name, type, currency, timezone and primary branch. The creator becomes its Owner.', ARRAY['create','business','workspace','register','onboarding','owner']),
('invite-team', 'How do I invite staff to my organization?', 'Open Workspace options → Team & access. Enter the email address of an existing Karobar account, choose MANAGER, CASHIER or STAFF, optionally select a branch, and add the member. The person must already have registered.', ARRAY['invite','team','staff','member','employee','role','access']),
('manage-products', 'How do I add or edit products?', 'Open Catalog → Products and choose Add product. Complete the SKU, product name, unit, selling price and inventory settings. Managers and Owners can create or edit catalogue records. Use product actions to adjust stock or review price history.', ARRAY['product','catalog','catalogue','sku','add','edit','listing','item']),
('stock-control', 'How do I update inventory?', 'Open Catalog → Products, find the product and choose Adjust stock. Select Add or Remove, enter the quantity and a reason, then save. The current stock value updates in the catalogue and overview.', ARRAY['stock','inventory','quantity','adjust','warehouse','low stock']),
('publish-store', 'How do I make my organization visible in Discover?', 'Open Workspace options → Business profile and enable the public store/profile setting. Add a clear description and city, then publish. Only active businesses with public profiles enabled appear in the customer marketplace.', ARRAY['discover','marketplace','public','store','publish','visibility','business profile']),
('customer-checkout', 'How does a customer place an order?', 'A customer signs in with a Customer account, opens Discover stores, chooses a public store, adds products to the cart, selects a store payment account and uploads a payment screenshot. The order is submitted for the store to verify.', ARRAY['buy','purchase','checkout','cart','customer','place order','payment screenshot']),
('payment-verification', 'Why is my payment or order still pending?', 'Marketplace orders stay pending until the store verifies the uploaded payment proof. A customer can open My orders to see payment approval and order status. If the transfer was deducted but the store cannot verify it, use support chat and provide the relevant order.', ARRAY['payment','pending','verify','verification','screenshot','deducted','paid']),
('delivery-tracking', 'How do I track an order or delivery?', 'Open Customer dashboard → My orders and select the order. The page shows fulfillment status and any tracking reference or note entered by the store. The store updates fulfillment as processing, shipped or delivered.', ARRAY['track','tracking','delivery','shipping','shipped','delivered','order status']),
('verified-reviews', 'Who can review products?', 'Only a customer with a completed, paid purchase can publish a review for a product included in that order. Open the order in My orders and use Write a review beside the purchased item.', ARRAY['review','rating','feedback','verified purchase']),
('refund-policy', 'How do refunds work on Karobar?', 'Karobar records marketplace orders and payment status, but does not automatically move money or issue refunds. Refund decisions and processing are handled by the store. For a refund on an actual order, request help from the store team through this support conversation.', ARRAY['refund','money back','return','chargeback','cancel']),
('roles', 'What can each organization role do?', 'Owners have full workspace control. Managers handle most day-to-day operations and team/catalogue administration. Cashiers can process sales and related order work. Staff have operational access within the permissions enforced by each module. Every active organization member can access the Customer Support inbox.', ARRAY['owner','manager','cashier','staff','permissions','role','support inbox']),
('expenses', 'Where can I manage business expenses?', 'Open Finance → Expenses to record and review business expenses. Owners and Managers can manage expenses. The Transactions page provides a unified view of sales and expenses according to role permissions.', ARRAY['expense','finance','transaction','record expense']),
('b2b-chat', 'Who can use organization-to-organization Live Chat?', 'The existing Messages module is private B2B messaging for active business Owners. Customer Support is separate: every active organization member can reply to customers who purchased from or contacted that organization.', ARRAY['live chat','messages','b2b','owner','customer support'])
ON CONFLICT (slug) DO UPDATE SET question=EXCLUDED.question, answer=EXCLUDED.answer, keywords=EXCLUDED.keywords, is_active=true;

INSERT INTO support_knowledge_chunks (slug, title, category, content, tags) VALUES
('platform-overview', 'Karobar platform overview', 'PLATFORM', 'Karobar is a multi-tenant business management and customer marketplace platform. A Business account uses one or more organization workspaces. Each workspace contains its catalogue, branches, team, transactions, analytics and public marketplace profile. Customer accounts are separate from Business accounts and use Discover stores, My orders, reviews and customer support.', ARRAY['platform','workspace','business','customer','account']),
('membership-tenancy', 'Organization memberships and access', 'ACCESS', 'An organization is a tenant. Users gain access only through an active membership in that business. Roles are OWNER, MANAGER, CASHIER and STAFF. The selected organization is verified by the API against the signed-in user membership; changing a browser-supplied business id does not grant access. Every support inbox request requires an authenticated active organization membership.', ARRAY['tenant','membership','organization','owner','manager','cashier','staff','access']),
('catalog-and-inventory', 'Catalogue and inventory workflows', 'CATALOG', 'Products belong to an organization and include a SKU, name, unit, selling price, optional cost price, stock tracking setting and current stock. Catalogue actions let authorized members create or edit products. Stock changes should be recorded through Adjust stock with a quantity and reason rather than editing a display value. A product must be active to appear in the public marketplace catalogue.', ARRAY['products','sku','catalogue','inventory','stock','quantity']),
('public-storefront', 'Public business profile and marketplace', 'MARKETPLACE', 'A business appears in the customer Discover directory only when its public profile is enabled and the business is active. The profile can contain a description, city, website and contact details. Active products from that store are shown in its storefront. Store payment accounts are configured by the business and shown to customers at checkout.', ARRAY['public','discover','marketplace','store','storefront','profile','products']),
('order-payment-lifecycle', 'Marketplace order and payment lifecycle', 'ORDERS', 'A marketplace customer selects products, submits an order and uploads a payment screenshot against one of the store configured receiving accounts. The order is recorded in the business transaction ledger. The store must inspect and approve or reject the proof. A pending or rejected payment status does not mean the transfer was verified. Karobar does not move funds on behalf of either party.', ARRAY['order','payment','checkout','proof','pending','paid','rejected']),
('fulfillment-lifecycle', 'Order fulfillment and delivery tracking', 'FULFILLMENT', 'After payment and order checks, the store team controls fulfillment updates. Fulfillment progresses through NOT_STARTED, PROCESSING, SHIPPED and DELIVERED. The business may provide a tracking number and fulfillment note. A customer can see those fields from My orders. The platform does not independently verify carrier scans or promise delivery dates.', ARRAY['shipping','fulfillment','delivery','tracking','status']),
('refunds-and-disputes', 'Refunds and payment disputes', 'DISPUTES', 'Karobar records order and payment states but does not automatically execute refunds, reverse bank transfers or resolve disputes with a payment provider. The relevant organization must review the order, proof and store policy. Actual paid-order refund requests, duplicate charges, unrecognized deductions and allegations of fraud should be reviewed by a human member. The AI assistant must never promise a refund or claim that it changed payment status.', ARRAY['refund','dispute','fraud','duplicate charge','payment issue']),
('support-escalation', 'Customer support escalation rules', 'SUPPORT', 'The AI assistant answers ordinary product, platform and order-status questions from the verified FAQ and retrieved knowledge. It offers human support only when the issue is serious and supported by relevant order context, such as a paid-order refund request, a delivery dispute after shipment or delivery, a payment deduction or duplicate charge, account compromise or fraud allegation. The customer must explicitly accept the human handoff before the organization inbox receives a new-ticket notification. A FAQ question alone must not create a human ticket.', ARRAY['support','human','escalation','agent','faq','handoff'])
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title, category=EXCLUDED.category, content=EXCLUDED.content, tags=EXCLUDED.tags, is_active=true;
