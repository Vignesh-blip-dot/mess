import { describe, it, expect, vi } from 'vitest';
import { saveStockBatch } from '../lib/stockBatch';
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
