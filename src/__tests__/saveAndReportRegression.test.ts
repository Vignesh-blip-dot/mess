import {expect, it, vi} from 'vitest';
import {saveStockBatch} from '../lib/stockBatch';
import {conflictingUsageDrafts} from '../lib/dailySheet';
import {missingReportSources} from '../lib/reportSources';

it('retries a committed usage after a lost receipt and refreshed preview', async () => {
  const committed = new Set<string>();
  const rpc = vi.fn(async (_name, payload) => {
    committed.add(payload.p_batch_id);
    if (rpc.mock.calls.length === 1) throw Error('Lost receipt');
    return {data: {ingredients:[{}],transactions:[{}]}, error:null};
  });
  const save = (rate: number) => saveStockBatch({rpc} as any, {
    kind:'usage', usageDate:'2026-11-01', items:[{ingredientId:'rice',quantity:1,expectedRate:rate}],
  }, 'lost-receipt-regression');
  await expect(save(40)).rejects.toThrow('Lost receipt');
  await save(41);
  expect(committed.size).toBe(1);
  expect(rpc.mock.calls[1][1].p_items[0].expected_rate).toBe(41);
  await save(41);
  expect(committed.size).toBe(2);
});

it('flags refreshed or deleted edited quantities and ignores untouched rows', () => {
  expect(conflictingUsageDrafts({rice:5}, {rice:7, salt:3})).toEqual(['rice']);
  expect(conflictingUsageDrafts({rice:5}, {})).toEqual(['rice']);
  expect(conflictingUsageDrafts({rice:0}, {salt:3})).toEqual([]);
});

it('requires all report sources and distinguishes an explicit zero from missing stock', () => {
  const ing = [{id:'rice'}];
  expect(missingReportSources(ing,[{ingredient_id:'rice',current_stock:0}],true,true)).toEqual([]);
  expect(missingReportSources([],[],true,true)).toEqual([]);
  expect(missingReportSources(ing,[],true,false)).toEqual(['stock balances','daily expenditure']);
  expect(missingReportSources(ing,[{ingredient_id:'rice',current_stock:null}],false,true)).toEqual(['stock balances','transaction ledger']);
  expect(missingReportSources(null,null,false,false)).toHaveLength(4);
});
