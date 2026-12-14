import { describe, it, expect, vi } from 'vitest';
import { saveDailyRemarksEdit, saveDailyUsageEdit, saveStockBatch } from '../lib/stockBatch';
import { localDate } from '../lib/dailySheet';
const batch = {
  kind: 'usage' as const,
  usageDate: localDate(),
  items: [
    { ingredientId: 'rice', quantity: 0.3 },
    { ingredientId: 'rice', quantity: 0.2 },
  ],
};
const receipt = {
  ingredients: [{ id: 'rice', current_stock: 9.5 }],
  transactions: [{ id: 't1', quantity: -0.5 }],
};
describe('batch saves', () => {
  it('sums repeated ingredients and preserves the request ID on retry', async () => {
    const rpc = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValue({ data: receipt, error: null });
    await expect(saveStockBatch({ rpc } as any, batch, 'retry-user')).rejects.toThrow(
      'Connection lost',
    );
    expect(await saveStockBatch({ rpc } as any, batch, 'retry-user')).toEqual(receipt);
    expect(rpc.mock.calls[0][1].p_items).toEqual([
      { ingredient_id: 'rice', quantity: 0.5, total_cost: 0 },
    ]);
    expect(rpc.mock.calls[0][1].p_batch_id).toBe(rpc.mock.calls[1][1].p_batch_id);
    await saveStockBatch({ rpc } as any, batch, 'retry-user');
    expect(rpc.mock.calls[2][1].p_batch_id).not.toBe(rpc.mock.calls[1][1].p_batch_id);
  });
  it('surfaces returned database errors and missing migration without reporting success', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Missing function' } });
    await expect(saveStockBatch({ rpc } as any, batch, 'migration-user')).rejects.toThrow(
      'database needs the daily-sheet update',
    );
    rpc.mockResolvedValue({ data: null, error: { message: 'Insufficient stock' } });
    await expect(saveStockBatch({ rpc } as any, batch, 'migration-user')).rejects.toThrow(
      'Insufficient stock',
    );
  });
  it('rejects invalid quantities before sending a write', async () => {
    const rpc = vi.fn();
    for (const quantity of [0, -1, NaN, Infinity, 0.0001])
      await expect(
        saveStockBatch(
          { rpc } as any,
          { ...batch, items: [{ ingredientId: 'rice', quantity }] },
          'invalid',
        ),
      ).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('daily usage edit saves', () => {
  const editReceipt = {
    deleted_ids: ['t1'],
    transactions: [{ id: 't2', quantity: -1.5 }],
    ingredients: [{ id: 'rice', current_stock: 8.5 }],
  };

  it('calls patch_daily_usage with changed items and preserves batch ID on retry', async () => {
    const rpc = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValue({ data: editReceipt, error: null });
    const edit = {
      usageDate: localDate(),
      mealType: 'lunch' as const,
      items: [
        { ingredientId: 'rice', quantity: 1.5, expectedQuantity: 1, expectedRate: 45, purchaseTiming: 'before_purchase' as const },
      ],
      remarks: '\nEdited qty',
      reason: 'Reweighed leftover',
    };
    await expect(saveDailyUsageEdit({ rpc } as any, edit, 'edit-user')).rejects.toThrow(
      'Network error',
    );
    expect(await saveDailyUsageEdit({ rpc } as any, edit, 'edit-user')).toEqual(editReceipt);
    expect(rpc.mock.calls[0][0]).toBe('patch_daily_usage');
    expect(rpc.mock.calls[0][1].p_items).toEqual([
      { ingredient_id: 'rice', quantity: 1.5, total_cost: 0, expected_quantity: 1, expected_rate: 45, purchase_timing: 'before_purchase' },
    ]);
    expect(rpc.mock.calls[0][1].p_meal_type).toBe('lunch');
    expect(rpc.mock.calls[0][1].p_remarks).toBe('\nEdited qty');
    expect(rpc.mock.calls[0][1].p_reason).toBe('Reweighed leftover');
    expect(rpc.mock.calls[0][1].p_batch_id).toBe(rpc.mock.calls[1][1].p_batch_id);
  });

  it('saves and clears plain-text remarks via save_daily_remarks idempotently', async () => {
    const d = localDate();
    const remarkReceipt = { remark: { usage_date: d, remarks: 'Ragi - 3' } };
    const rpc = vi
      .fn()
      .mockRejectedValueOnce(new Error('Timeout'))
      .mockResolvedValueOnce({ data: remarkReceipt, error: null })
      .mockResolvedValueOnce({ data: { remark: { usage_date: d, remarks: '' } }, error: null });

    await expect(
      saveDailyRemarksEdit({ rpc } as any, { usageDate: d, remarks: 'Ragi - 3' }, 'remark-user'),
    ).rejects.toThrow('Timeout');
    expect(
      await saveDailyRemarksEdit(
        { rpc } as any,
        { usageDate: d, remarks: 'Ragi - 3' },
        'remark-user',
      ),
    ).toEqual(remarkReceipt);
    expect(rpc.mock.calls[0][0]).toBe('save_daily_remarks');
    expect(rpc.mock.calls[0][1].p_batch_id).toBe(rpc.mock.calls[1][1].p_batch_id);

    const cleared = await saveDailyRemarksEdit(
      { rpc } as any,
      { usageDate: d, remarks: '' },
      'remark-user',
    );
    expect(cleared.remark.remarks).toBe('');
    expect(rpc.mock.calls[2][1].p_remarks).toBe('');
  });

  it('requires explicit zero to clear only a selected row', async () => {
    const emptyReceipt = {
      deleted_ids: ['t1'],
      transactions: [],
      ingredients: [{ id: 'rice', current_stock: 10 }],
    };
    const rpc = vi.fn().mockResolvedValue({ data: emptyReceipt, error: null });
    expect(
      await saveDailyUsageEdit({ rpc } as any, { usageDate: localDate(), items: [{ingredientId:'rice',quantity:0,expectedQuantity:2}] }, 'clear-user'),
    ).toEqual(emptyReceipt);
    expect(rpc.mock.calls[0][1].p_items).toEqual([{ingredient_id:'rice',quantity:0,expected_quantity:2,total_cost:0}]);
    await expect(saveDailyUsageEdit({rpc} as any,{usageDate:localDate(),items:[]},'empty')).rejects.toThrow('correction');
  });
});
