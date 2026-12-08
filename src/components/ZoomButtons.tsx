/* src/components/ZoomButtons.tsx
 * 出席のカメラのズームの切り替え（1× / 2× / 3×）。映像の下の真ん中に重ねる。仕組みは hooks/useCameraZoom.ts
 */
export default function ZoomButtons({ levels, zoom, onChange }: { levels: number[]; zoom: number; onChange: (z: number) => void }) {
  if (levels.length < 2) return null;
  return (
    <div role="group" aria-label="ズーム" className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex gap-1 p-1 rounded-full bg-black/45 backdrop-blur-sm">
      {levels.map((z) => (
        <button
          key={z}
          type="button"
          onClick={() => onChange(z)}
          aria-pressed={zoom === z}
          aria-label={`${z} 倍`}
          className={`min-w-9 h-8 px-2 rounded-full text-[13px] font-bold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-white ${zoom === z ? 'bg-white text-black' : 'text-white hover:bg-white/15'}`}
        >
          {z}×
        </button>
      ))}
    </div>
  );
}
