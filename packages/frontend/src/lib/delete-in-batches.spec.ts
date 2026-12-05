import { describe, expect, it, vi } from 'vitest';

import { deleteInBatches, MAX_DELETE_BATCHES } from './delete-in-batches';

describe('batched deletion', () => {
  it('repeats until the server reports nothing left, adding up the deleted rows', async () => {
    const run = vi.fn()
      .mockResolvedValueOnce({ deleted: 5000, more: true })
      .mockResolvedValueOnce({ deleted: 12, more: false });
    expect(await deleteInBatches(run)).toEqual({ deleted: 5012, more: false });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stops at the batch cap and reports that more rows remain', async () => {
    const run = vi.fn().mockResolvedValue({ deleted: 1, more: true });
    expect(await deleteInBatches(run)).toEqual({ deleted: MAX_DELETE_BATCHES, more: true });
    expect(run).toHaveBeenCalledTimes(MAX_DELETE_BATCHES);
  });

  it('stops at the first failure', async () => {
    const run = vi.fn().mockResolvedValueOnce({ deleted: 3, more: true }).mockRejectedValueOnce(new Error('forbidden'));
    await expect(deleteInBatches(run)).rejects.toThrow('forbidden');
    expect(run).toHaveBeenCalledTimes(2);
  });
});
