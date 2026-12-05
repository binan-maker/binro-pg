-- ============================================================================
-- BinRo PG — Stage 05 (Phase 5A): Financial Schema, Constraints, Audit & Security
-- ============================================================================
-- Applies after: 20261130120000_stage_04a_trigger_owner_auth_order.sql
--
-- Scope (Phase 5A ONLY):
--   A. Composite unique keys on public.rent_billing_periods for financial FKs
--   B. Global lookup table public.payment_methods + 6 seeded V1 methods
--   C. Rent payments table public.payments (integer paise, Option A supersedes)
--   D. Payment allocations table public.payment_allocations (explicit period credit)
--   E. Security deposit header table public.security_deposits (1 per stay)
--   F. Security deposit transactions table public.security_deposit_transactions
--   G. Append-only audit log table public.financial_audit_logs with typed
--      composite FKs, exclusive-arc CHECK, transaction_xid, and immutability
--   H. Internal audit helper app_private.append_financial_audit_log(...)
--      (SECURITY DEFINER, OWNER TO postgres, revoked from PUBLIC/anon/auth)
--   I. Lifecycle/immutability guards and DEFERRABLE INITIALLY DEFERRED audit
--      completeness constraint triggers across all 4 operational tables
--   J. Least-privilege grants and property-scoped RLS (owner-only audit SELECT)
--
-- Deliberately excluded from Phase 5A (deferred to Phases 5B & 5C):
--   - Public financial RPCs (record/reverse payment, allocate/reverse, deposit RPCs)
--   - Replacing public.generate_rent_billing_periods() with reconciliation
--   - Financial reporting views (v_*)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Stage 04 Prerequisite: Composite Unique Keys on public.rent_billing_periods
-- ----------------------------------------------------------------------------
-- Supports same-property and same-stay/tenant/property composite foreign keys
-- from public.payment_allocations and public.financial_audit_logs.

ALTER TABLE public.rent_billing_periods
  ADD CONSTRAINT rent_billing_periods_id_property_id_uq
    UNIQUE (id, property_id),
  ADD CONSTRAINT rent_billing_periods_id_stay_tenant_property_uq
    UNIQUE (id, stay_id, tenant_id, property_id);

-- ----------------------------------------------------------------------------
-- 2. Payment Methods Lookup (public.payment_methods)
-- ----------------------------------------------------------------------------

CREATE TABLE public.payment_methods (
  code text PRIMARY KEY,
  label text NOT NULL,
  requires_reference boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT payment_methods_code_format_chk
    CHECK (code ~ '^[a-z][a-z0-9_]{1,29}$'),
  CONSTRAINT payment_methods_label_not_empty_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(label)) > 0
      AND pg_catalog.char_length(label) <= 40
    )
);

INSERT INTO public.payment_methods (code, label, requires_reference, is_active, sort_order)
VALUES
  ('cash', 'Cash', false, true, 10),
  ('upi', 'UPI', false, true, 20),
  ('bank_transfer', 'Bank Transfer', true, true, 30),
  ('card', 'Card', false, true, 40),
  ('cheque', 'Cheque', true, true, 50),
  ('other', 'Other', false, true, 60);

ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payment_methods FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_methods TO authenticated;

CREATE POLICY payment_methods_select_authenticated
  ON public.payment_methods
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 3. Rent Payments (public.payments — Rent Receipts Only, Integer Paise)
-- ----------------------------------------------------------------------------

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  stay_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  payment_date date NOT NULL,
  amount_paise bigint NOT NULL,
  payment_method_code text NOT NULL REFERENCES public.payment_methods(code) ON DELETE RESTRICT,
  reference text,
  notes text,
  status text NOT NULL DEFAULT 'posted',
  supersedes_payment_id uuid,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reversal_reason text,
  recorded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT payments_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT payments_id_stay_tenant_property_uq
    UNIQUE (id, stay_id, tenant_id, property_id),
  CONSTRAINT payments_stay_tenant_property_fk
    FOREIGN KEY (stay_id, tenant_id, property_id)
    REFERENCES public.tenant_stays(id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT payments_supersedes_same_stay_property_fk
    FOREIGN KEY (supersedes_payment_id, stay_id, tenant_id, property_id)
    REFERENCES public.payments(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT payments_amount_positive_chk
    CHECK (amount_paise > 0),
  CONSTRAINT payments_status_valid_chk
    CHECK (status IN ('posted', 'reversed')),
  CONSTRAINT payments_no_self_supersede_chk
    CHECK (supersedes_payment_id IS NULL OR supersedes_payment_id <> id),
  CONSTRAINT payments_reference_not_empty_chk
    CHECK (
      reference IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(reference)) > 0
        AND pg_catalog.char_length(reference) <= 120
      )
    ),
  CONSTRAINT payments_notes_not_empty_chk
    CHECK (
      notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
        AND pg_catalog.char_length(notes) <= 1000
      )
    ),
  CONSTRAINT payments_reversal_lifecycle_chk
    CHECK (
      (
        status = 'posted'
        AND reversed_at IS NULL
        AND reversed_by IS NULL
        AND reversal_reason IS NULL
      )
      OR (
        status = 'reversed'
        AND reversed_at IS NOT NULL
        AND reversed_by IS NOT NULL
        AND reversal_reason IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(reversal_reason)) > 0
        AND pg_catalog.char_length(reversal_reason) <= 500
      )
    )
);

-- At most one replacement payment may supersede a given reversed payment.
CREATE UNIQUE INDEX payments_supersedes_uidx
  ON public.payments (supersedes_payment_id)
  WHERE supersedes_payment_id IS NOT NULL;

CREATE INDEX payments_property_status_date_idx
  ON public.payments (property_id, status, payment_date DESC, created_at DESC);

CREATE INDEX payments_stay_status_idx
  ON public.payments (stay_id, status, payment_date DESC, created_at DESC);

CREATE INDEX payments_tenant_status_idx
  ON public.payments (tenant_id, status, payment_date DESC);

CREATE INDEX payments_method_idx
  ON public.payments (payment_method_code);

CREATE INDEX payments_recorded_by_idx
  ON public.payments (recorded_by);

CREATE INDEX payments_reversed_by_idx
  ON public.payments (reversed_by)
  WHERE reversed_by IS NOT NULL;

CREATE TRIGGER set_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payments TO authenticated;

CREATE POLICY payments_select_member
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 4. Payment Allocations (public.payment_allocations)
-- ----------------------------------------------------------------------------

CREATE TABLE public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  payment_id uuid NOT NULL,
  billing_period_id uuid NOT NULL,
  stay_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  property_id uuid NOT NULL,
  amount_paise bigint NOT NULL,
  status text NOT NULL DEFAULT 'active',
  allocation_source text NOT NULL DEFAULT 'manual',
  reconciled_from_allocation_id uuid,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reversal_reason text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT payment_allocations_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT payment_allocations_id_stay_tenant_property_uq
    UNIQUE (id, stay_id, tenant_id, property_id),
  CONSTRAINT payment_allocations_period_fk
    FOREIGN KEY (billing_period_id, stay_id, tenant_id, property_id)
    REFERENCES public.rent_billing_periods(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_payment_fk
    FOREIGN KEY (payment_id, stay_id, tenant_id, property_id)
    REFERENCES public.payments(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_reconciled_from_fk
    FOREIGN KEY (reconciled_from_allocation_id, stay_id, tenant_id, property_id)
    REFERENCES public.payment_allocations(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_amount_positive_chk
    CHECK (amount_paise > 0),
  CONSTRAINT payment_allocations_status_valid_chk
    CHECK (status IN ('active', 'reversed')),
  CONSTRAINT payment_allocations_source_valid_chk
    CHECK (allocation_source IN ('manual', 'reconciliation')),
  CONSTRAINT payment_allocations_not_self_reconciled_chk
    CHECK (reconciled_from_allocation_id IS NULL OR reconciled_from_allocation_id <> id),
  CONSTRAINT payment_allocations_source_lineage_chk
    CHECK (
      (allocation_source = 'manual' AND reconciled_from_allocation_id IS NULL)
      OR (allocation_source = 'reconciliation' AND reconciled_from_allocation_id IS NOT NULL)
    ),
  CONSTRAINT payment_allocations_reversal_lifecycle_chk
    CHECK (
      (
        status = 'active'
        AND reversed_at IS NULL
        AND reversed_by IS NULL
        AND reversal_reason IS NULL
      )
      OR (
        status = 'reversed'
        AND reversed_at IS NOT NULL
        AND reversed_by IS NOT NULL
        AND reversal_reason IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(reversal_reason)) > 0
        AND pg_catalog.char_length(reversal_reason) <= 500
      )
    )
);

-- At most one active allocation per (payment_id, billing_period_id) pair.
CREATE UNIQUE INDEX payment_allocations_one_active_pair_uidx
  ON public.payment_allocations (payment_id, billing_period_id)
  WHERE status = 'active';

-- Linear 1:1 reconciliation lineage chain.
CREATE UNIQUE INDEX payment_allocations_reconciled_from_uidx
  ON public.payment_allocations (reconciled_from_allocation_id)
  WHERE reconciled_from_allocation_id IS NOT NULL;

CREATE INDEX payment_allocations_period_status_idx
  ON public.payment_allocations (billing_period_id, status);

CREATE INDEX payment_allocations_payment_status_idx
  ON public.payment_allocations (payment_id, status, created_at ASC);

CREATE INDEX payment_allocations_stay_status_idx
  ON public.payment_allocations (stay_id, status);

CREATE INDEX payment_allocations_property_status_idx
  ON public.payment_allocations (property_id, status);

CREATE INDEX payment_allocations_created_by_idx
  ON public.payment_allocations (created_by);

CREATE INDEX payment_allocations_reversed_by_idx
  ON public.payment_allocations (reversed_by)
  WHERE reversed_by IS NOT NULL;

CREATE TRIGGER set_payment_allocations_updated_at
  BEFORE UPDATE ON public.payment_allocations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payment_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_allocations TO authenticated;

CREATE POLICY payment_allocations_select_member
  ON public.payment_allocations
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 5. Security Deposits (public.security_deposits)
-- ----------------------------------------------------------------------------

CREATE TABLE public.security_deposits (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  stay_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  expected_amount_paise bigint,
  status text NOT NULL DEFAULT 'open',
  notes text,
  settled_at timestamptz,
  settled_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  settlement_notes text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT security_deposits_stay_uq
    UNIQUE (stay_id),
  CONSTRAINT security_deposits_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT security_deposits_id_stay_tenant_property_uq
    UNIQUE (id, stay_id, tenant_id, property_id),
  CONSTRAINT security_deposits_stay_tenant_property_fk
    FOREIGN KEY (stay_id, tenant_id, property_id)
    REFERENCES public.tenant_stays(id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT security_deposits_expected_non_negative_chk
    CHECK (expected_amount_paise IS NULL OR expected_amount_paise >= 0),
  CONSTRAINT security_deposits_status_valid_chk
    CHECK (status IN ('open', 'settled')),
  CONSTRAINT security_deposits_notes_not_empty_chk
    CHECK (
      notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
        AND pg_catalog.char_length(notes) <= 1000
      )
    ),
  CONSTRAINT security_deposits_settlement_notes_not_empty_chk
    CHECK (
      settlement_notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(settlement_notes)) > 0
        AND pg_catalog.char_length(settlement_notes) <= 1000
      )
    ),
  CONSTRAINT security_deposits_settlement_lifecycle_chk
    CHECK (
      (
        status = 'open'
        AND settled_at IS NULL
        AND settled_by IS NULL
        AND settlement_notes IS NULL
      )
      OR (
        status = 'settled'
        AND settled_at IS NOT NULL
        AND settled_by IS NOT NULL
      )
    )
);

CREATE INDEX security_deposits_property_status_idx
  ON public.security_deposits (property_id, status, created_at DESC);

CREATE INDEX security_deposits_tenant_status_idx
  ON public.security_deposits (tenant_id, status);

CREATE INDEX security_deposits_created_by_idx
  ON public.security_deposits (created_by);

CREATE INDEX security_deposits_settled_by_idx
  ON public.security_deposits (settled_by)
  WHERE settled_by IS NOT NULL;

CREATE TRIGGER set_security_deposits_updated_at
  BEFORE UPDATE ON public.security_deposits
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.security_deposits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.security_deposits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.security_deposits TO authenticated;

CREATE POLICY security_deposits_select_member
  ON public.security_deposits
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 6. Security Deposit Transactions (public.security_deposit_transactions)
-- ----------------------------------------------------------------------------

CREATE TABLE public.security_deposit_transactions (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  deposit_id uuid NOT NULL,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  stay_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  transaction_type text NOT NULL,
  transaction_date date NOT NULL DEFAULT (pg_catalog.timezone('Asia/Kolkata', pg_catalog.now()))::date,
  amount_paise bigint NOT NULL,
  payment_method_code text REFERENCES public.payment_methods(code) ON DELETE RESTRICT,
  reference text,
  reason text,
  status text NOT NULL DEFAULT 'posted',
  reversed_at timestamptz,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reversal_reason text,
  recorded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT security_deposit_txns_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT security_deposit_txns_id_stay_tenant_property_uq
    UNIQUE (id, stay_id, tenant_id, property_id),
  CONSTRAINT security_deposit_txns_deposit_fk
    FOREIGN KEY (deposit_id, stay_id, tenant_id, property_id)
    REFERENCES public.security_deposits(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT security_deposit_txns_type_valid_chk
    CHECK (transaction_type IN ('receipt', 'deduction', 'refund')),
  CONSTRAINT security_deposit_txns_amount_positive_chk
    CHECK (amount_paise > 0),
  CONSTRAINT security_deposit_txns_status_valid_chk
    CHECK (status IN ('posted', 'reversed')),
  CONSTRAINT security_deposit_txns_reference_not_empty_chk
    CHECK (
      reference IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(reference)) > 0
        AND pg_catalog.char_length(reference) <= 120
      )
    ),
  CONSTRAINT security_deposit_txns_reason_not_empty_chk
    CHECK (
      reason IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(reason)) > 0
        AND pg_catalog.char_length(reason) <= 500
      )
    ),
  CONSTRAINT security_deposit_txns_method_reason_by_type_chk
    CHECK (
      (
        transaction_type IN ('receipt', 'refund')
        AND payment_method_code IS NOT NULL
      )
      OR (
        transaction_type = 'deduction'
        AND payment_method_code IS NULL
        AND reference IS NULL
        AND reason IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(reason)) > 0
      )
    ),
  CONSTRAINT security_deposit_txns_reversal_lifecycle_chk
    CHECK (
      (
        status = 'posted'
        AND reversed_at IS NULL
        AND reversed_by IS NULL
        AND reversal_reason IS NULL
      )
      OR (
        status = 'reversed'
        AND reversed_at IS NOT NULL
        AND reversed_by IS NOT NULL
        AND reversal_reason IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(reversal_reason)) > 0
        AND pg_catalog.char_length(reversal_reason) <= 500
      )
    )
);

CREATE INDEX security_deposit_txns_deposit_status_idx
  ON public.security_deposit_transactions (deposit_id, status, transaction_date ASC, created_at ASC);

CREATE INDEX security_deposit_txns_property_status_idx
  ON public.security_deposit_transactions (property_id, status, transaction_date DESC);

CREATE INDEX security_deposit_txns_stay_status_idx
  ON public.security_deposit_transactions (stay_id, status);

CREATE INDEX security_deposit_txns_method_idx
  ON public.security_deposit_transactions (payment_method_code)
  WHERE payment_method_code IS NOT NULL;

CREATE INDEX security_deposit_txns_recorded_by_idx
  ON public.security_deposit_transactions (recorded_by);

CREATE INDEX security_deposit_txns_reversed_by_idx
  ON public.security_deposit_transactions (reversed_by)
  WHERE reversed_by IS NOT NULL;

CREATE TRIGGER set_security_deposit_transactions_updated_at
  BEFORE UPDATE ON public.security_deposit_transactions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.security_deposit_transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.security_deposit_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.security_deposit_transactions TO authenticated;

CREATE POLICY security_deposit_transactions_select_member
  ON public.security_deposit_transactions
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 7. Financial Audit Logs (public.financial_audit_logs — Append-Only)
-- ----------------------------------------------------------------------------

CREATE TABLE public.financial_audit_logs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  stay_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  transaction_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id(),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  payment_id uuid,
  payment_allocation_id uuid,
  security_deposit_id uuid,
  security_deposit_transaction_id uuid,
  billing_period_id uuid,
  action text NOT NULL,
  amount_paise bigint,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason text,
  before_data jsonb,
  after_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT financial_audit_logs_stay_tenant_property_fk
    FOREIGN KEY (stay_id, tenant_id, property_id)
    REFERENCES public.tenant_stays(id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT financial_audit_logs_payment_fk
    FOREIGN KEY (payment_id, stay_id, tenant_id, property_id)
    REFERENCES public.payments(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT financial_audit_logs_allocation_fk
    FOREIGN KEY (payment_allocation_id, stay_id, tenant_id, property_id)
    REFERENCES public.payment_allocations(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT financial_audit_logs_deposit_fk
    FOREIGN KEY (security_deposit_id, stay_id, tenant_id, property_id)
    REFERENCES public.security_deposits(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT financial_audit_logs_deposit_txn_fk
    FOREIGN KEY (security_deposit_transaction_id, stay_id, tenant_id, property_id)
    REFERENCES public.security_deposit_transactions(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT financial_audit_logs_billing_period_fk
    FOREIGN KEY (billing_period_id, stay_id, tenant_id, property_id)
    REFERENCES public.rent_billing_periods(id, stay_id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT financial_audit_logs_entity_type_valid_chk
    CHECK (
      entity_type IN (
        'payment',
        'payment_allocation',
        'security_deposit',
        'security_deposit_transaction',
        'billing_period'
      )
    ),
  CONSTRAINT financial_audit_logs_exclusive_arc_chk
    CHECK (
      (
        (CASE WHEN payment_id IS NOT NULL THEN 1 ELSE 0 END)
        + (CASE WHEN payment_allocation_id IS NOT NULL THEN 1 ELSE 0 END)
        + (CASE WHEN security_deposit_id IS NOT NULL THEN 1 ELSE 0 END)
        + (CASE WHEN security_deposit_transaction_id IS NOT NULL THEN 1 ELSE 0 END)
        + (CASE WHEN billing_period_id IS NOT NULL THEN 1 ELSE 0 END)
      ) = 1
      AND (
        (entity_type = 'payment' AND payment_id = entity_id)
        OR (entity_type = 'payment_allocation' AND payment_allocation_id = entity_id)
        OR (entity_type = 'security_deposit' AND security_deposit_id = entity_id)
        OR (entity_type = 'security_deposit_transaction' AND security_deposit_transaction_id = entity_id)
        OR (entity_type = 'billing_period' AND billing_period_id = entity_id)
      )
    ),
  CONSTRAINT financial_audit_logs_action_valid_chk
    CHECK (
      (entity_type = 'payment' AND action IN ('payment_recorded', 'payment_reversed'))
      OR (
        entity_type = 'payment_allocation'
        AND action IN (
          'allocation_created',
          'allocation_reconciled',
          'allocation_reversed',
          'allocation_reconciliation_reversed'
        )
      )
      OR (entity_type = 'security_deposit' AND action IN ('deposit_created', 'deposit_settled'))
      OR (
        entity_type = 'security_deposit_transaction'
        AND action IN (
          'deposit_receipt_recorded',
          'deposit_deduction_recorded',
          'deposit_refund_recorded',
          'deposit_transaction_reversed'
        )
      )
      OR (
        entity_type = 'billing_period'
        AND action IN ('billing_period_calculated', 'billing_period_superseded')
      )
    ),
  CONSTRAINT financial_audit_logs_amount_non_negative_chk
    CHECK (amount_paise IS NULL OR amount_paise >= 0),
  CONSTRAINT financial_audit_logs_reason_not_empty_chk
    CHECK (
      reason IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(reason)) > 0
        AND pg_catalog.char_length(reason) <= 500
      )
    ),
  CONSTRAINT financial_audit_logs_before_data_object_chk
    CHECK (before_data IS NULL OR pg_catalog.jsonb_typeof(before_data) = 'object'),
  CONSTRAINT financial_audit_logs_after_data_object_chk
    CHECK (pg_catalog.jsonb_typeof(after_data) = 'object')
);

CREATE INDEX financial_audit_logs_property_created_idx
  ON public.financial_audit_logs (property_id, created_at DESC);

CREATE INDEX financial_audit_logs_stay_created_idx
  ON public.financial_audit_logs (stay_id, created_at DESC);

CREATE INDEX financial_audit_logs_entity_tx_idx
  ON public.financial_audit_logs (entity_type, entity_id, action, transaction_xid);

CREATE INDEX financial_audit_logs_correlation_idx
  ON public.financial_audit_logs (correlation_id);

CREATE INDEX financial_audit_logs_actor_idx
  ON public.financial_audit_logs (actor_id);

CREATE INDEX financial_audit_logs_payment_idx
  ON public.financial_audit_logs (payment_id)
  WHERE payment_id IS NOT NULL;

CREATE INDEX financial_audit_logs_allocation_idx
  ON public.financial_audit_logs (payment_allocation_id)
  WHERE payment_allocation_id IS NOT NULL;

CREATE INDEX financial_audit_logs_deposit_idx
  ON public.financial_audit_logs (security_deposit_id)
  WHERE security_deposit_id IS NOT NULL;

CREATE INDEX financial_audit_logs_deposit_txn_idx
  ON public.financial_audit_logs (security_deposit_transaction_id)
  WHERE security_deposit_transaction_id IS NOT NULL;

CREATE INDEX financial_audit_logs_billing_period_idx
  ON public.financial_audit_logs (billing_period_id)
  WHERE billing_period_id IS NOT NULL;

ALTER TABLE public.financial_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.financial_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.financial_audit_logs TO authenticated;

-- Owner-only audit visibility (wardens cannot inspect financial audit logs).
CREATE POLICY financial_audit_logs_select_owner
  ON public.financial_audit_logs
  FOR SELECT
  TO authenticated
  USING (app_private.is_property_owner(property_id));

-- ----------------------------------------------------------------------------
-- 8. Audit Insert/Immutability Guards & Internal Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_financial_audit_log_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- Unforgeable execution context check + secondary GUC check.
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct insertion into financial_audit_logs is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.audit_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Audit log writes must execute through app_private.append_financial_audit_log()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.actor_id IS NULL THEN
    RAISE EXCEPTION 'Financial audit log requires a non-null actor_id'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Audit log transaction_xid must match the active transaction'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_financial_audit_log_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_financial_audit_log_insert() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_financial_audit_log_insert_trg
  BEFORE INSERT ON public.financial_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_audit_log_insert();

CREATE OR REPLACE FUNCTION app_private.guard_financial_audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'financial_audit_logs is append-only and cannot be updated or deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_financial_audit_log_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_financial_audit_log_immutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_financial_audit_log_immutable_trg
  BEFORE UPDATE OR DELETE ON public.financial_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_audit_log_immutable();

-- Internal helper: derives actor_id strictly from auth.uid(), builds after_data
-- directly from the live database row, and emits the audit entry inside
-- app_private.audit_write_in_progress = 'on'.
CREATE OR REPLACE FUNCTION app_private.append_financial_audit_log(
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_correlation_id uuid DEFAULT pg_catalog.gen_random_uuid(),
  p_reason text DEFAULT NULL,
  p_before_data jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_correlation_id uuid;
  v_clean_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_amount_paise bigint;
  v_after_data jsonb;

  v_payment_id uuid := NULL;
  v_payment_allocation_id uuid := NULL;
  v_security_deposit_id uuid := NULL;
  v_security_deposit_transaction_id uuid := NULL;
  v_billing_period_id uuid := NULL;

  v_payment_row public.payments%ROWTYPE;
  v_allocation_row public.payment_allocations%ROWTYPE;
  v_deposit_row public.security_deposits%ROWTYPE;
  v_deposit_txn_row public.security_deposit_transactions%ROWTYPE;
  v_period_row public.rent_billing_periods%ROWTYPE;

  v_is_create_action boolean;
  v_audit_id uuid;
BEGIN
  v_actor_id := (SELECT auth.uid());
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated actor_id is required for financial audit logging'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_entity_type IS NULL OR p_entity_id IS NULL OR p_action IS NULL THEN
    RAISE EXCEPTION 'entity_type, entity_id, and action are required for audit logging'
      USING ERRCODE = 'check_violation';
  END IF;

  v_correlation_id := COALESCE(p_correlation_id, pg_catalog.gen_random_uuid());
  v_clean_reason := NULLIF(pg_catalog.btrim(p_reason), '');

  IF p_entity_type = 'payment' THEN
    SELECT p.*
    INTO v_payment_row
    FROM public.payments AS p
    WHERE p.id = p_entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced payment does not exist for audit logging'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_payment_id := v_payment_row.id;
    v_property_id := v_payment_row.property_id;
    v_stay_id := v_payment_row.stay_id;
    v_tenant_id := v_payment_row.tenant_id;
    v_amount_paise := v_payment_row.amount_paise;
    v_after_data := pg_catalog.to_jsonb(v_payment_row);
  ELSIF p_entity_type = 'payment_allocation' THEN
    SELECT pa.*
    INTO v_allocation_row
    FROM public.payment_allocations AS pa
    WHERE pa.id = p_entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced payment allocation does not exist for audit logging'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_payment_allocation_id := v_allocation_row.id;
    v_property_id := v_allocation_row.property_id;
    v_stay_id := v_allocation_row.stay_id;
    v_tenant_id := v_allocation_row.tenant_id;
    v_amount_paise := v_allocation_row.amount_paise;
    v_after_data := pg_catalog.to_jsonb(v_allocation_row);
  ELSIF p_entity_type = 'security_deposit' THEN
    SELECT sd.*
    INTO v_deposit_row
    FROM public.security_deposits AS sd
    WHERE sd.id = p_entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced security deposit does not exist for audit logging'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_security_deposit_id := v_deposit_row.id;
    v_property_id := v_deposit_row.property_id;
    v_stay_id := v_deposit_row.stay_id;
    v_tenant_id := v_deposit_row.tenant_id;
    v_amount_paise := v_deposit_row.expected_amount_paise;
    v_after_data := pg_catalog.to_jsonb(v_deposit_row);
  ELSIF p_entity_type = 'security_deposit_transaction' THEN
    SELECT sdt.*
    INTO v_deposit_txn_row
    FROM public.security_deposit_transactions AS sdt
    WHERE sdt.id = p_entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced security deposit transaction does not exist for audit logging'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_security_deposit_transaction_id := v_deposit_txn_row.id;
    v_property_id := v_deposit_txn_row.property_id;
    v_stay_id := v_deposit_txn_row.stay_id;
    v_tenant_id := v_deposit_txn_row.tenant_id;
    v_amount_paise := v_deposit_txn_row.amount_paise;
    v_after_data := pg_catalog.to_jsonb(v_deposit_txn_row);
  ELSIF p_entity_type = 'billing_period' THEN
    SELECT rbp.*
    INTO v_period_row
    FROM public.rent_billing_periods AS rbp
    WHERE rbp.id = p_entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced billing period does not exist for audit logging'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_billing_period_id := v_period_row.id;
    v_property_id := v_period_row.property_id;
    v_stay_id := v_period_row.stay_id;
    v_tenant_id := v_period_row.tenant_id;
    v_amount_paise := v_period_row.calculated_amount_paise;
    v_after_data := pg_catalog.to_jsonb(v_period_row);
  ELSE
    RAISE EXCEPTION 'Unsupported audit entity_type: %', p_entity_type
      USING ERRCODE = 'check_violation';
  END IF;

  v_is_create_action := p_action IN (
    'payment_recorded',
    'allocation_created',
    'allocation_reconciled',
    'deposit_created',
    'deposit_receipt_recorded',
    'deposit_deduction_recorded',
    'deposit_refund_recorded',
    'billing_period_calculated'
  );

  IF v_is_create_action THEN
    IF p_before_data IS NOT NULL THEN
      RAISE EXCEPTION 'Creation audit action % must have NULL before_data', p_action
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF p_before_data IS NULL
       OR pg_catalog.jsonb_typeof(p_before_data) <> 'object'
       OR (p_before_data ->> 'id')::uuid IS DISTINCT FROM p_entity_id
       OR (p_before_data ->> 'property_id')::uuid IS DISTINCT FROM v_property_id
       OR (p_before_data ->> 'stay_id')::uuid IS DISTINCT FROM v_stay_id
       OR (p_before_data ->> 'tenant_id')::uuid IS DISTINCT FROM v_tenant_id THEN
      RAISE EXCEPTION 'State-transition audit action % requires before_data snapshot matching the target entity', p_action
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.audit_write_in_progress', 'on', true);

    INSERT INTO public.financial_audit_logs (
      property_id,
      stay_id,
      tenant_id,
      correlation_id,
      transaction_xid,
      entity_type,
      entity_id,
      payment_id,
      payment_allocation_id,
      security_deposit_id,
      security_deposit_transaction_id,
      billing_period_id,
      action,
      amount_paise,
      actor_id,
      reason,
      before_data,
      after_data
    )
    VALUES (
      v_property_id,
      v_stay_id,
      v_tenant_id,
      v_correlation_id,
      pg_catalog.pg_current_xact_id(),
      p_entity_type,
      p_entity_id,
      v_payment_id,
      v_payment_allocation_id,
      v_security_deposit_id,
      v_security_deposit_transaction_id,
      v_billing_period_id,
      p_action,
      v_amount_paise,
      v_actor_id,
      v_clean_reason,
      p_before_data,
      v_after_data
    )
    RETURNING id INTO v_audit_id;

    PERFORM pg_catalog.set_config('app_private.audit_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.audit_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN v_audit_id;
END;
$$;

ALTER FUNCTION app_private.append_financial_audit_log(text, uuid, text, uuid, text, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.append_financial_audit_log(text, uuid, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Lifecycle, Invariant & Immutability Guards on Operational Financial Tables
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_financial_row_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Financial ledger rows cannot be deleted; use reversal workflows instead'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_financial_row_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_financial_row_delete() FROM PUBLIC, anon, authenticated;

-- 9a. Guard public.payments writes (Option A supersede + method check + immutability)
CREATE OR REPLACE FUNCTION app_private.guard_payment_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_method_active boolean;
  v_requires_ref boolean;
  v_sup_status text;
  v_sup_has_alloc boolean;
  v_has_active_alloc boolean;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.payments are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'posted' THEN
      RAISE EXCEPTION 'New payments must be created in posted status'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT pm.is_active, pm.requires_reference
    INTO v_method_active, v_requires_ref
    FROM public.payment_methods AS pm
    WHERE pm.code = NEW.payment_method_code;

    IF FOUND THEN
      IF v_method_active IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Inactive payment method % cannot be used', NEW.payment_method_code
          USING ERRCODE = 'check_violation';
      END IF;

      IF v_requires_ref AND (NEW.reference IS NULL OR pg_catalog.btrim(NEW.reference) = '') THEN
        RAISE EXCEPTION 'Payment method % requires a non-empty reference', NEW.payment_method_code
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    IF NEW.supersedes_payment_id IS NOT NULL THEN
      SELECT p.status
      INTO v_sup_status
      FROM public.payments AS p
      WHERE p.id = NEW.supersedes_payment_id;

      IF FOUND THEN
        IF v_sup_status <> 'reversed' THEN
          RAISE EXCEPTION 'Correction payment may only supersede an already reversed payment'
            USING ERRCODE = 'check_violation';
        END IF;

        SELECT EXISTS (
          SELECT 1
          FROM public.payment_allocations AS pa
          WHERE pa.payment_id = NEW.supersedes_payment_id
            AND pa.status = 'active'
        )
        INTO v_sup_has_alloc;

        IF v_sup_has_alloc THEN
          RAISE EXCEPTION 'Superseded payment must have zero active allocations'
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE path: only posted -> reversed allowed; structural fields immutable.
  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'Reversed payments are immutable and cannot be modified'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
     OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.payment_date IS DISTINCT FROM NEW.payment_date
     OR OLD.amount_paise IS DISTINCT FROM NEW.amount_paise
     OR OLD.payment_method_code IS DISTINCT FROM NEW.payment_method_code
     OR OLD.reference IS DISTINCT FROM NEW.reference
     OR OLD.notes IS DISTINCT FROM NEW.notes
     OR OLD.supersedes_payment_id IS DISTINCT FROM NEW.supersedes_payment_id
     OR OLD.recorded_by IS DISTINCT FROM NEW.recorded_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Posted payment core details are immutable; reverse and supersede instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> 'reversed' THEN
    RAISE EXCEPTION 'Posted payments are immutable except when transitioning to reversed'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.payment_allocations AS pa
    WHERE pa.payment_id = OLD.id
      AND pa.status = 'active'
  )
  INTO v_has_active_alloc;

  IF v_has_active_alloc THEN
    RAISE EXCEPTION 'Cannot reverse payment % while active allocations still exist; reverse active allocations first', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_payment_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_payment_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_payment_write_trg
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_payment_write();

CREATE TRIGGER guard_payment_delete_trg
  BEFORE DELETE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_row_delete();

-- 9b. Guard public.payment_allocations writes
CREATE OR REPLACE FUNCTION app_private.guard_payment_allocation_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_pay_status text;
  v_pay_amount bigint;
  v_per_status text;
  v_per_amount bigint;
  v_pay_allocated bigint;
  v_per_allocated bigint;
  v_reconciled_pay_id uuid;
  v_reconciled_status text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.payment_allocations are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'New payment allocations must start in active status'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT p.status, p.amount_paise
    INTO v_pay_status, v_pay_amount
    FROM public.payments AS p
    WHERE p.id = NEW.payment_id;

    IF FOUND THEN
      IF v_pay_status <> 'posted' THEN
        RAISE EXCEPTION 'Cannot allocate funds from a reversed payment'
          USING ERRCODE = 'check_violation';
      END IF;

      SELECT COALESCE(pg_catalog.sum(pa.amount_paise), 0)::bigint
      INTO v_pay_allocated
      FROM public.payment_allocations AS pa
      WHERE pa.payment_id = NEW.payment_id
        AND pa.status = 'active';

      IF (v_pay_allocated + NEW.amount_paise) > v_pay_amount THEN
        RAISE EXCEPTION 'Payment allocation sum % exceeds payment amount %', (v_pay_allocated + NEW.amount_paise), v_pay_amount
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    SELECT rbp.status, rbp.calculated_amount_paise
    INTO v_per_status, v_per_amount
    FROM public.rent_billing_periods AS rbp
    WHERE rbp.id = NEW.billing_period_id;

    IF FOUND THEN
      IF v_per_status <> 'calculated' THEN
        RAISE EXCEPTION 'Cannot allocate payment to a superseded billing period'
          USING ERRCODE = 'check_violation';
      END IF;

      SELECT COALESCE(pg_catalog.sum(pa.amount_paise), 0)::bigint
      INTO v_per_allocated
      FROM public.payment_allocations AS pa
      WHERE pa.billing_period_id = NEW.billing_period_id
        AND pa.status = 'active';

      IF (v_per_allocated + NEW.amount_paise) > v_per_amount THEN
        RAISE EXCEPTION 'Billing period allocation sum % exceeds calculated rent %', (v_per_allocated + NEW.amount_paise), v_per_amount
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    IF NEW.reconciled_from_allocation_id IS NOT NULL THEN
      SELECT pa.payment_id, pa.status
      INTO v_reconciled_pay_id, v_reconciled_status
      FROM public.payment_allocations AS pa
      WHERE pa.id = NEW.reconciled_from_allocation_id;

      IF FOUND THEN
        IF v_reconciled_pay_id IS DISTINCT FROM NEW.payment_id THEN
          RAISE EXCEPTION 'Reconciled allocation must reference the same payment_id'
            USING ERRCODE = 'check_violation';
        END IF;

        IF v_reconciled_status <> 'reversed' THEN
          RAISE EXCEPTION 'Reconciled lineage source allocation must already be reversed'
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE path: only active -> reversed allowed.
  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'Reversed payment allocations are immutable and cannot be modified'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.payment_id IS DISTINCT FROM NEW.payment_id
     OR OLD.billing_period_id IS DISTINCT FROM NEW.billing_period_id
     OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
     OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.amount_paise IS DISTINCT FROM NEW.amount_paise
     OR OLD.allocation_source IS DISTINCT FROM NEW.allocation_source
     OR OLD.reconciled_from_allocation_id IS DISTINCT FROM NEW.reconciled_from_allocation_id
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Allocation core fields are immutable; reverse instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> 'reversed' THEN
    RAISE EXCEPTION 'Active allocations are immutable except when transitioning to reversed'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_payment_allocation_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_payment_allocation_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_payment_allocation_write_trg
  BEFORE INSERT OR UPDATE ON public.payment_allocations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_payment_allocation_write();

CREATE TRIGGER guard_payment_allocation_delete_trg
  BEFORE DELETE ON public.payment_allocations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_row_delete();

-- 9c. Guard public.security_deposits writes (expected immutable, terminal settled)
CREATE OR REPLACE FUNCTION app_private.guard_security_deposit_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_held_balance bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.security_deposits are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'New security deposits must be created in open status'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'settled' THEN
    RAISE EXCEPTION 'Settled security deposits are terminal and immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
     OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.expected_amount_paise IS DISTINCT FROM NEW.expected_amount_paise
     OR OLD.notes IS DISTINCT FROM NEW.notes
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Security deposit expected_amount_paise and identity fields are immutable after creation'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> 'settled' THEN
    RAISE EXCEPTION 'Open security deposits are immutable except when transitioning to settled'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(
    pg_catalog.sum(
      CASE
        WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
        ELSE -sdt.amount_paise
      END
    ),
    0
  )::bigint
  INTO v_held_balance
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.deposit_id = NEW.id
    AND sdt.status = 'posted';

  IF v_held_balance <> 0 THEN
    RAISE EXCEPTION 'Security deposit cannot be settled with non-zero held balance (% paise)', v_held_balance
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_security_deposit_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_security_deposit_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_security_deposit_write_trg
  BEFORE INSERT OR UPDATE ON public.security_deposits
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_security_deposit_write();

CREATE TRIGGER guard_security_deposit_delete_trg
  BEFORE DELETE ON public.security_deposits
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_row_delete();

-- 9d. Guard public.security_deposit_transactions writes (non-negative held balance)
CREATE OR REPLACE FUNCTION app_private.guard_security_deposit_txn_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_deposit_status text;
  v_method_active boolean;
  v_requires_ref boolean;
  v_held_balance bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.security_deposit_transactions are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT sd.status
  INTO v_deposit_status
  FROM public.security_deposits AS sd
  WHERE sd.id = NEW.deposit_id;

  IF FOUND AND v_deposit_status <> 'open' THEN
    RAISE EXCEPTION 'Cannot record or reverse transactions on a settled security deposit'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'posted' THEN
      RAISE EXCEPTION 'New security deposit transactions must start in posted status'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.payment_method_code IS NOT NULL THEN
      SELECT pm.is_active, pm.requires_reference
      INTO v_method_active, v_requires_ref
      FROM public.payment_methods AS pm
      WHERE pm.code = NEW.payment_method_code;

      IF FOUND THEN
        IF v_method_active IS DISTINCT FROM true THEN
          RAISE EXCEPTION 'Inactive payment method % cannot be used', NEW.payment_method_code
            USING ERRCODE = 'check_violation';
        END IF;

        IF v_requires_ref AND (NEW.reference IS NULL OR pg_catalog.btrim(NEW.reference) = '') THEN
          RAISE EXCEPTION 'Payment method % requires a non-empty reference', NEW.payment_method_code
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;

    IF NEW.transaction_type IN ('deduction', 'refund') THEN
      SELECT COALESCE(
        pg_catalog.sum(
          CASE
            WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
            ELSE -sdt.amount_paise
          END
        ),
        0
      )::bigint
      INTO v_held_balance
      FROM public.security_deposit_transactions AS sdt
      WHERE sdt.deposit_id = NEW.deposit_id
        AND sdt.status = 'posted';

      IF (v_held_balance - NEW.amount_paise) < 0 THEN
        RAISE EXCEPTION 'Security deposit % exceeds held balance (% paise)', NEW.transaction_type, v_held_balance
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE path: only posted -> reversed allowed.
  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'Reversed security deposit transactions are immutable and cannot be modified'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.deposit_id IS DISTINCT FROM NEW.deposit_id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
     OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.transaction_type IS DISTINCT FROM NEW.transaction_type
     OR OLD.transaction_date IS DISTINCT FROM NEW.transaction_date
     OR OLD.amount_paise IS DISTINCT FROM NEW.amount_paise
     OR OLD.payment_method_code IS DISTINCT FROM NEW.payment_method_code
     OR OLD.reference IS DISTINCT FROM NEW.reference
     OR OLD.reason IS DISTINCT FROM NEW.reason
     OR OLD.recorded_by IS DISTINCT FROM NEW.recorded_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Deposit transaction core fields are immutable; reverse instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> 'reversed' THEN
    RAISE EXCEPTION 'Posted deposit transactions are immutable except when transitioning to reversed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.transaction_type = 'receipt' THEN
    SELECT COALESCE(
      pg_catalog.sum(
        CASE
          WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
          ELSE -sdt.amount_paise
        END
      ),
      0
    )::bigint
    INTO v_held_balance
    FROM public.security_deposit_transactions AS sdt
    WHERE sdt.deposit_id = NEW.deposit_id
      AND sdt.status = 'posted'
      AND sdt.id <> OLD.id;

    IF v_held_balance < 0 THEN
      RAISE EXCEPTION 'Cannot reverse deposit receipt: remaining held balance would become negative (% paise)', v_held_balance
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_security_deposit_txn_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_security_deposit_txn_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_security_deposit_txn_write_trg
  BEFORE INSERT OR UPDATE ON public.security_deposit_transactions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_security_deposit_txn_write();

CREATE TRIGGER guard_security_deposit_txn_delete_trg
  BEFORE DELETE ON public.security_deposit_transactions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_row_delete();

-- ----------------------------------------------------------------------------
-- 10. Deferred Commit-Time Audit Completeness Constraint Triggers
-- ----------------------------------------------------------------------------
-- Fires DEFERRABLE INITIALLY DEFERRED once per row mutation event (INSERT or
-- UPDATE) and verifies that an audit row exists for the exact (entity_type,
-- entity_id, expected_action) created inside the SAME top-level transaction
-- (transaction_xid = pg_current_xact_id()). Because every permitted mutation on
-- these 4 tables is structurally at-most-once per (entity_type, entity_id,
-- action), multiple mutations of the same entity in one transaction each
-- require their own distinct matching audit event.

CREATE OR REPLACE FUNCTION app_private.verify_financial_audit_logged()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entity_type text;
  v_expected_actions text[];
  v_txid xid8;
  v_audit_exists boolean;
BEGIN
  v_txid := pg_catalog.pg_current_xact_id();

  IF TG_TABLE_SCHEMA <> 'public' THEN
    RAISE EXCEPTION 'Unexpected schema % in verify_financial_audit_logged', TG_TABLE_SCHEMA
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_TABLE_NAME = 'payments' THEN
    v_entity_type := 'payment';
    IF TG_OP = 'INSERT' THEN
      v_expected_actions := ARRAY['payment_recorded'];
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'posted' AND NEW.status = 'reversed' THEN
      v_expected_actions := ARRAY['payment_reversed'];
    ELSE
      RAISE EXCEPTION 'Unsupported payment mutation state without audit mapping'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'payment_allocations' THEN
    v_entity_type := 'payment_allocation';
    IF TG_OP = 'INSERT' THEN
      IF NEW.allocation_source = 'manual' THEN
        v_expected_actions := ARRAY['allocation_created'];
      ELSE
        v_expected_actions := ARRAY['allocation_reconciled'];
      END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'active' AND NEW.status = 'reversed' THEN
      v_expected_actions := ARRAY['allocation_reversed', 'allocation_reconciliation_reversed'];
    ELSE
      RAISE EXCEPTION 'Unsupported payment_allocation mutation state without audit mapping'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'security_deposits' THEN
    v_entity_type := 'security_deposit';
    IF TG_OP = 'INSERT' THEN
      v_expected_actions := ARRAY['deposit_created'];
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'open' AND NEW.status = 'settled' THEN
      v_expected_actions := ARRAY['deposit_settled'];
    ELSE
      RAISE EXCEPTION 'Unsupported security_deposit mutation state without audit mapping'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'security_deposit_transactions' THEN
    v_entity_type := 'security_deposit_transaction';
    IF TG_OP = 'INSERT' THEN
      IF NEW.transaction_type = 'receipt' THEN
        v_expected_actions := ARRAY['deposit_receipt_recorded'];
      ELSIF NEW.transaction_type = 'deduction' THEN
        v_expected_actions := ARRAY['deposit_deduction_recorded'];
      ELSIF NEW.transaction_type = 'refund' THEN
        v_expected_actions := ARRAY['deposit_refund_recorded'];
      END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'posted' AND NEW.status = 'reversed' THEN
      v_expected_actions := ARRAY['deposit_transaction_reversed'];
    ELSE
      RAISE EXCEPTION 'Unsupported security_deposit_transaction mutation state without audit mapping'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported table % in verify_financial_audit_logged', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.financial_audit_logs AS fal
    WHERE fal.entity_type = v_entity_type
      AND fal.entity_id = NEW.id
      AND fal.action = ANY (v_expected_actions)
      AND fal.transaction_xid = v_txid
      AND fal.actor_id IS NOT NULL
  )
  INTO v_audit_exists;

  IF NOT v_audit_exists THEN
    RAISE EXCEPTION 'Financial mutation on % (%) cannot commit without matching audit event (%) in transaction %',
      v_entity_type,
      NEW.id,
      pg_catalog.array_to_string(v_expected_actions, ','),
      v_txid
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION app_private.verify_financial_audit_logged() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.verify_financial_audit_logged() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER verify_payment_audit_trg
  AFTER INSERT OR UPDATE ON public.payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.verify_financial_audit_logged();

CREATE CONSTRAINT TRIGGER verify_payment_allocation_audit_trg
  AFTER INSERT OR UPDATE ON public.payment_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.verify_financial_audit_logged();

CREATE CONSTRAINT TRIGGER verify_security_deposit_audit_trg
  AFTER INSERT OR UPDATE ON public.security_deposits
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.verify_financial_audit_logged();

CREATE CONSTRAINT TRIGGER verify_security_deposit_txn_audit_trg
  AFTER INSERT OR UPDATE ON public.security_deposit_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.verify_financial_audit_logged();
