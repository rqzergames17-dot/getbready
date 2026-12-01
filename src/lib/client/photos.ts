/**
 * Get an item's photos onto the device so they can be attached elsewhere.
 * Phones: opens the share sheet ("Save Images" on iPhone). Desktop: downloads them.
 */
export async function savePhotos(urls: string[]): Promise<string> {
  const files = await Promise.all(
    urls.map(async (src, i) => {
      const blob = await (await fetch(src)).blob();
      return new File([blob], `photo-${i + 1}.jpg`, { type: "image/jpeg" });
    }),
  );
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return "";
    } catch {
      /* cancelled: fall back to downloads */
    }
  }
  for (const f of files) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
  }
  return `${files.length} photos downloaded`;
}
