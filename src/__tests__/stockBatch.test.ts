import { describe, it, expect, vi } from 'vitest';
import {
  BatchReconfirmRequiredError,
  reconcilePendingBatch,
  saveDailyRemarksEdit,
  saveDailyUsageEdit,
  saveStockBatch,
  wasReceiptReconciled,
} from '../lib/stockBatch';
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
    rpc.mockResolvedValue({ data: receipt, error: null });
    expect(await saveStockBatch({ rpc } as any, batch, 'migration-user')).toEqual(receipt);
    expect(rpc.mock.calls[2][1].p_batch_id).toBe(rpc.mock.calls[1][1].p_batch_id);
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

  it('calls update_daily_usage with merged items and preserves batch ID on retry', async () => {
    const rpc = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValue({ data: editReceipt, error: null });
    const edit = {
      usageDate: localDate(),
      mealType: 'lunch' as const,
      items: [
        { ingredientId: 'rice', quantity: 1 },
        { ingredientId: 'rice', quantity: 0.5 },
      ],
      remarks: '\nEdited qty',
      reason: 'Reweighed leftover',
    };
    await expect(saveDailyUsageEdit({ rpc } as any, edit, 'edit-user')).rejects.toThrow(
      'Network error',
    );
    expect(await saveDailyUsageEdit({ rpc } as any, edit, 'edit-user')).toEqual(editReceipt);
    expect(rpc.mock.calls[0][0]).toBe('update_daily_usage');
    expect(rpc.mock.calls[0][1].p_items).toEqual([
      { ingredient_id: 'rice', quantity: 1.5, total_cost: 0 },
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

  it('allows saving an empty item list to clear a date or meal usage', async () => {
    const emptyReceipt = {
      deleted_ids: ['t1'],
      transactions: [],
      ingredients: [{ id: 'rice', current_stock: 10 }],
    };
    const rpc = vi.fn().mockResolvedValue({ data: emptyReceipt, error: null });
    expect(
      await saveDailyUsageEdit({ rpc } as any, { usageDate: localDate(), items: [] }, 'clear-user'),
    ).toEqual(emptyReceipt);
    expect(rpc.mock.calls[0][1].p_items).toEqual([]);
  });

  it('reconciles a committed timed-out batch ID instead of sending a second deduction after preview rates change', async () => {
    const timedOutReceipt = {
      ingredients: [{ id: 'rice', current_stock: 17, current_price: 75 }],
      transactions: [{ id: 't-committed', quantity: -3, unit_price: 75, total_cost: 225 }],
    };
    const d = localDate();
    const rpc = vi.fn().mockImplementation((name: string, _args: any) => {
      if (name === 'record_mess_batch') {
        return Promise.reject(new Error('Network timeout after commit'));
      }
      if (name === 'get_mess_batch_receipt') {
        return Promise.resolve({
          data: { committed: true, result: timedOutReceipt },
          error: null,
        });
      }
      throw new Error(`Unexpected RPC ${name}`);
    });

    await expect(
      saveStockBatch(
        { rpc } as any,
        {
          kind: 'usage',
          usageDate: d,
          items: [
            {
              ingredientId: 'rice',
              quantity: 3,
              purchaseTiming: 'after_purchase',
              expectedRate: 75,
            },
          ],
        },
        'reconcile-committed-user',
      ),
    ).rejects.toThrow('Network timeout after commit');

    // Preview refreshed to a new rate (₹77.78); original batch ID must be reconciled first and not deducted twice.
    const recovered = await saveStockBatch(
      { rpc } as any,
      {
        kind: 'usage',
        usageDate: d,
        items: [
          {
            ingredientId: 'rice',
            quantity: 3,
            purchaseTiming: 'after_purchase',
            expectedRate: 77.78,
          },
        ],
      },
      'reconcile-committed-user',
    );
    expect(recovered).toEqual(timedOutReceipt);
    expect(wasReceiptReconciled(recovered)).toBe(true);
    expect(rpc.mock.calls).toHaveLength(2);
    expect(rpc.mock.calls[1][0]).toBe('get_mess_batch_receipt');
    expect(rpc.mock.calls[1][1].p_batch_id).toBe(rpc.mock.calls[0][1].p_batch_id);
  });

  it('requires coordinator reconfirmation before minting a fresh batch ID after confirmed non-commit with changed rates', async () => {
    const d = localDate();
    const secondAttemptReceipt = {
      ingredients: [{ id: 'rice', current_stock: 17, current_price: 77.78 }],
      transactions: [{ id: 't-fresh', quantity: -3, unit_price: 77.78, total_cost: 233.34 }],
    };
    const rpc = vi.fn().mockImplementation((name: string, _args: any) => {
      if (name === 'record_mess_batch' && rpc.mock.calls.filter((c) => c[0] === 'record_mess_batch').length === 1) {
        return Promise.reject(new Error('504 Gateway Time-out'));
      }
      if (name === 'get_mess_batch_receipt') {
        return Promise.resolve({
          data: { committed: false },
          error: null,
        });
      }
      return Promise.resolve({ data: secondAttemptReceipt, error: null });
    });

    await expect(
      saveStockBatch(
        { rpc } as any,
        {
          kind: 'usage',
          usageDate: d,
          items: [{ ingredientId: 'rice', quantity: 3, purchaseTiming: 'after_purchase', expectedRate: 75 }],
        },
        'reconfirm-user',
      ),
    ).rejects.toThrow('504 Gateway Time-out');

    // First call with changed rate reconciles original ID -> confirmed not committed -> throws BatchReconfirmRequiredError
    await expect(
      saveStockBatch(
        { rpc } as any,
        {
          kind: 'usage',
          usageDate: d,
          items: [{ ingredientId: 'rice', quantity: 3, purchaseTiming: 'after_purchase', expectedRate: 77.78 }],
        },
        'reconfirm-user',
      ),
    ).rejects.toBeInstanceOf(BatchReconfirmRequiredError);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['record_mess_batch', 'get_mess_batch_receipt']);

    // Coordinator reconfirms on next save -> uses a fresh batch ID and commits
    const saved = await saveStockBatch(
      { rpc } as any,
      {
        kind: 'usage',
        usageDate: d,
        items: [{ ingredientId: 'rice', quantity: 3, purchaseTiming: 'after_purchase', expectedRate: 77.78 }],
      },
      'reconfirm-user',
    );
    expect(saved).toEqual(secondAttemptReceipt);
    expect(rpc.mock.calls[2][0]).toBe('record_mess_batch');
    expect(rpc.mock.calls[2][1].p_batch_id).not.toBe(rpc.mock.calls[0][1].p_batch_id);
    expect(rpc.mock.calls[2][1].p_items).toEqual([
      {
        ingredient_id: 'rice',
        quantity: 3,
        total_cost: 0,
        purchase_timing: 'after_purchase',
        expected_rate: 77.78,
      },
    ]);

    // Also test reconcilePendingBatch directly on usage_edit lost response
    const editReceipt = {
      deleted_ids: [],
      ingredients: [{ id: 'rice', current_stock: 17, current_price: 75 }],
      transactions: [{ id: 't-edit', quantity: -3, unit_price: 75, total_cost: 225 }],
    };
    const rpc2 = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValueOnce({ data: { committed: true, result: editReceipt }, error: null });
    await expect(
      saveDailyUsageEdit(
        { rpc: rpc2 } as any,
        {
          usageDate: d,
          items: [{ ingredientId: 'rice', quantity: 3, purchaseTiming: 'after_purchase', expectedRate: 75 }],
        },
        'reconcile-edit-user',
      ),
    ).rejects.toThrow('Connection lost');
    const rec = await reconcilePendingBatch({ rpc: rpc2 } as any, 'reconcile-edit-user', 'usage_edit');
    expect(rec.status).toBe('committed');
    if (rec.status === 'committed') {
      expect(wasReceiptReconciled(rec.receipt)).toBe(true);
    }
  });
});
