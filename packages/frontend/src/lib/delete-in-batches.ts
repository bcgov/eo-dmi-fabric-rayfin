/** Upper bound on repeated batch calls from one button press; each call deletes a bounded batch on the server. */
export const MAX_DELETE_BATCHES = 20;

/** Repeats a bounded delete until nothing matching remains, or the batch cap is reached. */
export async function deleteInBatches(run: () => Promise<{ deleted: number; more: boolean }>): Promise<{ deleted: number; more: boolean }> {
  let deleted = 0;
  for (let batch = 0; batch < MAX_DELETE_BATCHES; batch++) {
    const result = await run();
    deleted += result.deleted;
    if (!result.more) return { deleted, more: false };
  }
  return { deleted, more: true };
}
