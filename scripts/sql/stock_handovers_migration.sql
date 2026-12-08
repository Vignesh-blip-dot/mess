-- Non-destructive, additive Stock Handover schema migration for Hostel Mess Register.
-- Review with a DBA/admin before running against Supabase. Do NOT auto-apply without review.
--
-- Purpose:
--   Stores explicitly confirmed month-boundary Stock Handover quantities so the read-only
--   Stock Handover screen can report:
--     * Previous month's confirmed end-of-month Leftover
--     * Selected month's confirmed Newly Issued opening stock
--     * Selected month's end-of-month Leftover
--   without estimating from current_stock, including mid-month purchases, or modifying ledger tables.

CREATE TABLE IF NOT EXISTS public.stock_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  newly_issued_quantity numeric(15,3) CHECK (newly_issued_quantity IS NULL OR newly_issued_quantity >= 0),
  total_handover_quantity numeric(15,3) CHECK (total_handover_quantity IS NULL OR total_handover_quantity >= 0),
  leftover_quantity numeric(15,3) CHECK (leftover_quantity IS NULL OR leftover_quantity >= 0),
  unit text,
  confirmed boolean NOT NULL DEFAULT false,
  confirmed_at timestamptz,
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_handovers_month_ingredient_key UNIQUE (month, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_handovers_month
  ON public.stock_handovers (month);

CREATE OR REPLACE FUNCTION public.stock_handover_reader_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND COALESCE(p.active, true) = true
  );
$$;

REVOKE ALL ON FUNCTION public.stock_handover_reader_active() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stock_handover_reader_active() TO authenticated;

ALTER TABLE public.stock_handovers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.stock_handovers FROM anon, public;
GRANT SELECT ON public.stock_handovers TO authenticated;

-- Read-only access for active authenticated app users; writes remain restricted to
-- service_role or future explicit admin workflows (the UI Stock Handover view never writes).
DROP POLICY IF EXISTS "stock_handovers_select_authenticated" ON public.stock_handovers;
CREATE POLICY "stock_handovers_select_authenticated"
  ON public.stock_handovers
  FOR SELECT
  TO authenticated
  USING (public.stock_handover_reader_active());

NOTIFY pgrst, 'reload schema';
