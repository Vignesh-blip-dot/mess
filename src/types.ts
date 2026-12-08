export type UserRole = 'admin' | 'incharge' | 'coordinator';

export type CoordinatorAccessLevel = 'edit' | 'grace' | 'view' | 'none' | 'n/a';

export interface UserProfile {
  id: string;
  name: string;
  role: UserRole;
  email?: string;
  active?: boolean;
}

export type IngredientCategory = 'provisions' | 'perishable' ;

export interface UnitConversion {
  id: string;
  unit_name: string; // e.g. "25 kg Bag", "15 L Tin", "500g Packet"
  multiplier: number; // 1 unit_name = multiplier * base_unit (e.g. 25 for 1 bag = 25 kg)
}

export interface Ingredient {
  ingredient_id: string;
  name: string;
  name_telugu?: string | null;
  category: IngredientCategory;
  unit: string;
  tracks_usage: boolean;
  active: boolean;
  current_stock: number;
  current_price: number;
  conversions?: UnitConversion[];
  created_at?: string;
  created_by?: string;
}

export type TransactionType = 'purchase' | 'usage' | 'adjustment';
export type MealType = 'breakfast' | 'lunch' | 'dinner';
export type PurchaseTiming = 'before_purchase' | 'after_purchase';
export type PurchaseTimingInput = PurchaseTiming | 'spans_rate_change' | '';

export interface StockTransaction {
  id: string;
  ingredient_id: string;
  txn_type: TransactionType;
  quantity: number; // canonical quantity in base unit
  entered_quantity?: number | null; // packaging quantity if non-base unit was used (e.g. 2)
  entered_unit?: string | null; // packaging unit name (e.g. "25 kg Bag")
  unit_price?: number | null; // recorded unit rate at transaction time
  purchase_timing?: PurchaseTiming | null; // confirmed timing when a rate-changing purchase shares usage_date
  total_cost: number;
  usage_date: string; // YYYY-MM-DD (Asia/Kolkata), or '' if flagged as unreliable
  date_flagged?: boolean;
  date_issue_reason?: string | null;
  meal_type?: MealType | null;
  vendor?: string | null;
  reason?: string | null;
  created_at: string;
  created_by: string;
  created_by_name?: string;
  profiles?: { name: string };
  ingredients?: {
    name: string;
    name_telugu?: string | null;
    category: IngredientCategory;
    unit: string;
  };
}

export interface DailyExpenditureSummary {
  usage_date: string;
  total_expenditure: number;
  student_count: number | null;
  guest_count: number | null;
  total_people: number | null;
  cost_per_head: number | null;
}

export interface AuditLogEntry {
  id: string;
  created_at: string;
  user_id: string;
  user_name?: string;
  action: string;
  entity_name: string;
  highlight_reason?: 'adjustment' | 'grace_edit' | null;
  reason?: string | null;
  before_value?: any;
  after_value?: any;
  profiles?: {
    name: string;
  };
}

export interface CoordinatorAssignment {
  id: string;
  user_id: string;
  duty_start_date: string;
  duty_end_date: string;
  created_at?: string;
  created_by?: string;
}

export interface StockHandoverRecord {
  id?: string;
  month: string; // YYYY-MM (start-of-month / month-end period)
  ingredient_id: string;
  ingredient_name?: string | null;
  newly_issued_quantity?: number | null;
  total_handover_quantity?: number | null;
  leftover_quantity?: number | null;
  unit?: string | null;
  confirmed?: boolean;
  confirmed_at?: string | null;
  confirmed_by?: string | null;
  notes?: string | null;
}

export type HandoverSourceStatus = 'idle' | 'ready' | 'unavailable' | 'denied' | 'error';

export interface HandoverLoadState {
  status: HandoverSourceStatus;
  message: string | null;
  checkedAt: string | null;
}

export type PageId =
  | 'dashboard'
  | 'purchases'
  | 'ingredients'
  | 'log-purchase'
  | 'log-usage'
  | 'adjustment'
  | 'add-ingredient'
  | 'daily-usage'
  | 'report'
  | 'stock-handover'
  | 'audit-log'
  | 'coordinators'
  | 'create-account';
