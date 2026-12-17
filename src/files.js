import { rename, writeFile } from 'node:fs/promises';

// Writes beside the file and swaps it in, so a crash leaves the old copy whole.
export async function saveText(file, text) {
  const temp = `${file}.tmp`;
  await writeFile(temp, text, { flush: true }); // on disk before the swap, in case the power goes
  await rename(temp, file);
}

export const saveJson = (file, value) => saveText(file, JSON.stringify(value) + '\n');
